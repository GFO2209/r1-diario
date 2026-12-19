import { AREAS, areaLabel } from './catalog';
import { allocateQuotas, autoDistribution } from './quotas';
import { isDue, reviewPriority } from './srs';
import type {
  AreaId,
  Difficulty,
  DifficultyPreference,
  GenerationFilters,
  Institution,
  Question,
  ReviewState,
  SimuladoKind,
} from './types';
import { daysBetween, jaccard, shingles, shuffle } from './util';

export interface HistoryEntry {
  timesSeen: number;
  lastSeenKey: string;
  lastCorrect: boolean | null;
  everWrong: boolean;
}

export interface SelectionContext {
  questions: Question[];
  history: Map<string, HistoryEntry>;
  review: Map<string, ReviewState>;
  institutions: Institution[];
  today: string;
  rng: () => number;
}

export interface SelectionRequest {
  kind: SimuladoKind;
  count: number;
  filters: GenerationFilters;
  distributionMode: 'auto' | 'custom';
  distribution: Record<AreaId, number>;
  difficultyPreference: DifficultyPreference;
  srsEnabled: boolean;
  srsMaxShare: number;
  avoidRecentDays: number;
}

export interface SelectionResult {
  questionIds: string[];
  warnings: string[];
  /** Motivos pelos quais não há (ou faltam) questões: instituições/períodos sem cadastro etc. */
  gaps: string[];
  poolSize: number;
  reviewCount: number;
  recentRepeats: number;
  byArea: Partial<Record<AreaId, number>>;
}

const DIFFICULTY_TARGET: Record<DifficultyPreference, Record<Difficulty, number>> = {
  equilibrada: { facil: 0.3, media: 0.5, dificil: 0.2 },
  mais_faceis: { facil: 0.5, media: 0.35, dificil: 0.15 },
  mais_dificeis: { facil: 0.15, media: 0.35, dificil: 0.5 },
};

/** Questões elegíveis para qualquer simulado: publicadas, com gabarito e não anuladas. */
export function isPlayable(q: Question): boolean {
  return q.status === 'publicada' && !q.annulled && q.correct !== null && q.options.length >= 2 && q.area !== null;
}

/** Aplica os filtros (sem considerar histórico). */
export function matchesFilters(q: Question, f: GenerationFilters): boolean {
  if (!isPlayable(q)) return false;
  const isDemo = q.origin === 'demonstracao';
  if (isDemo && !f.includeDemo) return false;
  if (!isDemo && f.institutionIds.length > 0 && !f.institutionIds.includes(q.institutionId)) return false;
  if (f.areas.length > 0 && (!q.area || !f.areas.includes(q.area))) return false;
  if (!isDemo && f.yearFrom !== null && q.year < f.yearFrom) return false;
  if (!isDemo && f.yearTo !== null && q.year > f.yearTo) return false;
  if (f.topics.length > 0 && (!q.topic || !f.topics.includes(q.topic))) return false;
  if (f.difficulties.length > 0 && (!q.difficulty || !f.difficulties.includes(q.difficulty))) return false;
  return true;
}

function matchesStatus(q: Question, f: GenerationFilters, ctx: SelectionContext): boolean {
  const h = ctx.history.get(q.id);
  switch (f.status) {
    case 'ineditas':
      return !h;
    case 'resolvidas':
      return !!h;
    case 'erradas':
      return !!h?.everWrong || (ctx.review.get(q.id)?.wrongCount ?? 0) > 0;
    default:
      return true;
  }
}

/** Explica, em linguagem clara, por que não há questões suficientes. */
export function describeGaps(ctx: SelectionContext, f: GenerationFilters): string[] {
  const gaps: string[] = [];
  const instIds = f.institutionIds;
  for (const id of instIds) {
    const inst = ctx.institutions.find((i) => i.id === id);
    const name = inst?.shortName ?? id;
    const all = ctx.questions.filter((q) => q.institutionId === id && isPlayable(q));
    if (all.length === 0) {
      gaps.push(`${name}: ainda não há questões cadastradas.`);
      continue;
    }
    const inPeriod = all.filter((q) => (f.yearFrom === null || q.year >= f.yearFrom) && (f.yearTo === null || q.year <= f.yearTo));
    if (inPeriod.length === 0) {
      const years = [...new Set(all.map((q) => q.year))].sort();
      gaps.push(`${name}: nenhuma questão no período escolhido (há provas de ${years.join(', ')}).`);
    }
  }
  const pool = ctx.questions.filter((q) => matchesFilters(q, f));
  // Sem nenhuma questão no recorte, listar área por área só repete a causa já explicada acima
  if (pool.length === 0) {
    if (gaps.length === 0) gaps.push('Nenhuma questão atende às instituições, áreas e período escolhidos.');
    return gaps;
  }
  for (const a of f.areas) {
    if (!pool.some((q) => q.area === a)) gaps.push(`${areaLabel(a)}: nenhuma questão com os filtros atuais.`);
  }
  return gaps;
}

interface Candidate {
  q: Question;
  base: number;
  bucket: Difficulty;
  isReview: boolean;
}

/**
 * Monta um simulado. A escolha é aleatória, mas ponderada:
 * 1. Só entram questões das instituições/áreas/período selecionados.
 * 2. Cada área recebe vagas conforme a distribuição; faltas são redistribuídas.
 * 3. Questões vencidas na repetição espaçada ocupam até `srsMaxShare` das vagas (simulado diário).
 * 4. Inéditas têm prioridade; resolvidas recentemente só entram se não houver alternativa.
 * 5. Mistura de dificuldade conforme a preferência.
 * 6. Penaliza repetir o mesmo assunto e descarta questões quase idênticas às já escolhidas.
 * 7. Nunca repete uma questão no mesmo simulado.
 */
export function generateSelection(ctx: SelectionContext, req: SelectionRequest): SelectionResult {
  const f = req.filters;
  const warnings: string[] = [];
  const areas = (f.areas.length ? f.areas : AREAS.map((a) => a.id)).slice();

  let pool = ctx.questions.filter((q) => matchesFilters(q, { ...f, areas }));
  if (req.kind === 'erros') {
    pool = pool.filter((q) => {
      const r = ctx.review.get(q.id);
      return r && r.status === 'pendente';
    });
  } else if (req.kind === 'revisao') {
    // simulado de revisão: favoritas/marcadas já vêm filtradas pelo chamador via questions
  }
  const statusPool = pool.filter((q) => matchesStatus(q, f, ctx));
  const gaps = statusPool.length < req.count ? describeGaps(ctx, { ...f, areas }) : [];

  const empty: SelectionResult = { questionIds: [], warnings, gaps, poolSize: statusPool.length, reviewCount: 0, recentRepeats: 0, byArea: {} };
  if (statusPool.length === 0 || req.count <= 0) return empty;

  // Pesos por área
  const weights: Partial<Record<AreaId, number>> = {};
  const dist = req.distributionMode === 'custom' ? req.distribution : autoDistribution(areas);
  for (const a of areas) weights[a] = dist[a] ?? 0;
  if (Object.values(weights).every((w) => !w)) for (const a of areas) weights[a] = 1;

  // Candidatos da repetição espaçada (simulado diário): vencidos, mesmo fora do filtro de status
  const reviewDue =
    req.kind === 'diario' && req.srsEnabled
      ? pool
          .filter((q) => {
            const r = ctx.review.get(q.id);
            return r && isDue(r, ctx.today);
          })
          .sort((a, b) => reviewPriority(ctx.review.get(b.id)!, ctx.today) - reviewPriority(ctx.review.get(a.id)!, ctx.today))
      : [];

  const combined = new Map<string, Question>();
  for (const q of statusPool) combined.set(q.id, q);
  for (const q of reviewDue) combined.set(q.id, q);

  const available: Partial<Record<AreaId, number>> = {};
  for (const q of combined.values()) available[q.area!] = (available[q.area!] ?? 0) + 1;

  const { quotas, shortfalls } = allocateQuotas(req.count, weights, available);
  for (const s of shortfalls) {
    warnings.push(`${areaLabel(s.area)}: só havia ${s.available} de ${s.requested} questões; as vagas foram redistribuídas.`);
  }

  const selected: Question[] = [];
  const selectedIds = new Set<string>();
  const shingleCache = new Map<string, Set<string>>();
  const sh = (q: Question) => {
    let s = shingleCache.get(q.id);
    if (!s) {
      s = shingles(q.stem + ' ' + q.options.map((o) => o.text).join(' '));
      shingleCache.set(q.id, s);
    }
    return s;
  };
  const isNearDuplicate = (q: Question) =>
    selected.some((s) => s.contentHash === q.contentHash || jaccard(sh(s), sh(q)) >= 0.75);

  const remaining: Partial<Record<AreaId, number>> = { ...quotas };

  // 1) Reserva de revisões vencidas
  let reviewCount = 0;
  const maxReview = reviewDue.length ? Math.max(1, Math.round(req.count * req.srsMaxShare)) : 0;
  for (const q of reviewDue) {
    if (reviewCount >= maxReview) break;
    if ((remaining[q.area!] ?? 0) <= 0) continue;
    if (isNearDuplicate(q)) continue;
    selected.push(q);
    selectedIds.add(q.id);
    remaining[q.area!]! -= 1;
    reviewCount++;
  }

  // 2) Preenche as vagas de cada área com escolha gulosa ponderada
  const target = DIFFICULTY_TARGET[req.difficultyPreference];
  let recentRepeats = 0;
  const instCount = new Map<string, number>();
  for (const q of selected) instCount.set(q.institutionId, (instCount.get(q.institutionId) ?? 0) + 1);

  for (const area of areas) {
    const quota = remaining[area] ?? 0;
    if (quota <= 0) continue;
    const cands: Candidate[] = statusPool
      .filter((q) => q.area === area && !selectedIds.has(q.id))
      .map((q) => ({ q, base: baseScore(q, ctx, req), bucket: q.difficulty ?? 'media', isReview: false }));
    const areaQuota = quotas[area] ?? 0;
    const bucketCount: Record<Difficulty, number> = { facil: 0, media: 0, dificil: 0 };
    for (const s of selected) if (s.area === area) bucketCount[s.difficulty ?? 'media']++;
    const topicCount = new Map<string, number>();
    for (const s of selected) if (s.topic) topicCount.set(s.topic, (topicCount.get(s.topic) ?? 0) + 1);

    let filled = 0;
    while (filled < quota && cands.length > 0) {
      const picked = selected.filter((s) => s.area === area).length;
      const avgPerInst = selected.length / Math.max(1, new Set(selected.map((s) => s.institutionId)).size);
      let bestIdx = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        let score = c.base + ctx.rng() * 25;
        // Diversidade de assuntos
        if (c.q.topic) score -= 30 * (topicCount.get(c.q.topic) ?? 0);
        // Mistura de instituições
        score -= 6 * Math.max(0, (instCount.get(c.q.institutionId) ?? 0) - avgPerInst);
        // Mistura de dificuldade
        const expected = target[c.bucket] * Math.max(areaQuota, picked + 1);
        const deficit = expected - bucketCount[c.bucket];
        score += deficit > 0 ? Math.min(20, deficit * 12) : -Math.min(15, -deficit * 8);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      const [c] = cands.splice(bestIdx, 1);
      if (isNearDuplicate(c.q)) continue;
      selected.push(c.q);
      selectedIds.add(c.q.id);
      bucketCount[c.bucket]++;
      if (c.q.topic) topicCount.set(c.q.topic, (topicCount.get(c.q.topic) ?? 0) + 1);
      instCount.set(c.q.institutionId, (instCount.get(c.q.institutionId) ?? 0) + 1);
      const h = ctx.history.get(c.q.id);
      if (h && daysBetween(h.lastSeenKey, ctx.today) < req.avoidRecentDays) recentRepeats++;
      filled++;
    }
  }

  // 3) Completa vagas que sobraram (arredondamentos/duplicatas) com o restante do pool
  if (selected.length < req.count) {
    const leftovers = [...combined.values()]
      .filter((q) => !selectedIds.has(q.id))
      .map((q) => ({ q, s: baseScore(q, ctx, req) + ctx.rng() * 25 }))
      .sort((a, b) => b.s - a.s);
    for (const { q } of leftovers) {
      if (selected.length >= req.count) break;
      if (isNearDuplicate(q)) continue;
      selected.push(q);
      selectedIds.add(q.id);
      const h = ctx.history.get(q.id);
      if (h && daysBetween(h.lastSeenKey, ctx.today) < req.avoidRecentDays) recentRepeats++;
    }
  }

  if (selected.length < req.count) {
    warnings.unshift(`Há apenas ${selected.length} questões disponíveis para os filtros escolhidos (pedido: ${req.count}).`);
  }
  if (recentRepeats > 0) {
    warnings.push(`${recentRepeats} questão(ões) resolvida(s) nos últimos ${req.avoidRecentDays} dias entraram por falta de inéditas.`);
  }

  const byArea: Partial<Record<AreaId, number>> = {};
  for (const q of selected) byArea[q.area!] = (byArea[q.area!] ?? 0) + 1;

  return {
    questionIds: shuffle(selected, ctx.rng).map((q) => q.id),
    warnings,
    gaps: selected.length < req.count ? gaps.length ? gaps : describeGaps(ctx, { ...f, areas }) : [],
    poolSize: statusPool.length,
    reviewCount,
    recentRepeats,
    byArea,
  };
}

function baseScore(q: Question, ctx: SelectionContext, req: SelectionRequest): number {
  if (req.kind === 'erros') {
    const r = ctx.review.get(q.id);
    return r ? reviewPriority(r, ctx.today) : 0;
  }
  const h = ctx.history.get(q.id);
  if (!h) return 100; // inédita
  const days = daysBetween(h.lastSeenKey, ctx.today);
  if (days < req.avoidRecentDays) return 5 + (days / Math.max(1, req.avoidRecentDays)) * 10; // recente: último recurso
  const wrongBonus = h.everWrong && req.srsEnabled ? 8 : 0;
  return 40 + (Math.min(days, 365) / 365) * 30 + wrongBonus;
}

/** Constrói o histórico agregado por questão a partir das tentativas. */
export function buildHistory(attempts: { questionId: string; dateKey: string; correct: boolean | null; answeredAt: number }[]): Map<string, HistoryEntry> {
  const map = new Map<string, HistoryEntry & { lastAt: number }>();
  for (const a of attempts) {
    const e = map.get(a.questionId);
    if (!e) {
      map.set(a.questionId, { timesSeen: 1, lastSeenKey: a.dateKey, lastCorrect: a.correct, everWrong: a.correct === false, lastAt: a.answeredAt });
    } else {
      e.timesSeen++;
      if (a.correct === false) e.everWrong = true;
      if (a.answeredAt >= e.lastAt) {
        e.lastAt = a.answeredAt;
        e.lastSeenKey = a.dateKey;
        e.lastCorrect = a.correct;
      }
    }
  }
  return map;
}

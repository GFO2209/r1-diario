import { AREAS, DEFAULT_BOARDS, DEFAULT_INSTITUTIONS, DEMO_INSTITUTION } from '../domain/catalog';
import { autoDistribution } from '../domain/quotas';
import { buildHistory, generateSelection, type SelectionResult } from '../domain/selection';
import { applyReviewResult } from '../domain/srs';
import { summarizeSimulado, topicAccuracyMap } from '../domain/stats';
import type {
  Attempt,
  Exam,
  FlagReason,
  GenerationFilters,
  Letter,
  Question,
  QuestionMark,
  Settings,
  Simulado,
  SimuladoKind,
} from '../domain/types';
import { dateKey, hashString, seededRng, uid } from '../domain/util';
import { db, enqueue } from './db';
import { purgeQuestions, type PurgeResult } from './purge';

export const DEFAULT_SETTINGS: Settings = {
  id: 'me',
  onboarded: false,
  institutionIds: [],
  dailyCount: 20,
  areas: AREAS.map((a) => a.id),
  distributionMode: 'auto',
  distribution: autoDistribution(AREAS.map((a) => a.id)),
  yearFrom: null,
  yearTo: null,
  difficultyPreference: 'equilibrada',
  srsEnabled: true,
  srsMaxShare: 0.3,
  avoidRecentDays: 30,
  timerEnabled: true,
  includeDemo: false,
  autoExplainWrong: true,
  reminderEnabled: false,
  reminderTime: '07:00',
  theme: 'system',
  updatedAt: 0,
};

let seeded: Promise<void> | null = null;

/** Garante catálogo inicial (instituições, bancas) e o pacote de demonstração. Idempotente. */
export function ensureSeed(): Promise<void> {
  if (!seeded) {
    seeded = (async () => {
      await db.transaction('rw', [db.institutions, db.boards, db.settings], async () => {
        for (const inst of [...DEFAULT_INSTITUTIONS, DEMO_INSTITUTION]) {
          if (!(await db.institutions.get(inst.id))) await db.institutions.put(inst);
        }
        for (const b of DEFAULT_BOARDS) if (!(await db.boards.get(b.id))) await db.boards.put(b);
        if (!(await db.settings.get('me'))) await db.settings.put({ ...DEFAULT_SETTINGS });
      });
      const { installDemoPack } = await import('./demoPack');
      await installDemoPack();
    })();
  }
  return seeded;
}

export async function getSettings(): Promise<Settings> {
  return (await db.settings.get('me')) ?? { ...DEFAULT_SETTINGS };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const cur = await getSettings();
  const next: Settings = { ...cur, ...patch, id: 'me', updatedAt: Date.now() };
  await db.settings.put(next);
  await enqueue('settings', 'me', next);
  return next;
}

export function filtersFromSettings(s: Settings, over: Partial<GenerationFilters> = {}): GenerationFilters {
  return {
    institutionIds: s.institutionIds,
    areas: s.areas,
    yearFrom: s.yearFrom,
    yearTo: s.yearTo,
    topics: [],
    difficulties: [],
    status: 'todas',
    includeDemo: s.includeDemo,
    ...over,
  };
}

async function selectionContext(today: string, seed: number) {
  const [questions, attempts, reviews, institutions] = await Promise.all([
    db.questions.where('status').equals('publicada').toArray(),
    db.attempts.toArray(),
    db.reviews.toArray(),
    db.institutions.toArray(),
  ]);
  return {
    questions,
    history: buildHistory(attempts),
    review: new Map(reviews.map((r) => [r.questionId, r])),
    institutions,
    today,
    rng: seededRng(seed),
  };
}

export interface CreateSimuladoInput {
  kind: SimuladoKind;
  count: number;
  filters: GenerationFilters;
  title?: string;
  /** Para simulados de revisão (favoritas/marcadas): restringe a estes IDs. */
  restrictTo?: string[];
}

export interface CreateResult {
  simulado: Simulado | null;
  selection: SelectionResult;
}

export async function createSimulado(input: CreateSimuladoInput): Promise<CreateResult> {
  const settings = await getSettings();
  const today = dateKey();
  const ctx = await selectionContext(today, hashString(today + input.kind + Date.now()));
  if (input.restrictTo) {
    const allowed = new Set(input.restrictTo);
    ctx.questions = ctx.questions.filter((q) => allowed.has(q.id));
  }
  const selection = generateSelection(ctx, {
    kind: input.kind,
    count: input.count,
    filters: input.filters,
    distributionMode: settings.distributionMode,
    distribution: settings.distribution,
    difficultyPreference: settings.difficultyPreference,
    srsEnabled: settings.srsEnabled,
    srsMaxShare: settings.srsMaxShare,
    avoidRecentDays: settings.avoidRecentDays,
  });
  if (selection.questionIds.length === 0) return { simulado: null, selection };
  const now = Date.now();
  const titles: Record<SimuladoKind, string> = {
    diario: 'Simulado do dia',
    personalizado: 'Simulado personalizado',
    erros: 'Revisão dos meus erros',
    revisao: 'Simulado de revisão',
  };
  const sim: Simulado = {
    id: uid(),
    kind: input.kind,
    title: input.title ?? titles[input.kind],
    dateKey: today,
    createdAt: now,
    updatedAt: now,
    questionIds: selection.questionIds,
    answers: {},
    timeSpentMs: {},
    currentIndex: 0,
    status: 'em_andamento',
    startedAt: null,
    finishedAt: null,
    elapsedMs: 0,
    timerEnabled: settings.timerEnabled,
    warnings: [...selection.warnings, ...selection.gaps],
    filters: input.filters,
    result: null,
  };
  await db.simulados.put(sim);
  await enqueue('simulados', sim.id, sim);
  return { simulado: sim, selection };
}

/** Simulado diário: um por dia, gerado na primeira abertura e mantido até ser concluído. */
export async function getTodayDaily(): Promise<Simulado | undefined> {
  const today = dateKey();
  const list = await db.simulados.where('dateKey').equals(today).filter((s) => s.kind === 'diario').toArray();
  return list.sort((a, b) => b.createdAt - a.createdAt)[0];
}

let dailyInflight: Promise<CreateResult & { existing: boolean }> | null = null;

/** Evita criar dois simulados diários quando a tela pede ao mesmo tempo (ex.: StrictMode). */
export function ensureTodayDaily(): Promise<CreateResult & { existing: boolean }> {
  if (!dailyInflight) dailyInflight = ensureTodayDailyInner().finally(() => (dailyInflight = null));
  return dailyInflight;
}

async function ensureTodayDailyInner(): Promise<CreateResult & { existing: boolean }> {
  const existing = await getTodayDaily();
  if (existing) {
    return {
      existing: true,
      simulado: existing,
      selection: { questionIds: existing.questionIds, warnings: existing.warnings, gaps: [], poolSize: 0, reviewCount: 0, recentRepeats: 0, byArea: {} },
    };
  }
  const s = await getSettings();
  const r = await createSimulado({ kind: 'diario', count: s.dailyCount, filters: filtersFromSettings(s) });
  return { ...r, existing: false };
}

/** Recria o simulado de hoje (apenas se ainda não foi iniciado), p.ex. após mudar configurações. */
export async function regenerateTodayDaily(): Promise<CreateResult> {
  const cur = await getTodayDaily();
  if (cur && (cur.status === 'finalizado' || Object.keys(cur.answers).length > 0)) {
    throw new Error('O simulado de hoje já foi iniciado; finalize-o ou crie um simulado personalizado.');
  }
  if (cur) {
    await db.simulados.delete(cur.id);
    await enqueue('simulados', cur.id, null, 'delete');
  }
  const s = await getSettings();
  return createSimulado({ kind: 'diario', count: s.dailyCount, filters: filtersFromSettings(s) });
}

/** Salvamento automático do progresso durante a resolução. */
export async function saveProgress(id: string, patch: Partial<Pick<Simulado, 'answers' | 'timeSpentMs' | 'currentIndex' | 'elapsedMs' | 'startedAt'>>) {
  const cur = await db.simulados.get(id);
  if (!cur || cur.status === 'finalizado') return;
  const next = { ...cur, ...patch, updatedAt: Date.now() };
  await db.simulados.put(next);
  await enqueue('simulados', id, next);
}

export async function deleteSimulado(id: string) {
  const s = await db.simulados.get(id);
  if (!s || s.status === 'finalizado') throw new Error('Simulados finalizados fazem parte do histórico e não são apagados.');
  await db.simulados.delete(id);
  await enqueue('simulados', id, null, 'delete');
}

/**
 * Finaliza o simulado: calcula o resultado, grava as tentativas (histórico) e atualiza o
 * caderno de erros / repetição espaçada. Tudo em uma única transação.
 */
export async function finalizeSimulado(id: string, elapsedMs?: number): Promise<Simulado> {
  return db.transaction('rw', [db.simulados, db.questions, db.attempts, db.reviews, db.outbox], async () => {
    const sim = await db.simulados.get(id);
    if (!sim) throw new Error('Simulado não encontrado');
    if (sim.status === 'finalizado') return sim;
    const qs = await db.questions.bulkGet(sim.questionIds);
    const byId = new Map(qs.filter(Boolean).map((q) => [q!.id, q!]));
    const now = Date.now();
    const today = dateKey(now);
    const elapsed = elapsedMs ?? sim.elapsedMs;
    const result = summarizeSimulado(sim.questionIds, sim.answers, (qid) => byId.get(qid)?.correct ?? null, elapsed);
    const previousAttempts = await db.attempts.toArray();
    const topicAcc = topicAccuracyMap(previousAttempts);
    for (const qid of sim.questionIds) {
      const q = byId.get(qid);
      if (!q) continue;
      const chosen = (sim.answers[qid] ?? null) as Letter | null;
      const correct = chosen === null ? null : chosen === q.correct;
      const attempt: Attempt = {
        id: `${sim.id}:${qid}`,
        simuladoId: sim.id,
        questionId: qid,
        chosen,
        correct,
        timeMs: Math.round(sim.timeSpentMs[qid] ?? 0),
        answeredAt: now,
        dateKey: today,
        area: q.area,
        topic: q.topic,
        institutionId: q.institutionId,
        updatedAt: now,
      };
      await db.attempts.put(attempt);
      await enqueue('attempts', attempt.id, attempt);
      if (correct !== null) {
        const prev = await db.reviews.get(qid);
        const next = applyReviewResult(prev, correct, { today, now, topicAccuracy: q.topic ? topicAcc.get(q.topic) ?? null : null });
        if (next) {
          next.questionId = qid;
          if (!prev) next.firstWrongAt = now;
          await db.reviews.put(next);
          await enqueue('reviews', qid, next);
        }
      }
    }
    const done: Simulado = { ...sim, status: 'finalizado', finishedAt: now, elapsedMs: elapsed, result, updatedAt: now };
    await db.simulados.put(done);
    await enqueue('simulados', done.id, done);
    return done;
  });
}

// ---------- Marcações (favoritas, revisar, sinalizar) ----------

async function updateMark(questionId: string, fn: (m: QuestionMark) => QuestionMark) {
  const cur = (await db.marks.get(questionId)) ?? { questionId, favorite: false, toReview: false, flag: null, updatedAt: 0 };
  const next = { ...fn(cur), updatedAt: Date.now() };
  await db.marks.put(next);
  await enqueue('marks', questionId, next);
  return next;
}

export const toggleFavorite = (qid: string) => updateMark(qid, (m) => ({ ...m, favorite: !m.favorite }));
export const toggleToReview = (qid: string) => updateMark(qid, (m) => ({ ...m, toReview: !m.toReview }));
export async function flagQuestion(qid: string, reason: FlagReason, note: string) {
  const m = await updateMark(qid, (cur) => ({ ...cur, flag: { reason, note, at: Date.now() } }));
  // Relato enviado à equipe de curadoria quando houver servidor (chave única: não deduplica)
  await enqueue('reports', uid(), { questionId: qid, reason, note });
  return m;
}
export const clearFlag = (qid: string) => updateMark(qid, (m) => ({ ...m, flag: null }));

// ---------- Banco de questões ----------

export interface DuplicateInfo {
  exact: Question | null;
}

export async function findExactDuplicate(hash: string, exceptId?: string): Promise<Question | null> {
  const list = await db.questions.where('contentHash').equals(hash).toArray();
  return list.find((q) => q.id !== exceptId) ?? null;
}

export async function upsertExam(exam: Exam) {
  await db.exams.put(exam);
  await enqueue('catalog:exams', exam.id, exam);
}

export async function upsertQuestions(questions: Question[]) {
  await db.questions.bulkPut(questions);
  for (const q of questions) await enqueue('catalog:questions', q.id, q);
}

/** Apaga questões do banco. O histórico de respostas é mantido (ver purgeQuestions). */
export async function deleteQuestions(ids: string[]): Promise<PurgeResult> {
  return purgeQuestions(ids, true);
}

/** Apaga todas as questões do banco (publicadas e rascunhos); as de demonstração só se estiverem em uso. */
export async function deleteAllQuestions(opts: { includeDemo: boolean }): Promise<PurgeResult> {
  const ids = (await db.questions.filter((q) => opts.includeDemo || q.origin !== 'demonstracao').toArray()).map((q) => q.id);
  return purgeQuestions(ids, true);
}

/** Backup completo (dados do usuário + banco local) em JSON. */
export async function exportBackup() {
  const [settings, simulados, attempts, reviews, marks, institutions, boards, exams, questions] = await Promise.all([
    db.settings.toArray(),
    db.simulados.toArray(),
    db.attempts.toArray(),
    db.reviews.toArray(),
    db.marks.toArray(),
    db.institutions.toArray(),
    db.boards.toArray(),
    db.exams.toArray(),
    db.questions.toArray(),
  ]);
  return { format: 'residencia-pwa-backup', version: 1, exportedAt: new Date().toISOString(), settings, simulados, attempts, reviews, marks, institutions, boards, exams, questions };
}

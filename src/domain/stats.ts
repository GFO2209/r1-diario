import { AREAS } from './catalog';
import type { AreaId, Attempt, Simulado } from './types';
import { addDays } from './util';

/**
 * Convenções (exibidas na interface):
 * - "Questões resolvidas" = questões respondidas em simulados finalizados (cada resolução conta).
 * - "% de acertos" = acertos ÷ questões respondidas (não respondidas ficam fora).
 * - "Aproveitamento do simulado" = acertos ÷ total de questões do simulado (como na prova real).
 * - Médias de período (7/30 dias) são ponderadas pelo número de questões, não médias de percentuais.
 * - Tempo médio por questão = tempo de tela somado ÷ questões respondidas.
 */
export interface Tally {
  answered: number;
  correct: number;
  timeMs: number;
}

const empty = (): Tally => ({ answered: 0, correct: 0, timeMs: 0 });

export function accuracy(t: Tally): number | null {
  return t.answered ? (t.correct / t.answered) * 100 : null;
}

function add(t: Tally, a: Attempt) {
  if (a.chosen === null) return;
  t.answered++;
  if (a.correct) t.correct++;
  t.timeMs += a.timeMs;
}

export interface Overview {
  totalAnswered: number;
  totalCorrect: number;
  simuladosDone: number;
  overallAccuracy: number | null;
  last7: Tally;
  last30: Tally;
  avgTimePerQuestionMs: number | null;
  lastSimulado: { id: string; dateKey: string; total: number; correct: number; score: number | null } | null;
}

export function overview(attempts: Attempt[], simulados: Simulado[], today: string): Overview {
  const all = empty();
  const l7 = empty();
  const l30 = empty();
  const from7 = addDays(today, -6);
  const from30 = addDays(today, -29);
  for (const a of attempts) {
    add(all, a);
    if (a.dateKey >= from7 && a.dateKey <= today) add(l7, a);
    if (a.dateKey >= from30 && a.dateKey <= today) add(l30, a);
  }
  const done = simulados.filter((s) => s.status === 'finalizado' && s.result).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const last = done[0];
  return {
    totalAnswered: all.answered,
    totalCorrect: all.correct,
    simuladosDone: done.length,
    overallAccuracy: accuracy(all),
    last7: l7,
    last30: l30,
    avgTimePerQuestionMs: all.answered ? all.timeMs / all.answered : null,
    lastSimulado: last
      ? {
          id: last.id,
          dateKey: last.dateKey,
          total: last.result!.total,
          correct: last.result!.correct,
          score: last.result!.total ? (last.result!.correct / last.result!.total) * 100 : null,
        }
      : null,
  };
}

export interface DayPoint {
  dateKey: string;
  answered: number;
  correct: number;
  accuracy: number | null;
}

export function dailySeries(attempts: Attempt[], today: string, days = 30, filter?: (a: Attempt) => boolean): DayPoint[] {
  const byDay = new Map<string, Tally>();
  for (const a of attempts) {
    if (filter && !filter(a)) continue;
    const t = byDay.get(a.dateKey) ?? empty();
    add(t, a);
    byDay.set(a.dateKey, t);
  }
  const out: DayPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const k = addDays(today, -i);
    const t = byDay.get(k) ?? empty();
    out.push({ dateKey: k, answered: t.answered, correct: t.correct, accuracy: accuracy(t) });
  }
  return out;
}

export interface GroupStat {
  key: string;
  label: string;
  answered: number;
  correct: number;
  accuracy: number | null;
}

export function byArea(attempts: Attempt[]): (GroupStat & { area: AreaId })[] {
  return AREAS.map((a) => {
    const t = empty();
    for (const x of attempts) if (x.area === a.id) add(t, x);
    return { key: a.id, area: a.id, label: a.label, answered: t.answered, correct: t.correct, accuracy: accuracy(t) };
  });
}

export function groupBy(attempts: Attempt[], keyOf: (a: Attempt) => string | null, labelOf: (k: string) => string = (k) => k): GroupStat[] {
  const map = new Map<string, Tally>();
  for (const a of attempts) {
    const k = keyOf(a);
    if (!k) continue;
    const t = map.get(k) ?? empty();
    add(t, a);
    map.set(k, t);
  }
  return [...map.entries()].map(([k, t]) => ({ key: k, label: labelOf(k), answered: t.answered, correct: t.correct, accuracy: accuracy(t) }));
}

export interface WeakTopic extends GroupStat {
  area: AreaId | null;
  /** Limite inferior do intervalo de Wilson (95%) — usado para ordenar sem super-valorizar amostras pequenas. */
  lowerBound: number;
  isWeak: boolean;
}

export function wilsonLower(correct: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = correct / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.max(0, (centre - margin) / denom);
}

/**
 * Ranking de assuntos por desempenho (pior primeiro). Exige um mínimo de questões respondidas.
 * Um assunto é marcado como ponto fraco quando o acerto está abaixo de 60% ou 10 p.p. abaixo da média geral.
 */
export function topicRanking(attempts: Attempt[], minAnswered = 3): WeakTopic[] {
  const areaOf = new Map<string, AreaId | null>();
  for (const a of attempts) if (a.topic) areaOf.set(a.topic, a.area);
  const overall = accuracy(attempts.reduce((t, a) => (add(t, a), t), empty())) ?? 0;
  return groupBy(attempts, (a) => a.topic)
    .filter((g) => g.answered >= minAnswered)
    .map((g) => {
      const acc = g.accuracy ?? 0;
      return {
        ...g,
        area: areaOf.get(g.key) ?? null,
        lowerBound: wilsonLower(g.correct, g.answered),
        isWeak: acc < 60 || acc < overall - 10,
      };
    })
    .sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0) || b.answered - a.answered);
}

export function topicAccuracyMap(attempts: Attempt[], minAnswered = 5): Map<string, number> {
  const m = new Map<string, number>();
  for (const g of groupBy(attempts, (a) => a.topic)) if (g.answered >= minAnswered && g.accuracy !== null) m.set(g.key, g.accuracy / 100);
  return m;
}

/** Tempo estimado: média pessoal (se houver ≥ 10 respostas) ou 3 min/questão, padrão de provas de residência. */
export function estimateMinutes(count: number, avgTimePerQuestionMs: number | null, answeredSample: number): number {
  const perQ = avgTimePerQuestionMs && answeredSample >= 10 ? avgTimePerQuestionMs / 60000 : 3;
  return Math.max(1, Math.round(count * perQ));
}

export function summarizeSimulado(questionIds: string[], answers: Record<string, string | null>, correctOf: (id: string) => string | null, elapsedMs: number) {
  let answered = 0;
  let correct = 0;
  for (const id of questionIds) {
    const a = answers[id] ?? null;
    if (a === null) continue;
    answered++;
    if (a === correctOf(id)) correct++;
  }
  return { total: questionIds.length, answered, correct, wrong: answered - correct, unanswered: questionIds.length - answered, elapsedMs };
}

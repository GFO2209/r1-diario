import type { ReviewState } from './types';
import { addDays, daysBetween } from './util';

/** Acertos consecutivos necessários para uma questão errada ser considerada dominada. */
export const MASTERY_STREAK = 3;
const MIN_EASE = 1.3;
const MAX_EASE = 2.8;
const START_EASE = 2.3;

export interface SrsContext {
  today: string; // AAAA-MM-DD
  now: number;
  /** Taxa de acerto do usuário no assunto (0–1), quando houver amostra suficiente. */
  topicAccuracy: number | null;
}

/**
 * Atualiza o estado de revisão após uma resolução.
 * - Erro: entra (ou volta) no caderno de erros, revisão no dia seguinte.
 * - Acerto de questão que já foi errada: intervalo cresce (3 d, 7 d, depois intervalo × facilidade),
 *   considerando o tempo real desde a última resolução, o número de erros e a dificuldade do assunto.
 * - Só é marcada como dominada após MASTERY_STREAK acertos seguidos — um acerto isolado não remove
 *   a questão do caderno de erros.
 * - Acerto de questão que nunca foi errada não cria estado de revisão.
 */
export function applyReviewResult(prev: ReviewState | undefined, correct: boolean, ctx: SrsContext): ReviewState | undefined {
  if (correct && !prev) return undefined;
  if (!correct) {
    const base: ReviewState = prev ?? {
      questionId: '',
      wrongCount: 0,
      correctCount: 0,
      streak: 0,
      intervalDays: 0,
      ease: START_EASE,
      dueDate: ctx.today,
      lastResult: 'errado',
      lastSeenAt: ctx.now,
      firstWrongAt: ctx.now,
      status: 'pendente',
      updatedAt: ctx.now,
    };
    return {
      ...base,
      wrongCount: base.wrongCount + 1,
      streak: 0,
      intervalDays: 1,
      ease: prev ? Math.max(MIN_EASE, base.ease - 0.2) : START_EASE,
      dueDate: addDays(ctx.today, 1),
      lastResult: 'errado',
      lastSeenAt: ctx.now,
      status: 'pendente',
      updatedAt: ctx.now,
    };
  }
  const p = prev!;
  const streak = p.streak + 1;
  const elapsed = Math.max(0, daysBetween(dateKeyFromMs(p.lastSeenAt), ctx.today));
  let interval: number;
  if (streak === 1) interval = 3;
  else if (streak === 2) interval = 7;
  else interval = Math.max(p.intervalDays, elapsed) * p.ease;
  // Mais erros acumulados → intervalos mais curtos
  interval = interval / (1 + 0.15 * Math.max(0, p.wrongCount - 1));
  // Assunto difícil para o usuário → intervalos mais curtos
  if (ctx.topicAccuracy !== null && ctx.topicAccuracy < 0.5) interval *= 0.7;
  interval = Math.max(1, Math.round(interval));
  return {
    ...p,
    correctCount: p.correctCount + 1,
    streak,
    intervalDays: interval,
    ease: Math.min(MAX_EASE, p.ease + 0.05),
    dueDate: addDays(ctx.today, interval),
    lastResult: 'certo',
    lastSeenAt: ctx.now,
    status: streak >= MASTERY_STREAK ? 'dominada' : 'pendente',
    updatedAt: ctx.now,
  };
}

function dateKeyFromMs(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function isDue(s: ReviewState, today: string): boolean {
  return s.status === 'pendente' && s.dueDate <= today;
}

/** Prioridade de revisão: maior = mais urgente. */
export function reviewPriority(s: ReviewState, today: string): number {
  const overdue = daysBetween(s.dueDate, today); // positivo = atrasada
  const dueBonus = overdue >= 0 ? 100 + Math.min(overdue, 30) * 2 : Math.max(0, 40 + overdue * 5);
  return dueBonus + s.wrongCount * 6 - s.streak * 12;
}

import type { Question } from '../domain/types';
import { dateKey } from '../domain/util';
import { db, enqueueMany } from './db';

export interface PurgeResult {
  /** Questões apagadas. */
  deleted: number;
  /** Provas que ficaram sem nenhuma questão e foram apagadas junto. */
  exams: number;
}

const answered = (answers: Record<string, unknown>) => Object.values(answers).some(Boolean);

/**
 * Apaga questões do aparelho: a questão, as figuras, a explicação de IA em cache, as marcações e o
 * item do caderno de erros (que não teriam mais o que mostrar). O histórico de respostas
 * (tentativas e simulados concluídos) fica: o Desempenho continua contando o que já foi feito.
 *
 * Simulados ainda não começados deixam de apontar para as questões apagadas; o simulado do dia
 * que ainda não foi começado é descartado para ser gerado de novo com o banco atual.
 *
 * `propagate`: põe as exclusões na fila de sincronização (administrador → servidor). Falso quando
 * a exclusão veio do próprio servidor.
 */
export async function purgeQuestions(ids: string[], propagate: boolean): Promise<PurgeResult> {
  const today = dateKey();
  return db.transaction('rw', [db.questions, db.images, db.explanations, db.reviews, db.marks, db.exams, db.simulados, db.outbox], async () => {
    const qs = (await db.questions.bulkGet([...new Set(ids)])).filter((q): q is Question => !!q);
    if (!qs.length) return { deleted: 0, exams: 0 };
    const found = qs.map((q) => q.id);
    const gone = new Set(found);

    await db.questions.bulkDelete(found);
    await db.images.where('questionId').anyOf(found).delete();
    await db.explanations.bulkDelete(found);
    const reviews = (await db.reviews.bulkGet(found)).filter((r) => !!r).map((r) => r!.questionId);
    const marks = (await db.marks.bulkGet(found)).filter((m) => !!m).map((m) => m!.questionId);
    await db.reviews.bulkDelete(reviews);
    await db.marks.bulkDelete(marks);

    // Provas que ficaram vazias
    const orphanExams: string[] = [];
    for (const examId of new Set(qs.map((q) => q.examId))) {
      if ((await db.questions.where('examId').equals(examId).count()) === 0) orphanExams.push(examId);
    }
    await db.exams.bulkDelete(orphanExams);

    // Simulados não começados
    const dropped: string[] = [];
    const changed = [];
    for (const s of await db.simulados.filter((s) => s.status !== 'finalizado' && !answered(s.answers) && s.questionIds.some((id) => gone.has(id))).toArray()) {
      const rest = s.questionIds.filter((id) => !gone.has(id));
      if ((s.kind === 'diario' && s.dateKey === today) || rest.length === 0) dropped.push(s.id);
      else changed.push({ ...s, questionIds: rest, currentIndex: 0, updatedAt: Date.now() });
    }
    await db.simulados.bulkDelete(dropped);
    await db.simulados.bulkPut(changed);

    if (propagate) {
      await enqueueMany('catalog:questions', found.map((key) => ({ key, op: 'delete' as const })));
      await enqueueMany('catalog:exams', orphanExams.map((key) => ({ key, op: 'delete' as const })));
      await enqueueMany('reviews', reviews.map((key) => ({ key, op: 'delete' as const })));
      await enqueueMany('marks', marks.map((key) => ({ key, op: 'delete' as const })));
    }
    // Os simulados são do usuário: a mudança vale também quando a exclusão veio do servidor.
    await enqueueMany('simulados', [...dropped.map((key) => ({ key, op: 'delete' as const })), ...changed.map((s) => ({ key: s.id, op: 'upsert' as const, payload: s }))]);

    return { deleted: found.length, exams: orphanExams.length };
  });
}

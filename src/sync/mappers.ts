import type { Attempt, Board, Exam, Institution, Question, QuestionMark, ReviewState, Settings, Simulado } from '../domain/types';

type Row = Record<string, unknown>;
const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);
const ms = (s: unknown) => (typeof s === 'string' ? Date.parse(s) : typeof s === 'number' ? s : 0);

export const institutionToRow = (i: Institution): Row => ({ id: i.id, name: i.name, short_name: i.shortName, kind: i.kind, uf: i.uf, region: i.region, note: i.note ?? null });
export const rowToInstitution = (r: Row): Institution => ({
  id: r.id as string, name: r.name as string, shortName: r.short_name as string, kind: r.kind as Institution['kind'], uf: (r.uf as string) ?? null, region: (r.region as Institution['region']) ?? 'Não informada', note: (r.note as string) ?? null,
});

export const boardToRow = (b: Board): Row => ({ id: b.id, name: b.name, full_name: b.fullName ?? null });
export const rowToBoard = (r: Row): Board => ({ id: r.id as string, name: r.name as string, fullName: (r.full_name as string) ?? null });

export const examToRow = (e: Exam): Row => ({
  id: e.id, institution_id: e.institutionId, board_id: e.boardId, process_name: e.processName, year: e.year, exam_type: e.examType,
  source_type: e.sourceType, source_url: e.sourceUrl, source_note: e.sourceNote, answer_key_status: e.answerKeyStatus, created_at: iso(e.createdAt),
});
export const rowToExam = (r: Row): Exam => ({
  id: r.id as string, institutionId: r.institution_id as string, boardId: (r.board_id as string) ?? null, processName: r.process_name as string, year: r.year as number,
  examType: (r.exam_type as string) ?? null, sourceType: r.source_type as Exam['sourceType'], sourceUrl: (r.source_url as string) ?? null, sourceNote: (r.source_note as string) ?? null,
  answerKeyStatus: r.answer_key_status as Exam['answerKeyStatus'], createdAt: ms(r.created_at), updatedAt: ms(r.updated_at),
});

export const questionToRow = (q: Question): Row => ({
  id: q.id, exam_id: q.examId, institution_id: q.institutionId, year: q.year, number: q.number, stem: q.stem, options: q.options, correct: q.correct,
  annulled: q.annulled, area: q.area, topic: q.topic, subtopic: q.subtopic, difficulty: q.difficulty, origin: q.origin, reference: q.reference,
  image_ids: q.imageIds, commentary: q.commentary, content_hash: q.contentHash, status: q.status, created_at: iso(q.createdAt),
});
export const rowToQuestion = (r: Row): Question => ({
  id: r.id as string, examId: r.exam_id as string, institutionId: r.institution_id as string, year: r.year as number, number: (r.number as number) ?? null,
  stem: r.stem as string, options: r.options as Question['options'], correct: (r.correct as Question['correct']) ?? null, annulled: !!r.annulled,
  area: (r.area as Question['area']) ?? null, topic: (r.topic as string) ?? null, subtopic: (r.subtopic as string) ?? null, difficulty: (r.difficulty as Question['difficulty']) ?? null,
  origin: r.origin as Question['origin'], reference: r.reference as string, imageIds: (r.image_ids as string[]) ?? [], commentary: (r.commentary as Question['commentary']) ?? null,
  contentHash: r.content_hash as string, status: r.status as Question['status'], createdAt: ms(r.created_at), updatedAt: ms(r.updated_at),
});

export const settingsToRow = (s: Settings): Row => ({ data: s });
export const rowToSettings = (r: Row): Settings => r.data as Settings;

export const simuladoToRow = (s: Simulado): Row => ({ id: s.id, kind: s.kind, status: s.status, date_key: s.dateKey, data: s });
export const rowToSimulado = (r: Row): Simulado => r.data as Simulado;

export const attemptToRow = (a: Attempt): Row => ({
  id: a.id, simulado_id: a.simuladoId, question_id: a.questionId, chosen: a.chosen, correct: a.correct, time_ms: a.timeMs, answered_at: iso(a.answeredAt),
  date_key: a.dateKey, area: a.area, topic: a.topic, institution_id: a.institutionId,
});
export const rowToAttempt = (r: Row): Attempt => ({
  id: r.id as string, simuladoId: r.simulado_id as string, questionId: r.question_id as string, chosen: (r.chosen as Attempt['chosen']) ?? null,
  correct: (r.correct as boolean | null) ?? null, timeMs: (r.time_ms as number) ?? 0, answeredAt: ms(r.answered_at), dateKey: String(r.date_key).slice(0, 10),
  area: (r.area as Attempt['area']) ?? null, topic: (r.topic as string) ?? null, institutionId: (r.institution_id as string) ?? '', updatedAt: ms(r.updated_at),
});

export const reviewToRow = (s: ReviewState): Row => ({ question_id: s.questionId, status: s.status, due_date: s.dueDate, data: s });
export const rowToReview = (r: Row): ReviewState => r.data as ReviewState;

export const markToRow = (m: QuestionMark): Row => ({ question_id: m.questionId, favorite: m.favorite, to_review: m.toReview, flag: m.flag });
export const rowToMark = (r: Row): QuestionMark => ({
  questionId: r.question_id as string, favorite: !!r.favorite, toReview: !!r.to_review, flag: (r.flag as QuestionMark['flag']) ?? null, updatedAt: ms(r.updated_at),
});

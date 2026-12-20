import { importedExplanationMatches, type AreaId, type Board, type Difficulty, type Exam, type Institution, type Letter, type ManualCommentary, type Question, type QuestionImage, type QuestionOrigin, type SourceType } from '../domain/types';
import { contentHash, uid } from '../domain/util';
import { DuplicateIndex, type DuplicateMatch } from './dedupe';
import type { KeyValue } from './parseAnswerKey';
import type { ParsedQuestion } from './parseQuestions';
import { importExplanation } from './explanation';
import type { NormalizedQuestion } from './structured';
import { suggestArea, suggestTopics } from './topicSuggest';

export interface DraftImage {
  id: string;
  blob?: Blob;
  url?: string;
  mime: string;
}

/** Questão em revisão (antes de publicar). */
export interface Draft {
  tempId: string;
  number: number | null;
  stem: string;
  options: { letter: Letter; text: string }[];
  correct: Letter | null;
  annulled: boolean;
  area: AreaId | null;
  topic: string | null;
  difficulty: Difficulty | null;
  origin: QuestionOrigin;
  images: DraftImage[];
  commentary: string;
  /** Explicação completa importada (IA externa); vale só enquanto bater com o gabarito oficial. */
  explanation: ManualCommentary | null;
  /** O arquivo indicou que a questão depende de uma figura que ainda precisa ser anexada. */
  needsFigure: boolean;
  /** Questão idêntica já existe sem explicação: a explicação importada será adicionada a ela. */
  enrichTarget?: string | null;
  warnings: string[];
  duplicate: DuplicateMatch | null;
  include: boolean;
  suggestedTopics: { area: AreaId; topic: string }[];
}

export interface ExamMeta {
  institutionId: string;
  boardId: string | null;
  processName: string;
  year: number;
  examType: string | null;
  sourceType: Exclude<SourceType, 'demonstracao'>;
  sourceUrl: string | null;
  sourceNote: string | null;
  answerKeyStatus: Exam['answerKeyStatus'];
  /** O usuário confirmou que o arquivo é a prova oficial (origem verificada). */
  originConfirmed: boolean;
  /** Área padrão quando a prova não tem seções (ex.: prova de uma só especialidade). */
  defaultArea: AreaId | null;
}

/** Faixas de numeração por área, p.ex. "1-20 clínica". */
export interface AreaRange {
  from: number;
  to: number;
  area: AreaId;
}

export function areaFromRanges(n: number | null, ranges: AreaRange[]): AreaId | null {
  if (n === null) return null;
  return ranges.find((r) => n >= r.from && n <= r.to)?.area ?? null;
}

export function draftsFromParsed(
  parsed: ParsedQuestion[],
  key: Map<number, KeyValue> | null,
  meta: ExamMeta,
  ranges: AreaRange[],
  images: (DraftImage | null)[],
  index: DuplicateIndex,
): Draft[] {
  return parsed.map((p) => {
    const k = key?.get(p.number) ?? null;
    const text = p.stem + ' ' + p.options.map((o) => o.text).join(' ');
    const area = areaFromRanges(p.number, ranges) ?? p.areaHint ?? meta.defaultArea ?? suggestArea(text, null);
    const topics = suggestTopics(text, area);
    const warnings = [...p.warnings];
    if (key && k === null) warnings.push('Questão não encontrada no gabarito.');
    if (!key) warnings.push('Sem gabarito: importe o gabarito oficial ou informe manualmente.');
    if (k && k !== 'ANULADA' && !p.options.some((o) => o.letter === k)) warnings.push(`Gabarito "${k}" não corresponde a uma alternativa extraída.`);
    if (p.imageIndexes.length) warnings.push('Contém imagem extraída automaticamente: confira o recorte.');
    const dup = index.find(p.stem, p.options);
    return {
      tempId: uid(),
      number: p.number,
      stem: p.stem,
      options: p.options,
      correct: k && k !== 'ANULADA' ? k : null,
      annulled: k === 'ANULADA',
      area,
      topic: topics.find((t) => t.area === area)?.topic ?? null,
      difficulty: null,
      origin: meta.originConfirmed ? 'oficial' : 'nao_confirmada',
      images: p.imageIndexes.map((i) => images[i]).filter((x): x is DraftImage => !!x),
      commentary: '',
      explanation: null,
      needsFigure: false,
      warnings,
      duplicate: dup,
      include: !dup?.exact,
      suggestedTopics: topics.map(({ area: a, topic }) => ({ area: a, topic })),
    };
  });
}

export function draftsFromStructured(qs: NormalizedQuestion[], meta: ExamMeta, index: DuplicateIndex, explanationAuthor?: string | null): Draft[] {
  return qs.map((q) => {
    const text = q.stem + ' ' + q.options.map((o) => o.text).join(' ');
    const area = q.area ?? meta.defaultArea ?? suggestArea(text, null);
    const topics = suggestTopics(text, area);
    const warnings: string[] = [];
    if (q.options.length < 4) warnings.push(`Foram encontradas ${q.options.length} alternativas.`);
    if (!q.correct && !q.annulled) warnings.push('Sem gabarito.');
    if (q.correct && !q.options.some((o) => o.letter === q.correct)) warnings.push(`Gabarito "${q.correct}" não corresponde a uma alternativa.`);
    if (q.needsFigure && q.images.length === 0) warnings.push('A questão depende de uma figura: envie a imagem (por exemplo, um print do PDF) antes de publicar.');
    const exp = importExplanation(q.explanation, q, explanationAuthor);
    warnings.push(...exp.warnings);
    const dup = index.find(q.stem, q.options);
    return {
      tempId: uid(),
      number: q.number,
      stem: q.stem,
      options: q.options,
      correct: q.correct,
      annulled: q.annulled,
      area,
      topic: q.topic ?? topics.find((t) => t.area === area)?.topic ?? null,
      difficulty: q.difficulty,
      // O arquivo não confirma origem oficial sozinho: isso depende da confirmação na revisão
      origin: q.origin === 'adaptada' ? 'adaptada' : meta.originConfirmed ? 'oficial' : 'nao_confirmada',
      images: q.images.map((src) => ({ id: uid(), url: src, mime: src.startsWith('data:image/') ? src.slice(5, src.indexOf(';')) : 'image/*' })),
      commentary: q.commentary ?? '',
      explanation: exp.commentary,
      needsFigure: q.needsFigure,
      warnings,
      duplicate: dup,
      include: !dup?.exact,
      suggestedTopics: topics.map(({ area: a, topic }) => ({ area: a, topic })),
    };
  });
}

/** Regras mínimas para publicar no banco (o restante fica como rascunho). */
export function publishProblems(d: Draft): string[] {
  const p: string[] = [];
  if (!d.stem.trim()) p.push('enunciado vazio');
  if (d.options.filter((o) => o.text.trim() || d.images.length).length < 2) p.push('menos de 2 alternativas');
  if (!d.annulled && !d.correct) p.push('sem gabarito');
  if (d.correct && !d.options.some((o) => o.letter === d.correct)) p.push('gabarito fora das alternativas');
  if (!d.area) p.push('sem grande área');
  if (d.needsFigure && d.images.length === 0) p.push('falta a figura');
  if (d.explanation && !importedExplanationMatches(d.explanation, d)) p.push('explicação não confere com o gabarito');
  return p;
}

export function buildReference(inst: Institution | undefined, board: Board | undefined, meta: ExamMeta, number: number | null): string {
  const parts = [
    board ? `${board.name}` : null,
    inst ? inst.shortName : meta.institutionId,
    `${meta.processName} (${meta.year})`,
    number !== null ? `questão ${number}` : null,
  ].filter(Boolean);
  return parts.join(' — ');
}

export function examFromMeta(meta: ExamMeta, existing?: Exam): Exam {
  const now = Date.now();
  return {
    id: existing?.id ?? uid(),
    institutionId: meta.institutionId,
    boardId: meta.boardId,
    processName: meta.processName,
    year: meta.year,
    examType: meta.examType,
    sourceType: meta.sourceType,
    sourceUrl: meta.sourceUrl,
    sourceNote: meta.sourceNote,
    answerKeyStatus: meta.answerKeyStatus,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export function draftToQuestion(d: Draft, exam: Exam, reference: string, publish: boolean): { question: Question; images: QuestionImage[] } {
  const now = Date.now();
  const id = uid();
  const images: QuestionImage[] = d.images.map((im) => ({ id: im.id, questionId: id, mime: im.mime, blob: im.blob, url: im.url ?? null }));
  const options = d.options.map((o) => ({ letter: o.letter, text: o.text.trim() }));
  return {
    question: {
      id,
      examId: exam.id,
      institutionId: exam.institutionId,
      year: exam.year,
      number: d.number,
      stem: d.stem.trim(),
      options,
      correct: d.annulled ? null : d.correct,
      annulled: d.annulled,
      area: d.area,
      topic: d.topic,
      subtopic: null,
      difficulty: d.difficulty,
      origin: d.origin,
      reference,
      imageIds: images.map((i) => i.id),
      commentary: d.explanation ?? (d.commentary.trim() ? { author: 'Comentário do material importado', text: d.commentary.trim() } : null),
      contentHash: contentHash(d.stem, options),
      status: publish ? 'publicada' : 'rascunho',
      createdAt: now,
      updatedAt: now,
    },
    images,
  };
}

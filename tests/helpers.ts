import type { AreaId, Difficulty, GenerationFilters, Question } from '../src/domain/types';
import { contentHash } from '../src/domain/util';

let n = 0;
export function makeQuestion(p: Partial<Question> & { area: AreaId }): Question {
  n++;
  const stem = p.stem ?? `Enunciado único número ${n} sobre o paciente ${n * 7919} com achados ${n * 104729}`;
  const options = p.options ?? (['A', 'B', 'C', 'D', 'E'] as const).map((l) => ({ letter: l, text: `Alternativa ${l} da questão ${n}` }));
  return {
    id: p.id ?? `q${n}`,
    examId: p.examId ?? 'e1',
    institutionId: p.institutionId ?? 'enare',
    year: p.year ?? 2024,
    number: n,
    stem,
    options,
    correct: p.correct === undefined ? 'A' : p.correct,
    annulled: p.annulled ?? false,
    area: p.area,
    topic: p.topic ?? null,
    subtopic: null,
    difficulty: (p.difficulty ?? null) as Difficulty | null,
    origin: p.origin ?? 'oficial',
    reference: 'teste',
    imageIds: [],
    commentary: null,
    contentHash: contentHash(stem, options),
    status: p.status ?? 'publicada',
    createdAt: 0,
    updatedAt: 0,
  };
}

export const baseFilters = (over: Partial<GenerationFilters> = {}): GenerationFilters => ({
  institutionIds: [],
  areas: ['clinica', 'cirurgia', 'go', 'pediatria', 'preventiva'],
  yearFrom: null,
  yearTo: null,
  topics: [],
  difficulties: [],
  status: 'todas',
  includeDemo: false,
  ...over,
});

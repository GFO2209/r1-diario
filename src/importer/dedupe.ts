import type { Question, QuestionOption } from '../domain/types';
import { contentHash, jaccard, shingles } from '../domain/util';

export interface DuplicateMatch {
  questionId: string;
  similarity: number;
  exact: boolean;
}

/** Índice invertido de trigramas para achar candidatos a duplicata sem comparar tudo com tudo. */
export class DuplicateIndex {
  private byShingle = new Map<string, Set<string>>();
  private sets = new Map<string, Set<string>>();
  private hashes = new Map<string, string>();

  constructor(questions: Pick<Question, 'id' | 'stem' | 'options' | 'contentHash'>[] = []) {
    for (const q of questions) this.add(q.id, q.stem, q.options, q.contentHash);
  }

  add(id: string, stem: string, options: QuestionOption[], hash = contentHash(stem, options)) {
    const s = shingles(stem + ' ' + options.map((o) => o.text).join(' '));
    this.sets.set(id, s);
    this.hashes.set(hash, id);
    for (const sh of s) {
      let set = this.byShingle.get(sh);
      if (!set) this.byShingle.set(sh, (set = new Set()));
      set.add(id);
    }
  }

  /** Retorna a melhor correspondência com similaridade ≥ threshold (padrão 0,85). */
  find(stem: string, options: QuestionOption[], threshold = 0.85, exceptId?: string): DuplicateMatch | null {
    const hash = contentHash(stem, options);
    const exactId = this.hashes.get(hash);
    if (exactId && exactId !== exceptId) return { questionId: exactId, similarity: 1, exact: true };
    const s = shingles(stem + ' ' + options.map((o) => o.text).join(' '));
    const shared = new Map<string, number>();
    for (const sh of s) for (const id of this.byShingle.get(sh) ?? []) if (id !== exceptId) shared.set(id, (shared.get(id) ?? 0) + 1);
    let best: DuplicateMatch | null = null;
    const top = [...shared.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    for (const [id] of top) {
      const sim = jaccard(s, this.sets.get(id)!);
      if (sim >= threshold && (!best || sim > best.similarity)) best = { questionId: id, similarity: sim, exact: false };
    }
    return best;
  }
}

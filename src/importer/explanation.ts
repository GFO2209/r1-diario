import { LETTERS, type Letter, type ManualCommentary } from '../domain/types';
import { normalizeOptions, type RawExplanation } from './structured';

export const DEFAULT_EXPLANATION_AUTHOR = 'IA externa (não informada)';

/**
 * Converte a explicação que veio no arquivo em comentário da questão, aplicando as regras do app:
 * o gabarito oficial manda; explicação que defende outra alternativa, ou de questão sem gabarito, é descartada.
 */
export function importExplanation(
  raw: RawExplanation | null,
  q: { correct: Letter | null; annulled: boolean; options: { letter: Letter }[] },
  author: string | null | undefined,
): { commentary: ManualCommentary | null; warnings: string[] } {
  if (!raw) return { commentary: null, warnings: [] };
  const said = raw.resposta_considerada === 'ANULADA' ? null : raw.resposta_considerada;
  if (!q.annulled && !q.correct) return { commentary: null, warnings: ['Explicação descartada: a questão está sem gabarito oficial.'] };
  if (q.annulled && said !== null) return { commentary: null, warnings: [`Explicação descartada: a questão é anulada, mas a explicação elege a alternativa ${said}.`] };
  if (!q.annulled && said !== q.correct) {
    return { commentary: null, warnings: [`Explicação descartada: ela defende a alternativa ${said ?? '(nenhuma)'}, mas o gabarito oficial é ${q.correct}.`] };
  }
  const letters = new Set(q.options.map((o) => o.letter));
  const perOption: Partial<Record<Letter, string>> = {};
  for (const o of normalizeOptions(raw.alternativas)) if (letters.has(o.letter) && o.text) perOption[o.letter] = o.text;
  const missing = LETTERS.filter((l) => letters.has(l) && !perOption[l]);
  const warnings = missing.length ? [`A explicação não analisa a(s) alternativa(s) ${missing.join(', ')}.`] : [];
  const clean = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
  return {
    warnings,
    commentary: {
      kind: 'ia_externa',
      author: clean(author) ?? DEFAULT_EXPLANATION_AUTHOR,
      answer: q.annulled ? null : q.correct,
      text: raw.tema.trim(),
      reasoning: raw.raciocinio_clinico.trim(),
      whyCorrect: q.annulled ? null : clean(raw.por_que_correta),
      perOption,
      keyPoints: (raw.pontos_chave ?? []).map((x) => x.trim()).filter(Boolean),
      divergence: clean(raw.divergencia_gabarito),
      ambiguity: clean(raw.ambiguidade),
      references: (raw.referencias ?? []).map((x) => x.trim()).filter(Boolean),
      confidence: raw.confianca ?? null,
    },
  };
}

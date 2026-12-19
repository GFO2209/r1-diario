import type { Letter } from '../domain/types';

export type KeyValue = Letter | 'ANULADA';

export interface AnswerKeyResult {
  key: Map<number, KeyValue>;
  warnings: string[];
}

const ANNUL = /^(anulad[ao]s?|nula|\*|x|-{1,2}|—)$/i;

function toValue(tok: string): KeyValue | null {
  const t = tok.trim().replace(/[.,;]$/, '');
  if (/^[A-Ea-e]$/.test(t)) return t.toUpperCase() as Letter;
  if (ANNUL.test(t)) return 'ANULADA';
  return null;
}

/**
 * Lê gabaritos em formatos comuns:
 *  "01 - A", "1. B", "1) C", "Questão 1: D", "01 A 02 B 03 C", "12 ANULADA", "12 *"
 *  e tabelas em duas linhas ("1 2 3 4 5" seguida de "A B C D E").
 * Se houver mais de uma versão de prova no arquivo, use o texto da versão correta.
 */
export function parseAnswerKey(text: string): AnswerKeyResult {
  const key = new Map<number, KeyValue>();
  const warnings: string[] = [];
  const conflicts = new Set<number>();
  const set = (n: number, v: KeyValue) => {
    if (n < 1 || n > 300) return;
    const prev = key.get(n);
    if (prev && prev !== v) conflicts.add(n);
    key.set(n, v);
  };

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // Formato tabela: linha só de números seguida de linha só de respostas
  for (let i = 0; i + 1 < lines.length; i++) {
    const nums = lines[i].split(/\s+/);
    const vals = lines[i + 1].split(/\s+/);
    if (nums.length >= 3 && nums.every((t) => /^\d{1,3}$/.test(t)) && vals.length === nums.length && vals.every((t) => toValue(t) !== null)) {
      nums.forEach((n, j) => set(Number(n), toValue(vals[j])!));
      lines[i] = '';
      lines[i + 1] = '';
      i++;
    }
  }

  // Pares número → resposta (vários por linha)
  const pair = /(?:quest[aã]o\s*)?\b(\d{1,3})\s*(?:[.):\-–—=]\s*)?(?:[-–—]\s*)?(anulad[ao]s?|nula|[A-Ea-e](?![A-Za-zÀ-ú])|\*|X(?![A-Za-z]))/gi;
  for (const l of lines) {
    if (!l) continue;
    let m: RegExpExecArray | null;
    pair.lastIndex = 0;
    while ((m = pair.exec(l))) {
      const v = toValue(m[2]);
      if (v) set(Number(m[1]), v);
    }
  }

  if (conflicts.size) {
    warnings.push(
      `Respostas diferentes para a mesma questão (${[...conflicts].sort((a, b) => a - b).join(', ')}): o arquivo pode ter mais de uma versão/tipo de prova. Confira manualmente.`,
    );
  }
  if (key.size === 0) warnings.push('Nenhuma resposta identificada no gabarito.');
  return { key, warnings };
}

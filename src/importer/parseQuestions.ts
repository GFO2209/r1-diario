import type { AreaId, Letter } from '../domain/types';
import type { Line, PageImage } from './layout';

export interface ParsedOption {
  letter: Letter;
  text: string;
}

export interface ParsedQuestion {
  number: number;
  stem: string;
  options: ParsedOption[];
  /** Área sugerida pelo cabeçalho de seção da prova (ex.: "PEDIATRIA"). */
  areaHint: AreaId | null;
  start: { page: number; column: 0 | 1; top: number; order: number };
  endOrder: number;
  warnings: string[];
  imageIndexes: number[];
}

export interface ParseResult {
  questions: ParsedQuestion[];
  warnings: string[];
}

const LETTERS: Letter[] = ['A', 'B', 'C', 'D', 'E'];

const STRONG_START = /^quest[aã]o\s*(?:n[º°o.]*\s*)?(\d{1,3})\s*[.):\-–—]?\s*(.*)$/i;
const PUNCT_START = /^(\d{1,3})\s*[.)\-–—]\s*(.*)$/;
const WEAK_START = /^(\d{1,3})\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ"“(].*)$/;
const OPTION = /^\(?\s*([A-Ea-e])\s*\)\s*(.*)$|^([A-Ea-e])\s*[.\-–—:]\s+(.*)$/;

const SECTIONS: [RegExp, AreaId][] = [
  [/^(cl[ií]nica m[eé]dica|medicina interna)$/i, 'clinica'],
  [/^(cirurgia( geral)?|cl[ií]nica cir[uú]rgica)$/i, 'cirurgia'],
  [/^(ginecologia e obstetr[ií]cia|obstetr[ií]cia e ginecologia|ginecologia|obstetr[ií]cia|tocoginecologia)$/i, 'go'],
  [/^(pediatria)$/i, 'pediatria'],
  [/^(medicina preventiva( e social)?|sa[uú]de coletiva|medicina preventiva e social ?\/ ?sa[uú]de coletiva|medicina de fam[ií]lia e comunidade)$/i, 'preventiva'],
];

export function detectSection(text: string): AreaId | null {
  const t = text.replace(/[:\-–—]+$/, '').trim();
  if (t.length > 70 || t !== t.toUpperCase()) return null;
  for (const [re, area] of SECTIONS) if (re.test(t)) return area;
  return null;
}

/** Divide uma linha com várias alternativas, p.ex. "(A) 5 (B) 20 (C) 25". */
export function splitInlineOptions(text: string, expected: Letter): ParsedOption[] | null {
  const startIdx = LETTERS.indexOf(expected);
  if (startIdx < 0) return null;
  const re = /(?:^|\s)\(?([A-Ea-e])\)\s*/g;
  const hits: { letter: Letter; index: number; len: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const letter = m[1].toUpperCase() as Letter;
    if (letter === LETTERS[startIdx + hits.length]) hits.push({ letter, index: m.index, len: m[0].length });
  }
  if (hits.length < 2 || hits[0].index !== 0) return null;
  return hits.map((h, i) => ({
    letter: h.letter,
    text: text.slice(h.index + h.len, i + 1 < hits.length ? hits[i + 1].index : undefined).trim(),
  }));
}

function matchOption(text: string): { letter: Letter; rest: string } | null {
  const m = OPTION.exec(text);
  if (!m) return null;
  const letter = (m[1] ?? m[3]).toUpperCase() as Letter;
  return { letter, rest: (m[2] ?? m[4] ?? '').trim() };
}

function join(a: string, b: string): string {
  if (!a) return b;
  if (a.endsWith('-') && /^[a-zà-ú]/.test(b)) return a + b;
  return a + ' ' + b;
}

/**
 * Extrai questões de uma sequência de linhas. A numeração precisa ser sequencial, o que evita
 * confundir números do enunciado ("40 anos") com início de questão.
 */
export function parseQuestions(lines: Line[]): ParseResult {
  const out: ParsedQuestion[] = [];
  const warnings: string[] = [];
  let cur: ParsedQuestion | null = null;
  let state: 'stem' | 'options' = 'stem';
  let area: AreaId | null = null;
  // Se a prova usa "QUESTÃO N", ignora outros formatos de numeração (evita falsos inícios nas instruções)
  const strongOnly = lines.filter((l) => STRONG_START.test(l.text.trim())).length >= 3;

  const close = () => {
    if (!cur) return;
    cur.stem = cur.stem.trim();
    cur.options = cur.options.map((o) => ({ ...o, text: o.text.trim() }));
    if (!cur.stem) cur.warnings.push('Enunciado não identificado.');
    if (cur.options.length < 4) cur.warnings.push(`Foram encontradas ${cur.options.length} alternativas.`);
    if (cur.options.some((o) => !o.text)) cur.warnings.push('Há alternativa sem texto (pode ser imagem ou erro de extração).');
    out.push(cur);
    cur = null;
  };

  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    const sec = detectSection(text);
    if (sec) {
      area = sec;
      continue;
    }
    const lastNum: number | null = cur ? (cur as ParsedQuestion).number : out.length ? out[out.length - 1].number : null;
    let start: { num: number; rest: string } | null = null;
    const s = STRONG_START.exec(text);
    const p = s || strongOnly ? null : PUNCT_START.exec(text);
    const w = s || p || strongOnly ? null : WEAK_START.exec(text);
    if (s) {
      const num = Number(s[1]);
      const curEmpty = cur !== null && (cur as ParsedQuestion).options.length === 0;
      if (lastNum === null || (num > lastNum && num <= lastNum + 3) || (curEmpty && num <= lastNum)) start = { num, rest: s[2] };
    } else if (p) {
      const num = Number(p[1]);
      if (lastNum === null ? num <= 200 && !matchOption(text) : num === lastNum + 1) start = { num, rest: p[2] };
    } else if (w) {
      const num = Number(w[1]);
      const prevComplete = cur ? (cur as ParsedQuestion).options.length >= 4 : lastNum === null;
      if ((lastNum === null ? num <= 3 : num === lastNum + 1) && prevComplete) start = { num, rest: w[2] };
    }
    if (start) {
      // Início falso anterior (ex.: item numerado das instruções) sem alternativas: descarta
      if (cur && (cur as ParsedQuestion).options.length === 0 && start.num <= (cur as ParsedQuestion).number) cur = null;
      close();
      cur = {
        number: start.num,
        stem: start.rest,
        options: [],
        areaHint: area,
        start: { page: line.page, column: line.column, top: line.top, order: line.order },
        endOrder: line.order,
        warnings: [],
        imageIndexes: [],
      };
      state = 'stem';
      continue;
    }
    if (!cur) continue;
    const q: ParsedQuestion = cur;
    q.endOrder = line.order;
    const expected = LETTERS[q.options.length];
    if (expected) {
      const inline = splitInlineOptions(text, expected);
      if (inline) {
        q.options.push(...inline);
        state = 'options';
        continue;
      }
      const opt = matchOption(text);
      if (opt && opt.letter === expected) {
        q.options.push({ letter: opt.letter, text: opt.rest });
        state = 'options';
        continue;
      }
    }
    if (state === 'stem') q.stem = join(q.stem, text);
    else q.options[q.options.length - 1].text = join(q.options[q.options.length - 1].text, text);
  }
  close();

  // Lacunas de numeração
  for (let i = 1; i < out.length; i++) {
    const gap = out[i].number - out[i - 1].number;
    if (gap > 1) {
      const missing = Array.from({ length: gap - 1 }, (_, k) => out[i - 1].number + k + 1);
      warnings.push(`Questões não identificadas automaticamente: ${missing.join(', ')}.`);
    }
  }
  if (out.length === 0) warnings.push('Nenhuma questão identificada. Verifique se o PDF tem texto selecionável (PDFs escaneados precisam de OCR).');
  return { questions: out, warnings };
}

/** Associa imagens à questão cuja posição de início é a última antes da imagem, em ordem de leitura. */
export function assignImages(questions: ParsedQuestion[], images: PageImage[], pageWidth: (page: number) => number, twoColumns: (page: number) => boolean) {
  const key = (page: number, column: number, top: number) => page * 1e7 + column * 1e6 + top;
  images.forEach((img, idx) => {
    const col = twoColumns(img.page) && img.x >= pageWidth(img.page) / 2 - 4 ? 1 : 0;
    const k = key(img.page, col, img.top);
    let target: ParsedQuestion | null = null;
    for (const q of questions) {
      if (key(q.start.page, q.start.column, q.start.top) <= k) target = q;
      else break;
    }
    if (target) target.imageIndexes.push(idx);
  });
}

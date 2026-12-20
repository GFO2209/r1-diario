import { z } from 'zod';
import { AREA_IDS, LETTERS, type AreaId, type Difficulty, type Letter } from '../domain/types';

/**
 * Formato de arquivo estruturado (JSON) para importar provas. Documentado no README.
 * {
 *   "formato": "residencia-questoes", "versao": 1,
 *   "prova": { "instituicao": "enare", "banca": "fgv", "processo": "...", "ano": 2024,
 *              "fonte": { "tipo": "oficial_publica", "url": "https://..." }, "gabarito": "definitivo" },
 *   "questoes": [{ "numero": 1, "enunciado": "...", "alternativas": { "A": "...", "B": "..." },
 *                  "gabarito": "A", "area": "clinica", "assunto": "Cardiologia", "dificuldade": "media",
 *                  "origem": "oficial", "imagens": ["https://... ou data:image/png;base64,..."], "comentario": "..." }]
 * }
 */
const letter = z.enum(LETTERS);
const answer = z.union([letter, z.literal('ANULADA'), z.null()]);

const optionsSchema = z.union([
  z.record(z.string(), z.string()),
  z.array(z.object({ letra: z.string(), texto: z.string() })),
]);

/** Explicação completa preparada fora do app (por exemplo, pedindo a uma IA no chat). */
export const explanationSchema = z.object({
  resposta_considerada: answer,
  tema: z.string().min(1, 'tema vazio'),
  raciocinio_clinico: z.string().min(1, 'raciocínio vazio'),
  por_que_correta: z.string().nullable().optional(),
  alternativas: optionsSchema,
  pontos_chave: z.array(z.string()).optional(),
  divergencia_gabarito: z.string().nullable().optional(),
  ambiguidade: z.string().nullable().optional(),
  referencias: z.array(z.string()).optional(),
  confianca: z.enum(['alta', 'media', 'baixa']).nullable().optional(),
});
export type RawExplanation = z.infer<typeof explanationSchema>;

export const questionSchema = z.object({
  numero: z.number().int().positive().nullable().optional(),
  enunciado: z.string().min(1, 'enunciado vazio'),
  alternativas: optionsSchema,
  gabarito: answer.optional(),
  area: z.enum(AREA_IDS).nullable().optional(),
  assunto: z.string().nullable().optional(),
  subassunto: z.string().nullable().optional(),
  dificuldade: z.enum(['facil', 'media', 'dificil']).nullable().optional(),
  origem: z.enum(['oficial', 'adaptada', 'nao_confirmada']).optional(),
  imagens: z.array(z.string()).optional(),
  comentario: z.string().nullable().optional(),
  /** A questão depende de figura (imagem, ECG, exame) que precisa ser anexada na revisão. */
  tem_figura: z.boolean().optional(),
  explicacao: explanationSchema.nullable().optional(),
});

export const fileSchema = z.object({
  formato: z.literal('residencia-questoes'),
  versao: z.literal(1),
  prova: z.object({
    instituicao: z.string().min(1),
    banca: z.string().nullable().optional(),
    processo: z.string().min(1),
    ano: z.number().int().min(1950).max(2100),
    tipo: z.string().nullable().optional(),
    fonte: z
      .object({
        tipo: z.enum(['oficial_publica', 'arquivo_usuario', 'material_autorizado']),
        url: z.string().nullable().optional(),
        observacao: z.string().nullable().optional(),
      })
      .optional(),
    gabarito: z.enum(['definitivo', 'preliminar', 'ausente']).optional(),
  }),
  /** Quem escreveu as explicações (ex.: "Claude (claude.ai)"); aparece junto de cada explicação importada. */
  autor_explicacoes: z.string().nullable().optional(),
  parte: z.string().nullable().optional(),
  questoes: z.array(questionSchema).min(1),
});

export type StructuredFile = z.infer<typeof fileSchema>;

export interface NormalizedQuestion {
  number: number | null;
  stem: string;
  options: { letter: Letter; text: string }[];
  correct: Letter | null;
  annulled: boolean;
  area: AreaId | null;
  topic: string | null;
  subtopic: string | null;
  difficulty: Difficulty | null;
  origin: 'oficial' | 'adaptada' | 'nao_confirmada' | null;
  images: string[];
  commentary: string | null;
  needsFigure: boolean;
  explanation: RawExplanation | null;
}

export function normalizeOptions(o: z.infer<typeof optionsSchema>): { letter: Letter; text: string }[] {
  const entries = Array.isArray(o) ? o.map((x) => [x.letra, x.texto] as const) : Object.entries(o);
  return entries
    .map(([l, t]) => ({ letter: l.trim().toUpperCase() as Letter, text: String(t).trim() }))
    .filter((x) => (LETTERS as readonly string[]).includes(x.letter))
    .sort((a, b) => a.letter.localeCompare(b.letter));
}

export function normalizeQuestion(q: z.infer<typeof questionSchema>): NormalizedQuestion {
  const g = q.gabarito ?? null;
  return {
    number: q.numero ?? null,
    stem: q.enunciado.trim(),
    options: normalizeOptions(q.alternativas),
    correct: g === 'ANULADA' ? null : g,
    annulled: g === 'ANULADA',
    area: q.area ?? null,
    topic: q.assunto ?? null,
    subtopic: q.subassunto ?? null,
    difficulty: q.dificuldade ?? null,
    origin: q.origem ?? null,
    images: q.imagens ?? [],
    commentary: q.comentario ?? null,
    needsFigure: q.tem_figura ?? false,
    explanation: q.explicacao ?? null,
  };
}

/** Texto colado do chat costuma vir com ```json … ``` ou frases antes e depois: fica só o objeto JSON. */
export function stripToJsonObject(text: string): string {
  const t = text.replace(/^\uFEFF/, '').trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : t).trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}

export function parseStructuredJson(text: string): { ok: true; data: StructuredFile } | { ok: false; errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(stripToJsonObject(text));
  } catch (e) {
    return { ok: false, errors: [`JSON inválido: ${(e as Error).message}`] };
  }
  const r = fileSchema.safeParse(raw);
  if (!r.success) {
    return { ok: false, errors: r.error.issues.slice(0, 20).map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`) };
  }
  return { ok: true, data: r.data };
}

/** CSV simples (separador ; ou ,) com cabeçalho: numero;enunciado;A;B;C;D;E;gabarito;area;assunto;dificuldade */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export function csvToQuestions(text: string): { questions: NormalizedQuestion[]; errors: string[] } {
  const rows = parseCsv(text);
  const errors: string[] = [];
  if (rows.length < 2) return { questions: [], errors: ['CSV sem linhas de dados.'] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  if (col('enunciado') < 0) return { questions: [], errors: ['Coluna "enunciado" não encontrada no cabeçalho.'] };
  const out: NormalizedQuestion[] = [];
  rows.slice(1).forEach((r, i) => {
    const get = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '');
    const alternativas: Record<string, string> = {};
    for (const l of LETTERS) if (get(l.toLowerCase())) alternativas[l] = get(l.toLowerCase());
    const g = get('gabarito').toUpperCase();
    const area = get('area') as AreaId;
    const dif = get('dificuldade');
    const parsed = questionSchema.safeParse({
      numero: get('numero') ? Number(get('numero')) : null,
      enunciado: get('enunciado'),
      alternativas,
      gabarito: g === '' ? null : g.startsWith('ANUL') ? 'ANULADA' : g,
      area: (AREA_IDS as readonly string[]).includes(area) ? area : null,
      assunto: get('assunto') || null,
      dificuldade: ['facil', 'media', 'dificil'].includes(dif) ? dif : null,
    });
    if (!parsed.success) errors.push(`Linha ${i + 2}: ${parsed.error.issues.map((x) => x.message).join('; ')}`);
    else out.push(normalizeQuestion(parsed.data));
  });
  return { questions: out, errors };
}

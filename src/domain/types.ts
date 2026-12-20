// Tipos centrais do domínio. Os mesmos formatos são espelhados nas tabelas do Supabase
// (ver supabase/migrations/0001_init.sql).

export const AREA_IDS = ['clinica', 'cirurgia', 'go', 'pediatria', 'preventiva'] as const;
export type AreaId = (typeof AREA_IDS)[number];

export const LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;
export type Letter = (typeof LETTERS)[number];

export type Difficulty = 'facil' | 'media' | 'dificil';

export type Region = 'Nacional' | 'Sudeste' | 'Sul' | 'Nordeste' | 'Norte' | 'Centro-Oeste' | 'Não informada';

/** Instituição, processo seletivo unificado ou exame nacional. Não é a banca. */
export interface Institution {
  id: string;
  name: string;
  shortName: string;
  kind: 'instituicao' | 'processo_unificado' | 'exame_nacional';
  uf: string | null;
  region: Region;
  note?: string | null;
  custom?: boolean;
}

/** Banca organizadora (empresa/fundação que aplica a prova). Varia por ano e por processo. */
export interface Board {
  id: string;
  name: string;
  fullName?: string | null;
  custom?: boolean;
}

export type SourceType = 'oficial_publica' | 'arquivo_usuario' | 'material_autorizado' | 'demonstracao';

/** Uma prova específica: instituição + processo + ano (+ banca, quando informada). */
export interface Exam {
  id: string;
  institutionId: string;
  boardId: string | null;
  processName: string; // ex.: "Residência Médica 2025 — Acesso Direto"
  year: number;
  examType: string | null; // ex.: "Acesso direto", "R+ Clínica Médica"
  sourceType: SourceType;
  sourceUrl: string | null;
  sourceNote: string | null;
  answerKeyStatus: 'definitivo' | 'preliminar' | 'ausente';
  createdAt: number;
  updatedAt: number;
}

export interface QuestionOption {
  letter: Letter;
  text: string;
}

export type QuestionOrigin =
  | 'oficial' // questão de prova com origem confirmada
  | 'adaptada' // adaptada/reconstruída a partir de prova
  | 'nao_confirmada' // origem não confirmada: nunca tratada como oficial
  | 'demonstracao'; // questão autoral de demonstração (não é de prova)

/** Comentário manual (do material importado ou autoral). Explicações de IA ficam em Explanation. */
export interface ManualCommentary {
  author: string;
  /** Comentário livre; na explicação importada de IA externa, é o resumo do tema. */
  text: string;
  perOption?: Partial<Record<Letter, string>>;
  references?: string[];
  /** 'ia_externa': explicação completa preparada fora do app (ex.: no chat de uma IA) e importada com a prova. */
  kind?: 'manual' | 'ia_externa';
  /** Gabarito que a explicação considerou (null em questão anulada). Se não bater com o gabarito oficial, não é exibida. */
  answer?: Letter | null;
  reasoning?: string;
  whyCorrect?: string | null;
  keyPoints?: string[];
  divergence?: string | null;
  ambiguity?: string | null;
  confidence?: 'alta' | 'media' | 'baixa' | null;
}

/** A explicação importada só vale para o gabarito oficial atual da questão. */
export function importedExplanationMatches(c: ManualCommentary, q: { correct: Letter | null; annulled: boolean }): boolean {
  if (c.kind !== 'ia_externa') return true;
  return q.annulled ? (c.answer ?? null) === null : !!q.correct && c.answer === q.correct;
}

export interface Question {
  id: string;
  examId: string;
  // Desnormalizados a partir do Exam para filtrar rápido no IndexedDB
  institutionId: string;
  year: number;
  number: number | null;
  stem: string;
  options: QuestionOption[];
  correct: Letter | null; // null = sem gabarito ou anulada
  annulled: boolean;
  area: AreaId | null;
  topic: string | null;
  subtopic: string | null;
  difficulty: Difficulty | null;
  origin: QuestionOrigin;
  reference: string;
  imageIds: string[];
  commentary: ManualCommentary | null;
  contentHash: string;
  status: 'rascunho' | 'publicada';
  createdAt: number;
  updatedAt: number;
}

export interface QuestionImage {
  id: string;
  questionId: string | null;
  mime: string;
  blob?: Blob; // armazenamento local
  url?: string | null; // armazenamento remoto (Supabase Storage)
  caption?: string | null;
  width?: number;
  height?: number;
}

export type SimuladoKind = 'diario' | 'personalizado' | 'erros' | 'revisao';

export interface GenerationFilters {
  institutionIds: string[]; // vazio = todas as selecionadas no perfil
  areas: AreaId[];
  yearFrom: number | null;
  yearTo: number | null;
  topics: string[]; // vazio = todos
  difficulties: Difficulty[]; // vazio = todas
  status: 'todas' | 'ineditas' | 'resolvidas' | 'erradas';
  includeDemo: boolean;
}

export interface SimuladoResult {
  total: number;
  answered: number;
  correct: number;
  wrong: number;
  unanswered: number;
  elapsedMs: number;
}

export interface Simulado {
  id: string;
  kind: SimuladoKind;
  title: string;
  dateKey: string; // AAAA-MM-DD (fuso local) em que foi criado
  createdAt: number;
  updatedAt: number;
  questionIds: string[];
  answers: Record<string, Letter | null>;
  timeSpentMs: Record<string, number>;
  currentIndex: number;
  status: 'em_andamento' | 'finalizado';
  startedAt: number | null;
  finishedAt: number | null;
  elapsedMs: number;
  timerEnabled: boolean;
  warnings: string[];
  filters: GenerationFilters;
  result: SimuladoResult | null;
}

/** Uma resposta registrada ao finalizar um simulado. */
export interface Attempt {
  id: string; // `${simuladoId}:${questionId}`
  simuladoId: string;
  questionId: string;
  chosen: Letter | null;
  correct: boolean | null; // null = não respondida
  timeMs: number;
  answeredAt: number;
  dateKey: string;
  area: AreaId | null;
  topic: string | null;
  institutionId: string;
  updatedAt: number;
}

/** Estado de repetição espaçada / caderno de erros de uma questão. */
export interface ReviewState {
  questionId: string;
  wrongCount: number;
  correctCount: number; // acertos depois do primeiro erro
  streak: number; // acertos consecutivos desde o último erro
  intervalDays: number;
  ease: number;
  dueDate: string; // AAAA-MM-DD
  lastResult: 'certo' | 'errado';
  lastSeenAt: number;
  firstWrongAt: number;
  status: 'pendente' | 'dominada';
  updatedAt: number;
}

export interface QuestionMark {
  questionId: string;
  favorite: boolean;
  toReview: boolean;
  flag: { reason: FlagReason; note: string; at: number } | null;
  updatedAt: number;
}

export type FlagReason =
  | 'gabarito_errado'
  | 'enunciado_incompleto'
  | 'imagem_faltando'
  | 'desatualizada'
  | 'duplicada'
  | 'outro';

export type DifficultyPreference = 'equilibrada' | 'mais_faceis' | 'mais_dificeis';

export interface Settings {
  id: 'me';
  onboarded: boolean;
  institutionIds: string[];
  dailyCount: number;
  areas: AreaId[];
  distributionMode: 'auto' | 'custom';
  distribution: Record<AreaId, number>; // percentuais (soma 100 quando custom)
  yearFrom: number | null;
  yearTo: number | null;
  difficultyPreference: DifficultyPreference;
  srsEnabled: boolean;
  srsMaxShare: number; // fração máxima do simulado diário ocupada por revisões (0–1)
  avoidRecentDays: number;
  timerEnabled: boolean;
  includeDemo: boolean;
  autoExplainWrong: boolean;
  reminderEnabled: boolean;
  reminderTime: string; // HH:MM
  theme: 'system' | 'light' | 'dark';
  updatedAt: number;
}

/** Explicação gerada por IA (cache local; a fonte de verdade é a tabela question_explanations). */
export interface ExplanationReference {
  titulo: string;
  organizacao_ou_autor: string | null;
  ano: string | null;
  url: string | null;
  tipo: 'diretriz' | 'livro' | 'artigo' | 'documento_oficial' | 'outro';
  verificada: boolean; // true só quando a URL veio de um resultado real de busca
}

export interface ExplanationPayload {
  resumo_tema: string;
  raciocinio_clinico: string;
  por_que_correta: string;
  alternativas: { letra: Letter; correta: boolean; analise: string; erro_conceitual: string | null }[];
  divergencia_gabarito: { ha_divergencia: boolean; explicacao: string | null };
  ambiguidade_ou_erro: { detectado: boolean; explicacao: string | null };
  pontos_chave: string[];
  referencias: ExplanationReference[];
  confianca: 'alta' | 'media' | 'baixa';
  observacoes: string | null;
}

export interface Explanation {
  questionId: string;
  contentHash: string;
  payload: ExplanationPayload;
  model: string;
  promptVersion: string;
  createdAt: number;
}

export interface OutboxItem {
  seq?: number;
  table: string;
  key: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  createdAt: number;
}

export interface SyncMeta {
  key: string;
  value: unknown;
}

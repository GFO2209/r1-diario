/**
 * Núcleo da geração de explicações por IA. Sem dependências de Deno: é importado pela Edge Function
 * (supabase/functions/explain-question) e pelos testes (Vitest), que injetam dependências falsas.
 *
 * Garantias:
 * - A IA recebe enunciado completo, alternativas, imagens (quando houver) e o gabarito OFICIAL.
 * - O gabarito oficial nunca é substituído: o campo "correta" de cada alternativa é calculado aqui,
 *   a partir do gabarito; a IA só pode apontar divergência/ambiguidade em campos próprios.
 * - Referências: URLs só são mantidas quando vieram de um resultado real de busca (verificada = true).
 *   Sem busca, nenhuma URL é exibida e as referências ficam marcadas como não verificadas.
 * - Cache por questão + hash do conteúdo + versão do prompt (uma chamada serve a todos os usuários).
 * - Limite diário por usuário e limite global diário (controle de custo).
 */
import { z } from 'zod';

export const PROMPT_VERSION = 'v1-2026-12';

const LETTER = z.enum(['A', 'B', 'C', 'D', 'E']);

/** Esquema pedido ao modelo (o que ele pode decidir). */
export const ModelExplanationSchema = z.object({
  resumo_tema: z.string(),
  raciocinio_clinico: z.string(),
  por_que_correta: z.string(),
  alternativas: z.array(
    z.object({
      letra: LETTER,
      analise: z.string(),
      erro_conceitual: z.string().nullable(),
    }),
  ),
  divergencia_gabarito: z.object({ ha_divergencia: z.boolean(), explicacao: z.string().nullable() }),
  ambiguidade_ou_erro: z.object({ detectado: z.boolean(), explicacao: z.string().nullable() }),
  pontos_chave: z.array(z.string()),
  referencias: z.array(
    z.object({
      titulo: z.string(),
      organizacao_ou_autor: z.string().nullable(),
      ano: z.string().nullable(),
      url: z.string().nullable(),
      tipo: z.enum(['diretriz', 'livro', 'artigo', 'documento_oficial', 'outro']),
    }),
  ),
  confianca: z.enum(['alta', 'media', 'baixa']),
  observacoes: z.string().nullable(),
});
export type ModelExplanation = z.infer<typeof ModelExplanationSchema>;

export type Letter = z.infer<typeof LETTER>;

export interface QuestionForAI {
  id: string;
  stem: string;
  options: { letter: Letter; text: string }[];
  correct: Letter | null;
  annulled: boolean;
  area: string | null;
  topic: string | null;
  year: number;
  institution: string;
  board: string | null;
  reference: string;
  contentHash: string;
  imageUrls: string[];
}

export interface ExplanationPayload {
  resumo_tema: string;
  raciocinio_clinico: string;
  por_que_correta: string;
  alternativas: { letra: Letter; correta: boolean; analise: string; erro_conceitual: string | null }[];
  divergencia_gabarito: { ha_divergencia: boolean; explicacao: string | null };
  ambiguidade_ou_erro: { detectado: boolean; explicacao: string | null };
  pontos_chave: string[];
  referencias: {
    titulo: string;
    organizacao_ou_autor: string | null;
    ano: string | null;
    url: string | null;
    tipo: 'diretriz' | 'livro' | 'artigo' | 'documento_oficial' | 'outro';
    verificada: boolean;
  }[];
  confianca: 'alta' | 'media' | 'baixa';
  observacoes: string | null;
}

export function buildSystemPrompt(webSearch: boolean): string {
  return [
    'Você é um(a) professor(a) de medicina que prepara candidatos para provas de residência médica no Brasil.',
    'Sua tarefa é explicar uma questão de prova com gabarito oficial já definido, de forma didática, precisa e concisa, em português do Brasil.',
    '',
    'Regras obrigatórias:',
    '1. O gabarito oficial informado é a resposta da questão. Explique por que ele está correto. Nunca apresente outra alternativa como resposta.',
    '2. Se, à luz das recomendações atuais, o gabarito oficial parecer desatualizado ou discutível (por exemplo, diretriz publicada depois da prova), explique isso no campo divergencia_gabarito, sem alterar o gabarito.',
    '3. Se o enunciado for ambíguo, tiver erro, dado faltante ou mais de uma alternativa defensável, sinalize no campo ambiguidade_ou_erro.',
    '4. Analise TODAS as alternativas, uma a uma, na ordem. Para cada incorreta, explique o erro e, em erro_conceitual, o raciocínio equivocado que costuma levar a escolhê-la. Para a correta, erro_conceitual = null.',
    '5. Não invente fatos, valores, estudos ou justificativas. Se não houver base segura para justificar uma alternativa, diga isso explicitamente na análise e reduza a confiança.',
    '6. Priorize diretrizes brasileiras (Ministério da Saúde, sociedades médicas brasileiras) e internacionais reconhecidas, nas versões mais recentes que você conhece. A prova é do ano informado; considere mudanças posteriores.',
    webSearch
      ? '7. Use a ferramenta de busca para confirmar recomendações atuais e localizar as fontes. Em referencias, inclua apenas documentos efetivamente encontrados na busca, com a URL exata do resultado.'
      : '7. Em referencias, cite apenas documentos que você tem alta confiança de que existem (título e organização/autor). Não invente DOI, páginas nem URLs: use url = null. Se não tiver certeza, deixe a lista vazia.',
    '8. Seja aprofundado o suficiente para ensinar, mas sem se estender: raciocinio_clinico em até 2 parágrafos curtos; cada análise de alternativa em 1 a 4 frases; 3 a 6 pontos_chave.',
    '9. confianca = "baixa" se o tema for controverso, se houver divergência relevante entre diretrizes ou se você não tiver segurança.',
  ].join('\n');
}

export function buildUserPrompt(q: QuestionForAI): string {
  const lines = [
    `Instituição/processo: ${q.institution}${q.board ? ` (banca: ${q.board})` : ''}`,
    `Ano da prova: ${q.year}`,
    `Grande área: ${q.area ?? 'não informada'} | Assunto: ${q.topic ?? 'não informado'}`,
    `Referência: ${q.reference}`,
    '',
    'ENUNCIADO:',
    q.stem,
    '',
    'ALTERNATIVAS:',
    ...q.options.map((o) => `${o.letter}) ${o.text}`),
    '',
    q.annulled
      ? 'GABARITO OFICIAL: questão ANULADA pela banca. Explique o tema e discuta os possíveis motivos da anulação.'
      : `GABARITO OFICIAL: ${q.correct}`,
  ];
  if (q.imageUrls.length) lines.push('', `A questão contém ${q.imageUrls.length} imagem(ns), anexada(s) acima.`);
  return lines.join('\n');
}

export function normalizeUrl(u: string): string {
  try {
    const x = new URL(u.trim());
    x.hash = '';
    return (x.host + x.pathname).replace(/\/+$/, '').toLowerCase();
  } catch {
    return u.trim().toLowerCase();
  }
}

/** Junta a saída do modelo com o gabarito oficial e valida as referências. */
export function finalizeExplanation(model: ModelExplanation, q: QuestionForAI, searchUrls: string[]): ExplanationPayload {
  const found = new Set(searchUrls.map(normalizeUrl));
  const notes: string[] = [];
  const byLetter = new Map(model.alternativas.map((a) => [a.letra, a]));
  const alternativas = q.options.map((o) => {
    const a = byLetter.get(o.letter);
    if (!a) notes.push(`A IA não analisou a alternativa ${o.letter}.`);
    const correta = !q.annulled && o.letter === q.correct;
    return {
      letra: o.letter,
      correta,
      analise: a?.analise ?? 'Análise não gerada para esta alternativa.',
      erro_conceitual: correta ? null : a?.erro_conceitual ?? null,
    };
  });
  let droppedUrls = 0;
  const referencias = model.referencias.map((r) => {
    const verified = !!r.url && found.has(normalizeUrl(r.url));
    if (r.url && !verified) droppedUrls++;
    return { ...r, url: verified ? r.url : null, verificada: verified };
  });
  if (droppedUrls) notes.push(`${droppedUrls} link(s) citado(s) pela IA não vieram de resultados de busca e foram removidos.`);
  const observacoes = [model.observacoes, ...notes].filter(Boolean).join(' ') || null;
  return {
    resumo_tema: model.resumo_tema,
    raciocinio_clinico: model.raciocinio_clinico,
    por_que_correta: model.por_que_correta,
    alternativas,
    divergencia_gabarito: model.divergencia_gabarito,
    ambiguidade_ou_erro: model.ambiguidade_ou_erro,
    pontos_chave: model.pontos_chave,
    referencias,
    confianca: model.confianca,
    observacoes,
  };
}

/** Extrai o primeiro objeto JSON de um texto (usado no modo com busca, sem saída estruturada). */
export function extractJsonObject(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf('{');
  const end = src.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Resposta sem JSON');
  return JSON.parse(src.slice(start, end + 1));
}

// ----------------------------------------------------------------------------------------------
// Orquestração (com dependências injetadas)

export interface GenerateResult {
  model: ModelExplanation;
  modelId: string;
  searchUrls: string[];
  inputTokens: number;
  outputTokens: number;
}

export interface ExplainDeps {
  getUserId(authorization: string | null): Promise<string | null>;
  loadQuestion(id: string): Promise<QuestionForAI | null>;
  getCached(questionId: string, contentHash: string, promptVersion: string): Promise<{ payload: ExplanationPayload; model: string; created_at: string } | null>;
  countUsageToday(userId: string): Promise<number>;
  countGlobalUsageToday(): Promise<number>;
  recordUsage(row: { user_id: string; question_id: string; model: string; input_tokens: number; output_tokens: number; cached: boolean }): Promise<void>;
  saveExplanation(row: { question_id: string; content_hash: string; prompt_version: string; model: string; payload: ExplanationPayload }): Promise<void>;
  generate(q: QuestionForAI): Promise<GenerateResult>;
  config: { dailyLimitPerUser: number; globalDailyLimit: number; configured: boolean; keyShapeOk?: boolean };
}

export type ExplainResponse =
  | { status: 200; body: { explanation: ExplanationPayload; model: string; cached: boolean; promptVersion: string; createdAt: string } }
  | { status: 400 | 401 | 404 | 422 | 429 | 502 | 503; body: { error: string; code: string } };

/** Limpa a chave colada nos secrets: espaços, quebras de linha, aspas e prefixos copiados por engano. */
export function cleanApiKey(raw: string | undefined | null): string {
  let k = (raw ?? '').trim();
  k = k.replace(/^ANTHROPIC_API_KEY\s*=\s*/i, '').trim();
  k = k.replace(/^(["'`])(.*)\1$/s, '$2').trim();
  k = k.replace(/^Bearer\s+/i, '').trim();
  return k;
}

/** Traduz falhas da API da Anthropic em códigos que o app explica ao usuário (sem expor a chave). */
/** Só o formato (nunca o valor): ajuda a distinguir chave de API de outro token colado por engano. */
export const looksLikeApiKey = (k: string) => /^sk-ant-api\d{2}-[A-Za-z0-9_-]{20,}$/.test(k);

export function classifyAiError(e: unknown, keyShapeOk = true): { code: 'ai_auth' | 'ai_billing' | 'ai_error'; error: string } {
  const msg = e instanceof Error ? e.message : String(e);
  const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : null;
  if (status === 401 || status === 403 || /authentication_error|permission_error|invalid (bearer token|x-api-key)/i.test(msg)) {
    const hint = keyShapeOk ? '' : ' O valor salvo não tem o formato de uma chave de API do Console da Anthropic (sk-ant-api…).';
    return { code: 'ai_auth', error: `A chave da IA configurada no servidor foi recusada pela Anthropic (inválida, revogada ou sem permissão).${hint}` };
  }
  if (/credit balance|billing|insufficient.*(credit|funds)/i.test(msg)) {
    return { code: 'ai_billing', error: 'A conta da Anthropic usada pelo servidor está sem créditos.' };
  }
  return { code: 'ai_error', error: `Falha ao gerar a explicação: ${msg}` };
}

export async function handleExplain(deps: ExplainDeps, authorization: string | null, body: unknown): Promise<ExplainResponse> {
  const userId = await deps.getUserId(authorization);
  if (!userId) return { status: 401, body: { code: 'unauthorized', error: 'Faça login para gerar explicações.' } };
  if (!deps.config.configured) return { status: 503, body: { code: 'not_configured', error: 'Integração de IA não configurada no servidor (ANTHROPIC_API_KEY ausente).' } };
  const parsed = z.object({ questionId: z.string().min(1).max(100), force: z.boolean().optional() }).safeParse(body);
  if (!parsed.success) return { status: 400, body: { code: 'bad_request', error: 'Envie { "questionId": "..." }.' } };
  const q = await deps.loadQuestion(parsed.data.questionId);
  if (!q) return { status: 404, body: { code: 'not_found', error: 'Questão não encontrada no servidor (sincronize o banco de questões).' } };
  if (!q.annulled && !q.correct) return { status: 422, body: { code: 'no_answer_key', error: 'A questão não tem gabarito oficial cadastrado; a IA não gera explicação sem ele.' } };

  const cached = await deps.getCached(q.id, q.contentHash, PROMPT_VERSION);
  if (cached) {
    await deps.recordUsage({ user_id: userId, question_id: q.id, model: cached.model, input_tokens: 0, output_tokens: 0, cached: true });
    return { status: 200, body: { explanation: cached.payload, model: cached.model, cached: true, promptVersion: PROMPT_VERSION, createdAt: cached.created_at } };
  }
  if ((await deps.countUsageToday(userId)) >= deps.config.dailyLimitPerUser) {
    return { status: 429, body: { code: 'user_limit', error: `Limite diário de ${deps.config.dailyLimitPerUser} novas explicações atingido. Explicações já geradas continuam disponíveis.` } };
  }
  if ((await deps.countGlobalUsageToday()) >= deps.config.globalDailyLimit) {
    return { status: 429, body: { code: 'global_limit', error: 'Limite diário global de explicações atingido. Tente novamente amanhã.' } };
  }
  let gen: GenerateResult;
  try {
    gen = await deps.generate(q);
  } catch (e) {
    return { status: 502, body: classifyAiError(e, deps.config.keyShapeOk ?? true) };
  }
  const payload = finalizeExplanation(gen.model, q, gen.searchUrls);
  await deps.saveExplanation({ question_id: q.id, content_hash: q.contentHash, prompt_version: PROMPT_VERSION, model: gen.modelId, payload });
  await deps.recordUsage({ user_id: userId, question_id: q.id, model: gen.modelId, input_tokens: gen.inputTokens, output_tokens: gen.outputTokens, cached: false });
  return { status: 200, body: { explanation: payload, model: gen.modelId, cached: false, promptVersion: PROMPT_VERSION, createdAt: new Date().toISOString() } };
}

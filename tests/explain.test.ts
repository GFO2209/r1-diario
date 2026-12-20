import { describe, expect, it } from 'vitest';
import {
  buildUserPrompt,
  classifyAiError,
  cleanApiKey,
  looksLikeApiKey,
  extractJsonObject,
  finalizeExplanation,
  handleExplain,
  ModelExplanationSchema,
  type ExplainDeps,
  type ModelExplanation,
  type QuestionForAI,
} from '../supabase/functions/_shared/explain-core';

const q: QuestionForAI = {
  id: 'q1', stem: 'Enunciado completo', options: ['A', 'B', 'C', 'D', 'E'].map((l) => ({ letter: l as 'A', text: `opção ${l}` })),
  correct: 'D', annulled: false, area: 'clinica', topic: 'Cardiologia', year: 2023, institution: 'ENARE', board: 'FGV', reference: 'ref', contentHash: 'h1', imageUrls: [],
};

const model: ModelExplanation = {
  resumo_tema: 't', raciocinio_clinico: 'r', por_que_correta: 'p',
  // O modelo "erra" e marca B como certa: o servidor deve ignorar e usar o gabarito oficial
  alternativas: ['A', 'B', 'C', 'E'].map((l) => ({ letra: l as 'A', analise: `análise ${l}`, erro_conceitual: l === 'B' ? null : `erro ${l}` })),
  divergencia_gabarito: { ha_divergencia: false, explicacao: null },
  ambiguidade_ou_erro: { detectado: false, explicacao: null },
  pontos_chave: ['x'],
  referencias: [
    { titulo: 'Diretriz X', organizacao_ou_autor: 'SBC', ano: '2023', url: 'https://example.org/diretriz-x?utm=1#top', tipo: 'diretriz' },
    { titulo: 'Inventada', organizacao_ou_autor: null, ano: null, url: 'https://fake.example/abc', tipo: 'artigo' },
  ],
  confianca: 'alta', observacoes: null,
};

describe('explicação por IA — pós-processamento', () => {
  it('o prompt contém enunciado, alternativas e gabarito oficial', () => {
    const p = buildUserPrompt(q);
    expect(p).toContain('Enunciado completo');
    expect(p).toContain('E) opção E');
    expect(p).toContain('GABARITO OFICIAL: D');
  });
  it('mantém o gabarito oficial, completa alternativas faltantes e remove links não verificados', () => {
    const out = finalizeExplanation(model, q, ['https://example.org/diretriz-x?utm=1']);
    expect(out.alternativas.map((a) => a.letra)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(out.alternativas.filter((a) => a.correta).map((a) => a.letra)).toEqual(['D']);
    expect(out.alternativas[3].analise).toContain('não gerada');
    expect(out.referencias[0]).toMatchObject({ verificada: true, url: 'https://example.org/diretriz-x?utm=1#top' });
    expect(out.referencias[1]).toMatchObject({ verificada: false, url: null });
    expect(out.observacoes).toContain('alternativa D');
    expect(out.observacoes).toContain('removidos');
  });
  it('sem busca, nenhuma URL é exibida', () => {
    const out = finalizeExplanation(model, q, []);
    expect(out.referencias.every((r) => r.url === null && !r.verificada)).toBe(true);
  });
  it('extrai JSON de resposta com texto/cercas', () => {
    expect(extractJsonObject('Segue:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(ModelExplanationSchema.safeParse(model).success).toBe(true);
  });
});

function deps(over: Partial<ExplainDeps> = {}): ExplainDeps & { state: { calls: number; usage: unknown[]; saved: unknown[] } } {
  const state = { calls: 0, usage: [] as unknown[], saved: [] as unknown[] };
  const d: ExplainDeps = {
    getUserId: async (a) => (a === 'Bearer ok' ? 'u1' : null),
    loadQuestion: async (id) => (id === 'q1' ? q : null),
    getCached: async () => null,
    countUsageToday: async () => 0,
    countGlobalUsageToday: async () => 0,
    recordUsage: async (r) => void state.usage.push(r),
    saveExplanation: async (r) => void state.saved.push(r),
    generate: async () => {
      state.calls++;
      return { model, modelId: 'claude-opus-5-5', searchUrls: [], inputTokens: 100, outputTokens: 200 };
    },
    config: { configured: true, dailyLimitPerUser: 2, globalDailyLimit: 10 },
    ...over,
  };
  return Object.assign(d, { state });
}

describe('explicação por IA — fluxo do servidor', () => {
  it('não finge funcionar sem chave configurada', async () => {
    const r = await handleExplain(deps({ config: { configured: false, dailyLimitPerUser: 1, globalDailyLimit: 1 } }), 'Bearer ok', { questionId: 'q1' });
    expect(r.status).toBe(503);
  });
  it('exige login e questão existente com gabarito', async () => {
    expect((await handleExplain(deps(), null, { questionId: 'q1' })).status).toBe(401);
    expect((await handleExplain(deps(), 'Bearer ok', { questionId: 'nope' })).status).toBe(404);
    const noKey = deps({ loadQuestion: async () => ({ ...q, correct: null }) });
    expect((await handleExplain(noKey, 'Bearer ok', { questionId: 'q1' })).status).toBe(422);
  });
  it('gera, salva no cache e registra uso; respeita o limite diário', async () => {
    const d = deps();
    const r = await handleExplain(d, 'Bearer ok', { questionId: 'q1' });
    expect(r.status).toBe(200);
    expect(d.state.calls).toBe(1);
    expect(d.state.saved).toHaveLength(1);
    expect(d.state.usage).toHaveLength(1);
    const limited = await handleExplain(deps({ countUsageToday: async () => 2 }), 'Bearer ok', { questionId: 'q1' });
    expect(limited.status).toBe(429);
  });
  it('usa o cache sem chamar a IA (nem contar no limite)', async () => {
    const d = deps({ getCached: async () => ({ payload: finalizeExplanation(model, q, []), model: 'm', created_at: 'x' }), countUsageToday: async () => 99 });
    const r = await handleExplain(d, 'Bearer ok', { questionId: 'q1' });
    expect(r.status).toBe(200);
    expect(r.status === 200 && r.body.cached).toBe(true);
    expect(d.state.calls).toBe(0);
  });
});

describe('explicação por IA — chave e erros da API', () => {
  it('limpa a chave colada com espaços, aspas ou prefixos', () => {
    expect(cleanApiKey('  sk-ant-api03-abc\n')).toBe('sk-ant-api03-abc');
    expect(cleanApiKey('"sk-ant-api03-abc"')).toBe('sk-ant-api03-abc');
    expect(cleanApiKey('ANTHROPIC_API_KEY=sk-ant-api03-abc')).toBe('sk-ant-api03-abc');
    expect(cleanApiKey('Bearer sk-ant-api03-abc')).toBe('sk-ant-api03-abc');
    expect(cleanApiKey(undefined)).toBe('');
  });
  it('chave recusada e falta de crédito viram mensagens claras, sem repetir a chave', async () => {
    const authErr = Object.assign(new Error('401 Invalid bearer token (type: authentication_error)'), { status: 401 });
    expect(classifyAiError(authErr).code).toBe('ai_auth');
    expect(classifyAiError(new Error('400 Your credit balance is too low to access the Anthropic API')).code).toBe('ai_billing');
    expect(classifyAiError(new Error('overloaded')).code).toBe('ai_error');
    expect(classifyAiError(authErr, false).error).toMatch(/formato/);
    expect(looksLikeApiKey('sk-ant-api03-' + 'a'.repeat(40))).toBe(true);
    expect(looksLikeApiKey('sk-ant-oat01-' + 'a'.repeat(40))).toBe(false);
    const r = await handleExplain(deps({ generate: async () => { throw authErr; } }), 'Bearer ok', { questionId: 'q1' });
    expect(r.status).toBe(502);
    expect(r.status === 502 && r.body.code).toBe('ai_auth');
  });
});

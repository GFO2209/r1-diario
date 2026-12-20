/**
 * Explicações por IA (cliente).
 * A IA roda apenas no servidor (Edge Function `explain-question`), que recebe somente o ID da questão,
 * carrega do banco o enunciado, as alternativas e o GABARITO OFICIAL, e devolve uma explicação
 * estruturada. A chave da API nunca chega ao navegador. Resultados ficam em cache no servidor e aqui.
 */
import { db } from '../data/db';
import type { Explanation, Question } from '../domain/types';
import { backendConfigured, requestExplanation } from '../sync/supabase';

export type ExplainAvailability =
  | { ok: true }
  | { ok: false; reason: 'no_backend' | 'not_on_server' | 'no_answer_key'; message: string };

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function explainAvailability(q: Question): ExplainAvailability {
  if (!q.correct && !q.annulled) return { ok: false, reason: 'no_answer_key', message: 'Esta questão não tem gabarito oficial cadastrado. A IA não presume respostas.' };
  if (!backendConfigured)
    return {
      ok: false,
      reason: 'no_backend',
      message: 'Explicações por IA ainda não estão ativas: é preciso configurar o servidor (Supabase) e a chave da IA no servidor. Veja o README.',
    };
  if (q.origin === 'demonstracao' || !isUuid(q.id) || q.status !== 'publicada')
    return {
      ok: false,
      reason: 'not_on_server',
      message: 'A IA só explica questões publicadas no banco do servidor (esta questão existe apenas neste aparelho ou é de demonstração).',
    };
  return { ok: true };
}

export async function getCachedExplanation(q: Question): Promise<Explanation | undefined> {
  const e = await db.explanations.get(q.id);
  return e && e.contentHash === q.contentHash ? e : undefined;
}

const ERROR_TEXT: Record<string, string> = {
  unauthorized: 'Entre na sua conta para gerar explicações com IA.',
  user_limit: 'Você atingiu o limite diário de explicações por IA. Tente amanhã.',
  global_limit: 'O limite diário de explicações do servidor foi atingido. Tente mais tarde.',
  not_configured: 'O servidor ainda não tem a chave da IA configurada.',
  no_answer_key: 'Questão sem gabarito oficial: a IA não presume respostas.',
  not_found: 'Questão não encontrada no servidor (ainda não sincronizada ou não publicada).',
  ai_error: 'A IA não conseguiu gerar uma explicação confiável agora. Tente novamente.',
  ai_auth: 'A chave da IA no servidor foi recusada. Quem administra o app precisa atualizar ANTHROPIC_API_KEY no Supabase.',
  ai_billing: 'A conta da IA está sem créditos. Quem administra o app precisa recarregar o saldo na Anthropic.',
  network: 'Sem conexão com o servidor.',
};

export async function fetchExplanation(q: Question): Promise<{ explanation?: Explanation; error?: string }> {
  const avail = explainAvailability(q);
  if (!avail.ok) return { error: avail.message };
  const cached = await getCachedExplanation(q);
  if (cached) return { explanation: cached };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { error: 'Você está offline. A explicação será gerada quando houver conexão.' };
  const res = await requestExplanation(q.id);
  if (!res.ok || !res.data) return { error: (res.code && ERROR_TEXT[res.code]) || res.error || 'Erro ao gerar explicação.' };
  const explanation: Explanation = {
    questionId: q.id,
    contentHash: q.contentHash,
    payload: res.data.explanation,
    model: res.data.model,
    promptVersion: res.data.promptVersion,
    createdAt: Date.parse(res.data.createdAt) || Date.now(),
  };
  await db.explanations.put(explanation);
  return { explanation };
}

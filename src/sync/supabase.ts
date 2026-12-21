import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Remote } from './engine';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** O backend é opcional: sem estas variáveis o app funciona em modo local (dados só no dispositivo). */
export const backendConfigured = !!(url && anon);

let client: SupabaseClient | null = null;
export function getSupabase(): SupabaseClient | null {
  if (!backendConfigured) return null;
  if (!client) client = createClient(url!, anon!, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

/** Endereço do app (com o subcaminho do GitHub Pages), usado nos links de e-mail do login. */
export const appUrl = () => location.origin + import.meta.env.BASE_URL;

/**
 * Ao abrir o app por um link de login/confirmação, lê a sessão da URL antes de o React montar:
 * assim um redirecionamento interno (ex.: para /bem-vindo) não descarta o token.
 */
export async function captureAuthFromUrl(): Promise<void> {
  const sb = getSupabase();
  if (!sb || !/access_token=|[?&]code=|error_description=/.test(location.href)) return;
  try {
    await sb.auth.initialize();
  } catch {
    /* link inválido ou expirado: o usuário entra de novo pela tela de conta */
  }
}

const PAGE = 1000;

export function supabaseRemote(sb: SupabaseClient, userId: string, isAdmin: boolean): Remote {
  const check = (error: { message: string } | null, what: string) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };
  return {
    userId,
    isAdmin,
    async upsert(table, rows, onConflict) {
      const { error } = await sb.from(table).upsert(rows, { onConflict });
      check(error, `enviar ${table}`);
    },
    async insert(table, rows) {
      const { error } = await sb.from(table).insert(rows);
      check(error, `enviar ${table}`);
    },
    async remove(table, match) {
      const { error } = await sb.from(table).delete().match(match);
      check(error, `apagar ${table}`);
    },
    async removeIn(table, column, values) {
      const { error } = await sb.from(table).delete().in(column, values);
      check(error, `apagar ${table}`);
    },
    async listIds(table) {
      // Pagina até vir uma página vazia: se o servidor limitar as linhas por resposta abaixo de PAGE,
      // parar na primeira página curta faria questões existentes parecerem apagadas.
      const out: string[] = [];
      for (;;) {
        const { data, error } = await sb.from(table).select('id').order('id').range(out.length, out.length + PAGE - 1);
        check(error, `listar ${table}`);
        const rows = (data ?? []) as { id: string }[];
        if (!rows.length) break;
        out.push(...rows.map((r) => r.id));
      }
      return out;
    },
    async imagePaths(questionIds) {
      const { data, error } = await sb.from('question_images').select('storage_path').in('question_id', questionIds);
      check(error, 'listar imagens');
      return ((data ?? []) as { storage_path: string | null }[]).map((r) => r.storage_path).filter((p): p is string => !!p);
    },
    async removeImages(paths) {
      const { error } = await sb.storage.from('question-images').remove(paths);
      check(error, 'apagar imagens');
    },
    async pull(table, since) {
      const out: Record<string, unknown>[] = [];
      let from = since ?? '1970-01-01T00:00:00Z';
      for (;;) {
        const { data, error } = await sb.from(table).select('*').gt('updated_at', from).order('updated_at', { ascending: true }).limit(PAGE);
        check(error, `baixar ${table}`);
        const rows = (data ?? []) as Record<string, unknown>[];
        out.push(...rows);
        if (rows.length < PAGE) break;
        from = rows[rows.length - 1].updated_at as string;
      }
      return out;
    },
    async uploadImage(path, blob, mime) {
      const { error } = await sb.storage.from('question-images').upload(path, blob, { contentType: mime, upsert: true });
      check(error, 'enviar imagem');
    },
    async downloadImage(path) {
      const { data } = await sb.storage.from('question-images').download(path);
      return data ?? null;
    },
  };
}

export interface ExplainApiResult {
  ok: boolean;
  status: number;
  data?: { explanation: import('../domain/types').ExplanationPayload; model: string; cached: boolean; promptVersion: string; createdAt: string };
  error?: string;
  code?: string;
}

/** Chama a Edge Function de explicação. A chave da IA fica só no servidor. */
export async function requestExplanation(questionId: string): Promise<ExplainApiResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, status: 0, code: 'no_backend', error: 'Backend não configurado.' };
  const { data: sess } = await sb.auth.getSession();
  if (!sess.session) return { ok: false, status: 401, code: 'unauthorized', error: 'Faça login para gerar explicações com IA.' };
  const res = await fetch(`${url}/functions/v1/explain-question`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sess.session.access_token}`, apikey: anon! },
    body: JSON.stringify({ questionId }),
  }).catch((e: Error) => ({ ok: false, status: 0, json: async () => ({ error: e.message, code: 'network' }) }) as unknown as Response);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, status: res.status, error: body.error ?? 'Erro ao gerar explicação.', code: body.code };
  return { ok: true, status: 200, data: body };
}

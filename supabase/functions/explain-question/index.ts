// Supabase Edge Function (Deno): POST { questionId } → explicação didática gerada por IA.
// Secrets necessários: ANTHROPIC_API_KEY. Opcionais: AI_MODEL, AI_EFFORT, AI_WEB_SEARCH,
// AI_DAILY_LIMIT_PER_USER, AI_GLOBAL_DAILY_LIMIT, ALLOWED_ORIGIN.
import { createClient } from '@supabase/supabase-js';
import { makeGenerator } from '../_shared/claude.ts';
import { cleanApiKey, handleExplain, looksLikeApiKey, type ExplainDeps, type Letter, type QuestionForAI } from '../_shared/explain-core.ts';

const env = (k: string, d = '') => Deno.env.get(k) ?? d;

const cors = {
  'Access-Control-Allow-Origin': env('ALLOWED_ORIGIN', '*'),
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Início do dia em Brasília (UTC−3, sem horário de verão desde 2019), em ISO. */
function startOfDayBrasilia(now = new Date()): string {
  const br = new Date(now.getTime() - 3 * 3600_000);
  return new Date(Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), br.getUTCDate(), 3, 0, 0)).toISOString();
}

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

const apiKey = cleanApiKey(env('ANTHROPIC_API_KEY'));
const generate = apiKey
  ? makeGenerator({
      apiKey,
      model: env('AI_MODEL', 'claude-opus-5-5'),
      effort: env('AI_EFFORT', 'high') as 'high',
      webSearch: env('AI_WEB_SEARCH') === 'true',
      maxSearches: Number(env('AI_MAX_SEARCHES', '4')),
    })
  : async () => {
      throw new Error('não configurado');
    };

const deps: ExplainDeps = {
  async getUserId(authorization) {
    if (!authorization) return null;
    const { data } = await admin.auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
    return data.user?.id ?? null;
  },
  async loadQuestion(id) {
    const { data: q } = await admin
      .from('questions')
      .select('id, stem, options, correct, annulled, area, topic, year, reference, content_hash, image_ids, status, exams(board_id, boards(name)), institutions(short_name, name)')
      .eq('id', id)
      .eq('status', 'publicada')
      .maybeSingle();
    if (!q) return null;
    const imageUrls: string[] = [];
    if (Array.isArray(q.image_ids) && q.image_ids.length) {
      const { data: imgs } = await admin.from('question_images').select('storage_path, url').in('id', q.image_ids);
      for (const im of imgs ?? []) {
        if (im.storage_path) {
          const { data: signed } = await admin.storage.from('question-images').createSignedUrl(im.storage_path, 600);
          if (signed?.signedUrl) imageUrls.push(signed.signedUrl);
        } else if (im.url?.startsWith('https://')) imageUrls.push(im.url);
      }
    }
    // deno-lint-ignore no-explicit-any
    const exam = q.exams as any;
    // deno-lint-ignore no-explicit-any
    const inst = q.institutions as any;
    const out: QuestionForAI = {
      id: q.id,
      stem: q.stem,
      options: q.options as { letter: Letter; text: string }[],
      correct: q.correct as Letter | null,
      annulled: q.annulled,
      area: q.area,
      topic: q.topic,
      year: q.year,
      institution: inst?.name ?? inst?.short_name ?? '',
      board: exam?.boards?.name ?? null,
      reference: q.reference,
      contentHash: q.content_hash,
      imageUrls,
    };
    return out;
  },
  async getCached(questionId, contentHash, promptVersion) {
    const { data } = await admin
      .from('question_explanations')
      .select('payload, model, created_at')
      .eq('question_id', questionId)
      .eq('content_hash', contentHash)
      .eq('prompt_version', promptVersion)
      .maybeSingle();
    return data ?? null;
  },
  async countUsageToday(userId) {
    const { count } = await admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('cached', false).gte('created_at', startOfDayBrasilia());
    return count ?? 0;
  },
  async countGlobalUsageToday() {
    const { count } = await admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('cached', false).gte('created_at', startOfDayBrasilia());
    return count ?? 0;
  },
  async recordUsage(row) {
    await admin.from('ai_usage').insert(row);
  },
  async saveExplanation(row) {
    await admin.from('question_explanations').upsert(row, { onConflict: 'question_id,content_hash,prompt_version' });
  },
  generate,
  config: {
    configured: !!apiKey,
    keyShapeOk: looksLikeApiKey(apiKey),
    dailyLimitPerUser: Number(env('AI_DAILY_LIMIT_PER_USER', '30')),
    globalDailyLimit: Number(env('AI_GLOBAL_DAILY_LIMIT', '500')),
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Use POST', code: 'method' });
  const body = await req.json().catch(() => null);
  const res = await handleExplain(deps, req.headers.get('Authorization'), body);
  return json(res.status, res.body);
});

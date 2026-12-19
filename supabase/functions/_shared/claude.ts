/**
 * Chamada à Claude API (somente no servidor). A chave fica em ANTHROPIC_API_KEY, nos secrets da
 * Edge Function; nunca vai para o frontend.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import {
  buildSystemPrompt,
  buildUserPrompt,
  extractJsonObject,
  ModelExplanationSchema,
  type GenerateResult,
  type QuestionForAI,
} from './explain-core.ts';

export interface GeneratorOptions {
  apiKey: string;
  model: string; // padrão: claude-opus-5-5
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  webSearch: boolean;
  maxSearches: number;
}

type Content = Anthropic.Beta.Messages.BetaContentBlockParam[];

function questionContent(q: QuestionForAI): Content {
  return [
    ...q.imageUrls.map((url) => ({ type: 'image' as const, source: { type: 'url' as const, url } })),
    { type: 'text' as const, text: buildUserPrompt(q) },
  ];
}

export function makeGenerator(opts: GeneratorOptions) {
  const client = new Anthropic({ apiKey: opts.apiKey });

  return async function generate(q: QuestionForAI): Promise<GenerateResult> {
    if (!opts.webSearch) {
      // Saída estruturada validada pelo SDK (Zod); fallback de servidor em caso de recusa.
      const msg = await client.beta.messages.parse({
        model: opts.model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: opts.effort, format: betaZodOutputFormat(ModelExplanationSchema) },
        system: buildSystemPrompt(false),
        messages: [{ role: 'user', content: questionContent(q) }],
      });
      if (msg.stop_reason === 'refusal') throw new Error('o modelo recusou a solicitação');
      if (msg.stop_reason === 'max_tokens') throw new Error('resposta truncada (limite de tokens)');
      if (!msg.parsed_output) throw new Error('resposta fora do formato esperado');
      return { model: msg.parsed_output, modelId: msg.model, searchUrls: [], inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens };
    }

    // Com busca na web: as URLs dos resultados servem para verificar as referências citadas.
    const schema = JSON.stringify(z.toJSONSchema(ModelExplanationSchema));
    const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [
      {
        role: 'user',
        content: [
          ...questionContent(q),
          { type: 'text', text: `Responda ao final com um único objeto JSON válido, sem texto fora dele, seguindo este JSON Schema:\n${schema}` },
        ],
      },
    ];
    const urls: string[] = [];
    let text = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let modelId = opts.model;
    for (let turn = 0; turn < 4; turn++) {
      const msg = await client.beta.messages.create({
        model: opts.model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: opts.effort },
        system: buildSystemPrompt(true),
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: opts.maxSearches }],
        messages,
      });
      modelId = msg.model;
      inputTokens += msg.usage.input_tokens;
      outputTokens += msg.usage.output_tokens;
      for (const block of msg.content) {
        if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
          for (const r of block.content) if (r.type === 'web_search_result') urls.push(r.url);
        }
        if (block.type === 'text') text += block.text;
      }
      if (msg.stop_reason === 'refusal') throw new Error('o modelo recusou a solicitação');
      if (msg.stop_reason === 'max_tokens') throw new Error('resposta truncada (limite de tokens)');
      if (msg.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: msg.content });
    }
    const parsed = ModelExplanationSchema.safeParse(extractJsonObject(text));
    if (!parsed.success) throw new Error('resposta fora do formato esperado');
    return { model: parsed.data, modelId, searchUrls: urls, inputTokens, outputTokens };
  };
}

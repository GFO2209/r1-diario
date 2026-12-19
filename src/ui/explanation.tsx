import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { explainAvailability, fetchExplanation } from '../ai/explain';
import type { Letter, Question } from '../domain/types';
import { Badge, Button, cx, Notice } from './components';
import { IconAlert, IconSparkle } from './icons';
import { useSettings } from './hooks';

/** Comentário manual que veio com a questão (do material importado ou autoral). */
export function ManualCommentaryView({ q, chosen }: { q: Question; chosen: Letter | null }) {
  const c = q.commentary;
  if (!c) return null;
  return (
    <section className="mt-6">
      <h3 className="mb-2 text-[15px] font-semibold">Comentário</h3>
      <div className="stem text-[15px] text-ink">{c.text}</div>
      {c.perOption && Object.keys(c.perOption).length > 0 && (
        <div className="mt-3 space-y-2">
          {q.options.map((o) =>
            c.perOption?.[o.letter] ? (
              <div key={o.letter} className={cx('rounded-xl border px-3 py-2.5', o.letter === q.correct ? 'border-ok/40 bg-ok-soft' : o.letter === chosen ? 'border-bad/40 bg-bad-soft' : 'border-line')}>
                <div className="text-[13px] font-semibold">
                  {o.letter}
                  {o.letter === q.correct ? ' — correta' : o.letter === chosen ? ' — sua resposta' : ''}
                </div>
                <div className="stem mt-0.5 text-[14px]">{c.perOption[o.letter]}</div>
              </div>
            ) : null,
          )}
        </div>
      )}
      {c.references && c.references.length > 0 && (
        <div className="mt-3 text-[12px] text-muted">
          <div className="font-medium">Referências citadas no comentário</div>
          <ul className="mt-1 list-disc pl-4">
            {c.references.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-2 text-[12px] text-faint">Autor do comentário: {c.author}</p>
    </section>
  );
}

/** Explicação gerada pela IA no servidor, com o gabarito oficial como referência. */
export function AiExplanation({ q, chosen, auto }: { q: Question; chosen: Letter | null; auto?: boolean }) {
  const settings = useSettings();
  const cached = useLiveQuery(async () => {
    const e = await db.explanations.get(q.id);
    return e && e.contentHash === q.contentHash ? e : null;
  }, [q.id, q.contentHash]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const avail = explainAvailability(q);

  const run = async () => {
    setLoading(true);
    setError(null);
    const r = await fetchExplanation(q);
    if (r.error) setError(r.error);
    setLoading(false);
  };

  useEffect(() => {
    if (auto && settings?.autoExplainWrong && avail.ok && cached === null && !loading && !error) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, settings?.autoExplainWrong, avail.ok, cached, q.id]);

  if (!avail.ok && !cached) {
    return (
      <section className="mt-6">
        <h3 className="mb-2 flex items-center gap-1.5 text-[15px] font-semibold">
          <IconSparkle size={18} /> Explicação com IA
        </h3>
        <Notice>{avail.message}</Notice>
      </section>
    );
  }

  const e = cached?.payload;
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-center gap-1.5 text-[15px] font-semibold">
        <IconSparkle size={18} /> Explicação com IA
      </h3>
      {!e && (
        <div className="space-y-2">
          <Button variant="secondary" block onClick={run} disabled={loading}>
            {loading ? 'Gerando explicação… (pode levar até 1 minuto)' : 'Gerar explicação detalhada'}
          </Button>
          {error && <Notice tone="bad">{error}</Notice>}
        </div>
      )}
      {e && (
        <div className="space-y-4 text-[15px]">
          {e.divergencia_gabarito.ha_divergencia && (
            <Notice tone="warn">
              <div className="flex items-center gap-1.5 font-semibold">
                <IconAlert size={16} /> Possível divergência com recomendações atuais
              </div>
              <p className="mt-1">{e.divergencia_gabarito.explicacao}</p>
              <p className="mt-1 text-[12px]">O gabarito oficial ({q.correct ?? 'anulada'}) foi mantido; a observação acima é apenas informativa.</p>
            </Notice>
          )}
          {e.ambiguidade_ou_erro.detectado && (
            <Notice tone="warn">
              <div className="font-semibold">Possível ambiguidade ou erro na questão</div>
              <p className="mt-1">{e.ambiguidade_ou_erro.explicacao}</p>
            </Notice>
          )}
          <div>
            <div className="text-[13px] font-semibold text-muted">Tema</div>
            <p className="mt-0.5">{e.resumo_tema}</p>
          </div>
          <div>
            <div className="text-[13px] font-semibold text-muted">Raciocínio clínico</div>
            <p className="stem mt-0.5">{e.raciocinio_clinico}</p>
          </div>
          <div>
            <div className="text-[13px] font-semibold text-muted">Por que a alternativa {q.correct} está correta</div>
            <p className="stem mt-0.5">{e.por_que_correta}</p>
          </div>
          <div>
            <div className="mb-1.5 text-[13px] font-semibold text-muted">Análise de cada alternativa</div>
            <div className="space-y-2">
              {e.alternativas.map((a) => {
                const mine = a.letra === chosen;
                return (
                  <div key={a.letra} className={cx('rounded-xl border px-3 py-2.5', a.correta ? 'border-ok/40 bg-ok-soft' : mine ? 'border-bad/40 bg-bad-soft' : 'border-line')}>
                    <div className="flex items-center gap-2 text-[13px] font-semibold">
                      {a.letra}
                      {a.correta && <Badge tone="ok">Correta</Badge>}
                      {mine && !a.correta && <Badge tone="bad">Sua resposta</Badge>}
                    </div>
                    <p className="stem mt-1 text-[14px]">{a.analise}</p>
                    {!a.correta && a.erro_conceitual && (
                      <p className="mt-1.5 text-[13px] text-muted">
                        <span className="font-medium text-ink">{mine ? 'Por que você pode ter escolhido esta: ' : 'Erro conceitual comum: '}</span>
                        {a.erro_conceitual}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {e.pontos_chave.length > 0 && (
            <div>
              <div className="text-[13px] font-semibold text-muted">Pontos-chave para a prova</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {e.pontos_chave.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <div className="text-[13px] font-semibold text-muted">Referências</div>
            {e.referencias.length === 0 ? (
              <p className="mt-0.5 text-[13px] text-muted">A IA não indicou referências verificáveis para esta explicação.</p>
            ) : (
              <ul className="mt-1 space-y-1.5 text-[13px]">
                {e.referencias.map((r, i) => (
                  <li key={i}>
                    <span className="font-medium">{r.titulo}</span>
                    {r.organizacao_ou_autor ? ` — ${r.organizacao_ou_autor}` : ''}
                    {r.ano ? ` (${r.ano})` : ''}{' '}
                    {r.verificada && r.url ? (
                      <a className="text-accent underline" href={r.url} target="_blank" rel="noreferrer noopener">
                        link verificado
                      </a>
                    ) : (
                      <Badge tone="warn" title="Citada pela IA sem link confirmado por busca. Confira antes de usar.">
                        não verificada
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {e.observacoes && <p className="text-[13px] text-muted">{e.observacoes}</p>}
          <p className="text-[12px] text-faint">
            Confiança declarada: {e.confianca}. Gerada por IA a partir do enunciado, das alternativas e do gabarito oficial; pode conter imprecisões — confira nas referências. Modelo:{' '}
            {cached!.model}.
          </p>
        </div>
      )}
    </section>
  );
}

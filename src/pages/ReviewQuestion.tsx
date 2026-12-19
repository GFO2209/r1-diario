import { useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { toggleFavorite, toggleToReview } from '../data/repo';
import { fmtDate, fmtDuration } from '../domain/util';
import { Badge, Button, cx, Notice, Page } from '../ui/components';
import { AiExplanation, ManualCommentaryView } from '../ui/explanation';
import { IconBookmark, IconFlag, IconLeft, IconRight, IconStar } from '../ui/icons';
import { FlagSheet, Options, QuestionMeta, QuestionReference, QuestionStem } from '../ui/question';

export default function ReviewQuestion() {
  const { id, n } = useParams();
  const [sp] = useSearchParams();
  const f = sp.get('f');
  const nav = useNavigate();
  const sim = useLiveQuery(() => db.simulados.get(id!), [id]);
  const questions = useLiveQuery(async () => (sim ? db.questions.bulkGet(sim.questionIds) : []), [sim?.id]);
  const [flagOpen, setFlagOpen] = useState(false);
  const idx = Number(n) - 1;
  const qid = sim?.questionIds[idx];
  const mark = useLiveQuery(() => (qid ? db.marks.get(qid) : undefined), [qid]);
  const review = useLiveQuery(() => (qid ? db.reviews.get(qid) : undefined), [qid]);

  // Navegação dentro do filtro escolhido na tela de resultado
  const order = useMemo(() => {
    if (!sim || !questions) return [];
    return sim.questionIds
      .map((x, i) => ({ i, chosen: sim.answers[x] ?? null, q: questions[i] }))
      .filter(({ chosen, q }) => {
        if (!f) return true;
        if (f === 'erradas') return !!chosen && !!q && q.correct !== null && chosen !== q.correct;
        if (f === 'branco') return !chosen;
        if (f === 'certas') return !!chosen && chosen === q?.correct;
        return true;
      })
      .map((x) => x.i);
  }, [sim, questions, f]);

  if (sim === undefined || questions === undefined) return null;
  if (!sim || sim.status !== 'finalizado' || !qid) return <Navigate to="/" replace />;
  const q = questions[idx];
  const chosen = sim.answers[qid] ?? null;
  const pos = order.indexOf(idx);
  const prev = pos > 0 ? order[pos - 1] : null;
  const next = pos >= 0 && pos < order.length - 1 ? order[pos + 1] : null;
  const suffix = f ? `?f=${f}` : '';
  const status = !q ? 'removida' : !chosen ? 'branco' : q.correct === null ? 'anulada' : chosen === q.correct ? 'certa' : 'errada';

  return (
    <Page
      title={`Questão ${idx + 1} de ${sim.questionIds.length}`}
      back={`/simulado/${sim.id}/resultado`}
      action={
        q && (
          <div className="-mr-2 flex">
            <button aria-label="Favoritar" aria-pressed={!!mark?.favorite} className={cx('rounded-lg p-2', mark?.favorite ? 'text-warn' : 'text-faint')} onClick={() => toggleFavorite(q.id)}>
              <IconStar filled={!!mark?.favorite} />
            </button>
            <button aria-label="Revisar depois" aria-pressed={!!mark?.toReview} className={cx('rounded-lg p-2', mark?.toReview ? 'text-accent' : 'text-faint')} onClick={() => toggleToReview(q.id)}>
              <IconBookmark filled={!!mark?.toReview} />
            </button>
            <button aria-label="Sinalizar problema" className={cx('rounded-lg p-2', mark?.flag ? 'text-bad' : 'text-faint')} onClick={() => setFlagOpen(true)}>
              <IconFlag filled={!!mark?.flag} />
            </button>
          </div>
        )
      }
    >
      {!q ? (
        <Notice tone="warn">Esta questão não está mais no banco local.</Notice>
      ) : (
        <>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {status === 'certa' && <Badge tone="ok">Você acertou</Badge>}
            {status === 'errada' && <Badge tone="bad">Você errou</Badge>}
            {status === 'branco' && <Badge>Não respondida</Badge>}
            {status === 'anulada' && <Badge tone="warn">Questão anulada</Badge>}
            {sim.timeSpentMs[qid] ? <span className="text-[12px] text-faint">Tempo: {fmtDuration(sim.timeSpentMs[qid])}</span> : null}
          </div>
          <div className="mt-3">
            <QuestionMeta q={q} />
          </div>
          <div className="mt-4">
            <QuestionStem q={q} />
          </div>
          <Options q={q} chosen={chosen} reveal />
          <div className="mt-3 text-[14px]">
            Sua resposta: <b>{chosen ?? '—'}</b> · Gabarito oficial: <b>{q.annulled ? 'anulada' : q.correct ?? 'não cadastrado'}</b>
          </div>
          {review && (
            <p className="mt-1 text-[13px] text-muted">
              {review.status === 'dominada'
                ? `Caderno de erros: dominada (${review.streak} acertos seguidos).`
                : `No caderno de erros · errou ${review.wrongCount}× · próxima revisão ${fmtDate(review.dueDate)}.`}
            </p>
          )}
          <QuestionReference q={q} />
          <ManualCommentaryView q={q} chosen={chosen} />
          <AiExplanation q={q} chosen={chosen} auto={status === 'errada'} />
          <FlagSheet q={q} open={flagOpen} onClose={() => setFlagOpen(false)} />
        </>
      )}

      <div className="mt-8 grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={prev === null} onClick={() => prev !== null && nav(`/simulado/${sim.id}/revisao/${prev + 1}${suffix}`, { replace: true })}>
          <IconLeft size={18} /> Anterior
        </Button>
        <Button variant="secondary" disabled={next === null} onClick={() => next !== null && nav(`/simulado/${sim.id}/revisao/${next + 1}${suffix}`, { replace: true })}>
          Próxima <IconRight size={18} />
        </Button>
      </div>
    </Page>
  );
}

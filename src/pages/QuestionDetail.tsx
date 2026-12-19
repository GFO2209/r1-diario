import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { toggleFavorite, toggleToReview } from '../data/repo';
import type { Letter } from '../domain/types';
import { fmtDate } from '../domain/util';
import { Badge, Button, cx, Notice, Page } from '../ui/components';
import { AiExplanation, ManualCommentaryView } from '../ui/explanation';
import { IconBookmark, IconFlag, IconStar } from '../ui/icons';
import { FlagSheet, Options, QuestionMeta, QuestionReference, QuestionStem } from '../ui/question';

export default function QuestionDetail() {
  const { id } = useParams();
  const q = useLiveQuery(() => db.questions.get(id!), [id]);
  const mark = useLiveQuery(() => db.marks.get(id!), [id]);
  const review = useLiveQuery(() => db.reviews.get(id!), [id]);
  const attempts = useLiveQuery(() => db.attempts.where('questionId').equals(id!).sortBy('answeredAt'), [id]);
  const [chosen, setChosen] = useState<Letter | null>(null);
  const [reveal, setReveal] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);

  if (q === undefined) return null;
  if (!q) return <Page title="Questão" back>Questão não encontrada.</Page>;

  return (
    <Page
      title="Questão"
      back
      action={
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
      }
    >
      <div className="mt-1">
        <QuestionMeta q={q} />
      </div>
      <div className="mt-4">
        <QuestionStem q={q} />
      </div>
      <Options q={q} chosen={chosen} onChoose={reveal ? undefined : setChosen} reveal={reveal} />
      {!reveal ? (
        <div className="mt-4">
          <Button block variant="secondary" onClick={() => setReveal(true)}>
            {chosen ? 'Conferir resposta' : 'Mostrar gabarito'}
          </Button>
          <p className="mt-2 text-center text-[12px] text-faint">Respostas dadas aqui não entram nas estatísticas. Para registrar desempenho, use os simulados.</p>
        </div>
      ) : (
        <>
          <div className="mt-3 text-[14px]">
            {chosen && <>Sua resposta: <b>{chosen}</b> · </>}Gabarito oficial: <b>{q.annulled ? 'anulada' : q.correct ?? 'não cadastrado'}</b>
          </div>
          <ManualCommentaryView q={q} chosen={chosen} />
          <AiExplanation q={q} chosen={chosen} />
        </>
      )}
      <QuestionReference q={q} />

      {(attempts?.length || review) && (
        <section className="mt-6">
          <h3 className="mb-2 text-[15px] font-semibold">Seu histórico nesta questão</h3>
          {review && (
            <p className="text-[13px] text-muted">
              {review.status === 'dominada' ? 'Dominada' : `No caderno de erros: errou ${review.wrongCount}×, próxima revisão ${fmtDate(review.dueDate)}`}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {attempts?.map((a) => (
              <Badge key={a.id} tone={a.correct ? 'ok' : a.correct === false ? 'bad' : 'neutral'}>
                {fmtDate(a.dateKey)}: {a.correct ? 'acertou' : a.correct === false ? `errou (${a.chosen})` : 'em branco'}
              </Badge>
            ))}
          </div>
        </section>
      )}

      {q.origin === 'nao_confirmada' && (
        <Notice tone="warn" className="mt-4">
          A origem desta questão não foi confirmada. Ela não é tratada como questão oficial de prova.
        </Notice>
      )}
      <div className="mt-6 text-center">
        <Link to={`/admin/questao/${q.id}`} className="text-[13px] text-muted underline">
          Editar no painel do banco
        </Link>
      </div>
      <FlagSheet q={q} open={flagOpen} onClose={() => setFlagOpen(false)} />
    </Page>
  );
}

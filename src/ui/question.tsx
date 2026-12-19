import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { flagQuestion, clearFlag } from '../data/repo';
import { areaLabel, DIFFICULTY_LABEL, ORIGIN_LABEL } from '../domain/catalog';
import type { FlagReason, Letter, Question } from '../domain/types';
import { Badge, Button, cx, Field, inputCls, Notice, Sheet } from './components';
import { IconCheck, IconX } from './icons';
import { useBoardMap, useInstitutionMap, useQuestionImages } from './hooks';

export function QuestionMeta({ q }: { q: Question }) {
  const inst = useInstitutionMap();
  const boards = useBoardMap();
  const exam = useLiveQuery(() => db.exams.get(q.examId), [q.examId]);
  const i = inst.get(q.institutionId);
  const board = exam?.boardId ? boards.get(exam.boardId) : null;
  const originTone = q.origin === 'oficial' ? 'neutral' : q.origin === 'demonstracao' ? 'accent' : 'warn';
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
        <span className="font-semibold">{i?.shortName ?? q.institutionId}</span>
        <span className="text-faint">·</span>
        <span>{q.year}</span>
        {q.number !== null && q.origin !== 'demonstracao' && (
          <>
            <span className="text-faint">·</span>
            <span className="text-muted">Questão {q.number}</span>
          </>
        )}
        {q.origin !== 'oficial' && <Badge tone={originTone}>{ORIGIN_LABEL[q.origin]}</Badge>}
        {q.annulled && <Badge tone="bad">Anulada</Badge>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {q.area && <Badge>{areaLabel(q.area)}</Badge>}
        {q.topic && <Badge>{q.topic}</Badge>}
        {q.difficulty && <Badge>{DIFFICULTY_LABEL[q.difficulty]}</Badge>}
      </div>
      {exam && (
        <div className="text-[12px] text-faint">
          {exam.processName}
          {exam.examType ? ` · ${exam.examType}` : ''}
          {board ? ` · Banca: ${board.name}` : ''}
        </div>
      )}
    </div>
  );
}

export function QuestionReference({ q }: { q: Question }) {
  return <p className="mt-4 text-[12px] leading-snug text-faint">Fonte: {q.reference}</p>;
}

export function QuestionStem({ q }: { q: Question }) {
  const imgs = useQuestionImages(q.imageIds);
  return (
    <div>
      <div className="stem text-[16px]">{q.stem}</div>
      {imgs.length > 0 && (
        <div className="mt-3 space-y-3">
          {imgs.map((im) => (
            <figure key={im.id}>
              <img src={im.src} alt={im.caption ?? 'Imagem da questão'} className="max-h-[60vh] w-auto max-w-full rounded-lg border border-line bg-white" loading="lazy" />
              {im.caption && <figcaption className="mt-1 text-[12px] text-muted">{im.caption}</figcaption>}
            </figure>
          ))}
        </div>
      )}
      {q.imageIds.length > 0 && imgs.length === 0 && <Notice tone="warn" className="mt-3">A imagem desta questão ainda não foi baixada para este aparelho.</Notice>}
    </div>
  );
}

/** Alternativas. Em modo de resolução não revela certo/errado; em modo de correção destaca ambos. */
export function Options({
  q,
  chosen,
  onChoose,
  reveal,
}: {
  q: Question;
  chosen: Letter | null | undefined;
  onChoose?: (l: Letter | null) => void;
  reveal?: boolean;
}) {
  return (
    <div className="mt-5 space-y-2" role={onChoose ? 'radiogroup' : undefined} aria-label="Alternativas">
      {q.options.map((o) => {
        const isChosen = chosen === o.letter;
        const isCorrect = reveal && q.correct === o.letter;
        const isWrongChoice = reveal && isChosen && q.correct !== o.letter;
        return (
          <button
            key={o.letter}
            type="button"
            role={onChoose ? 'radio' : undefined}
            aria-checked={onChoose ? isChosen : undefined}
            disabled={!onChoose}
            onClick={() => onChoose?.(isChosen ? null : o.letter)}
            className={cx(
              'flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors',
              !reveal && isChosen && 'border-accent bg-accent-soft',
              !reveal && !isChosen && 'border-line bg-surface hover:bg-surface-2',
              isCorrect && 'border-ok bg-ok-soft',
              isWrongChoice && 'border-bad bg-bad-soft',
              reveal && !isCorrect && !isWrongChoice && 'border-line bg-surface',
              !onChoose && 'cursor-default',
            )}
          >
            <span
              className={cx(
                'grid h-7 w-7 shrink-0 place-items-center rounded-full border text-[13px] font-semibold',
                !reveal && isChosen ? 'border-accent bg-accent text-accent-ink' : 'border-line',
                isCorrect && 'border-ok bg-ok text-white dark:text-black',
                isWrongChoice && 'border-bad bg-bad text-white dark:text-black',
              )}
            >
              {isCorrect ? <IconCheck size={15} /> : isWrongChoice ? <IconX size={15} /> : o.letter}
            </span>
            <span className="stem min-w-0 flex-1 pt-0.5 text-[15px]">{o.text}</span>
            {reveal && (isCorrect || isWrongChoice) && (
              <span className={cx('shrink-0 pt-1 text-[12px] font-medium', isCorrect ? 'text-ok' : 'text-bad')}>{isCorrect ? 'Gabarito' : 'Sua resposta'}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const FLAG_REASONS: { value: FlagReason; label: string }[] = [
  { value: 'gabarito_errado', label: 'Gabarito parece errado' },
  { value: 'enunciado_incompleto', label: 'Enunciado ou alternativas incompletos' },
  { value: 'imagem_faltando', label: 'Falta imagem ou tabela' },
  { value: 'desatualizada', label: 'Conduta desatualizada' },
  { value: 'duplicada', label: 'Questão duplicada' },
  { value: 'outro', label: 'Outro problema' },
];

export function FlagSheet({ q, open, onClose }: { q: Question; open: boolean; onClose: () => void }) {
  const mark = useLiveQuery(() => db.marks.get(q.id), [q.id]);
  const [reason, setReason] = useState<FlagReason>('gabarito_errado');
  const [note, setNote] = useState('');
  return (
    <Sheet open={open} onClose={onClose} title="Sinalizar problema">
      {mark?.flag ? (
        <div className="space-y-3">
          <Notice>
            Sinalizada: <b>{FLAG_REASONS.find((r) => r.value === mark.flag!.reason)?.label}</b>
            {mark.flag.note ? ` — ${mark.flag.note}` : ''}
          </Notice>
          <Button
            variant="secondary"
            block
            onClick={async () => {
              await clearFlag(q.id);
              onClose();
            }}
          >
            Remover sinalização
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1.5">
            {FLAG_REASONS.map((r) => (
              <label key={r.value} className={cx('flex items-center gap-3 rounded-xl border px-3 py-2.5', reason === r.value ? 'border-accent bg-accent-soft' : 'border-line')}>
                <input type="radio" name="flag" className="accent-[var(--accent)]" checked={reason === r.value} onChange={() => setReason(r.value)} />
                <span className="text-[15px]">{r.label}</span>
              </label>
            ))}
          </div>
          <Field label="Detalhes (opcional)">
            <textarea className={cx(inputCls, 'min-h-20')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Descreva o problema" />
          </Field>
          <p className="text-[12px] text-faint">A questão continua no simulado. A sinalização fica no seu caderno e, com conta conectada, é enviada para revisão do banco.</p>
          <Button
            block
            onClick={async () => {
              await flagQuestion(q.id, reason, note.trim());
              setNote('');
              onClose();
            }}
          >
            Sinalizar
          </Button>
        </div>
      )}
    </Sheet>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { finalizeSimulado, saveProgress, toggleFavorite, toggleToReview } from '../data/repo';
import type { Letter, Simulado } from '../domain/types';
import { fmtClock } from '../domain/util';
import { requestSync } from '../sync/auth';
import { Button, cx, Notice, Progress, Sheet } from '../ui/components';
import { IconBookmark, IconFlag, IconGrid, IconLeft, IconRight, IconStar, IconX, IconClock } from '../ui/icons';
import { FlagSheet, Options, QuestionMeta, QuestionReference, QuestionStem } from '../ui/question';

export default function SimuladoRun() {
  const { id } = useParams();
  const sim = useLiveQuery(() => db.simulados.get(id!), [id]);
  if (sim === undefined) return <div className="grid min-h-dvh place-items-center text-sm text-muted">Carregando…</div>;
  if (!sim) return <Navigate to="/" replace />;
  if (sim.status === 'finalizado') return <Navigate to={`/simulado/${sim.id}/resultado`} replace />;
  return <Runner key={sim.id} initial={sim} />;
}

function Runner({ initial }: { initial: Simulado }) {
  const nav = useNavigate();
  const questions = useLiveQuery(async () => {
    const list = await db.questions.bulkGet(initial.questionIds);
    return list;
  }, [initial.id]);
  const [answers, setAnswers] = useState<Record<string, Letter | null>>(initial.answers);
  const [index, setIndex] = useState(Math.min(initial.currentIndex, initial.questionIds.length - 1));
  const [showTimer, setShowTimer] = useState(initial.timerEnabled);
  const [confirm, setConfirm] = useState(false);
  const [grid, setGrid] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const marks = useLiveQuery(async () => new Map((await db.marks.bulkGet(initial.questionIds)).filter(Boolean).map((m) => [m!.questionId, m!])), [initial.id]);

  // Tempo: total do simulado e por questão, contando só com a tela visível
  const elapsedRef = useRef(initial.elapsedMs);
  const perQRef = useRef<Record<string, number>>({ ...initial.timeSpentMs });
  const tickRef = useRef(performance.now());
  const [, force] = useState(0);
  const qid = initial.questionIds[index];

  const account = useCallback(() => {
    const now = performance.now();
    const dt = now - tickRef.current;
    tickRef.current = now;
    if (document.visibilityState !== 'visible' || dt > 60_000) return; // ignora pausas longas (tela bloqueada)
    elapsedRef.current += dt;
    perQRef.current[qid] = (perQRef.current[qid] ?? 0) + dt;
  }, [qid]);

  const persist = useCallback(
    (extra: Partial<Simulado> = {}) => {
      account();
      return saveProgress(initial.id, {
        answers,
        currentIndex: index,
        elapsedMs: Math.round(elapsedRef.current),
        timeSpentMs: Object.fromEntries(Object.entries(perQRef.current).map(([k, v]) => [k, Math.round(v)])),
        ...extra,
      });
    },
    [account, answers, index, initial.id],
  );

  useEffect(() => {
    if (!initial.startedAt) saveProgress(initial.id, { startedAt: Date.now() });
  }, [initial.id, initial.startedAt]);

  useEffect(() => {
    const t = setInterval(() => {
      account();
      force((x) => x + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [account]);

  // Autosave periódico e ao sair da tela
  useEffect(() => {
    const t = setInterval(() => persist(), 10_000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') persist();
      else tickRef.current = performance.now();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
    };
  }, [persist]);

  const total = initial.questionIds.length;
  const answeredCount = useMemo(() => initial.questionIds.filter((x) => answers[x]).length, [answers, initial.questionIds]);
  const q = questions?.[index] ?? null;

  const choose = (l: Letter | null) => {
    account();
    const next = { ...answers, [qid]: l };
    setAnswers(next);
    saveProgress(initial.id, {
      answers: next,
      currentIndex: index,
      elapsedMs: Math.round(elapsedRef.current),
      timeSpentMs: Object.fromEntries(Object.entries(perQRef.current).map(([k, v]) => [k, Math.round(v)])),
    });
  };

  const go = (i: number) => {
    if (i < 0 || i >= total) return;
    account();
    setIndex(i);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    persist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Atalhos de teclado (computador): A–E / 1–5 escolhem; setas navegam
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirm || grid || flagOpen || (e.target as HTMLElement)?.closest('input,textarea,select')) return;
      const k = e.key.toUpperCase();
      const map: Record<string, Letter> = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E', '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'E' };
      if (map[k] && q?.options.some((o) => o.letter === map[k])) choose(answers[qid] === map[k] ? null : map[k]);
      if (e.key === 'ArrowRight') go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const finish = async () => {
    setFinishing(true);
    await persist();
    await finalizeSimulado(initial.id, Math.round(elapsedRef.current));
    requestSync();
    nav(`/simulado/${initial.id}/resultado`, { replace: true });
  };

  const exit = async () => {
    await persist();
    nav('/', { replace: true });
  };

  if (!questions) return <div className="grid min-h-dvh place-items-center text-sm text-muted">Carregando…</div>;
  const missing = questions.filter((x) => !x).length;
  const mark = marks?.get(qid);

  return (
    <div className="min-h-dvh">
      <header className="pt-safe sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-3">
          <button aria-label="Sair e salvar" className="rounded-lg p-2 hover:bg-surface-2" onClick={exit}>
            <IconX />
          </button>
          <div className="flex-1 text-center">
            <div className="text-[15px] font-semibold tabular-nums" aria-live="polite">
              {String(index + 1).padStart(2, '0')}/{String(total).padStart(2, '0')}
            </div>
          </div>
          <button
            className={cx('flex min-w-[76px] items-center justify-end gap-1 rounded-lg px-2 py-1.5 text-[14px] tabular-nums hover:bg-surface-2', showTimer ? 'text-ink' : 'text-faint')}
            onClick={() => setShowTimer((v) => !v)}
            aria-label={showTimer ? 'Ocultar cronômetro' : 'Mostrar cronômetro'}
          >
            <IconClock size={16} />
            {showTimer ? fmtClock(elapsedRef.current) : 'oculto'}
          </button>
        </div>
        <Progress value={answeredCount / total} className="rounded-none" />
      </header>

      <main className="mx-auto max-w-xl px-4 pb-40 pt-4">
        {missing > 0 && <Notice tone="warn" className="mb-3">{missing} questão(ões) deste simulado não estão mais no banco local e contarão como não respondidas.</Notice>}
        {q ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <QuestionMeta q={q} />
              <div className="-mr-2 flex shrink-0">
                <button aria-label={mark?.favorite ? 'Remover dos favoritos' : 'Favoritar'} aria-pressed={!!mark?.favorite} className={cx('rounded-lg p-2 hover:bg-surface-2', mark?.favorite ? 'text-warn' : 'text-faint')} onClick={() => toggleFavorite(q.id)}>
                  <IconStar filled={!!mark?.favorite} />
                </button>
                <button aria-label={mark?.toReview ? 'Desmarcar revisar depois' : 'Revisar depois'} aria-pressed={!!mark?.toReview} className={cx('rounded-lg p-2 hover:bg-surface-2', mark?.toReview ? 'text-accent' : 'text-faint')} onClick={() => toggleToReview(q.id)}>
                  <IconBookmark filled={!!mark?.toReview} />
                </button>
                <button aria-label="Sinalizar problema" className={cx('rounded-lg p-2 hover:bg-surface-2', mark?.flag ? 'text-bad' : 'text-faint')} onClick={() => setFlagOpen(true)}>
                  <IconFlag filled={!!mark?.flag} />
                </button>
              </div>
            </div>
            <div className="mt-4">
              <QuestionStem q={q} />
            </div>
            <Options q={q} chosen={answers[qid]} onChoose={choose} />
            <QuestionReference q={q} />
            <FlagSheet q={q} open={flagOpen} onClose={() => setFlagOpen(false)} />
          </>
        ) : (
          <Notice tone="warn">Esta questão foi removida do banco local.</Notice>
        )}
      </main>

      <footer className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center gap-2 px-3 py-2.5">
          <Button variant="secondary" aria-label="Questão anterior" disabled={index === 0} onClick={() => go(index - 1)} className="w-12 px-0">
            <IconLeft />
          </Button>
          <Button variant="ghost" aria-label="Ver todas as questões" onClick={() => setGrid(true)} className="w-12 px-0">
            <IconGrid />
          </Button>
          {index < total - 1 ? (
            <Button className="flex-1" onClick={() => go(index + 1)}>
              Próxima <IconRight size={18} />
            </Button>
          ) : (
            <Button className="flex-1" onClick={() => setConfirm(true)}>
              Finalizar simulado
            </Button>
          )}
        </div>
        {index < total - 1 && (
          <div className="mx-auto max-w-xl px-3 pb-2 text-center">
            <button className="text-[13px] text-muted underline-offset-2 hover:underline" onClick={() => setConfirm(true)}>
              Finalizar simulado
            </button>
          </div>
        )}
      </footer>

      <Sheet open={grid} onClose={() => setGrid(false)} title="Questões">
        <div className="grid grid-cols-5 gap-2">
          {initial.questionIds.map((x, i) => {
            const m = marks?.get(x);
            return (
              <button
                key={x}
                onClick={() => {
                  go(i);
                  setGrid(false);
                }}
                className={cx(
                  'relative h-11 rounded-xl border text-[14px] font-medium tabular-nums',
                  i === index ? 'border-accent ring-2 ring-accent/30' : 'border-line',
                  answers[x] ? 'bg-accent-soft text-accent' : 'bg-surface',
                )}
                aria-label={`Questão ${i + 1}${answers[x] ? ', respondida' : ', sem resposta'}${m?.toReview ? ', marcada para revisar' : ''}`}
              >
                {i + 1}
                {m?.toReview && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-[13px] text-muted">
          {answeredCount} respondida(s) · {total - answeredCount} sem resposta
        </p>
      </Sheet>

      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Finalizar simulado?">
        <p className="text-[15px]">
          Você respondeu <b>{answeredCount}</b> de <b>{total}</b> questões.
        </p>
        {answeredCount < total && (
          <Notice tone="warn" className="mt-3">
            {total - answeredCount} questão(ões) sem resposta serão contadas como não respondidas.
          </Notice>
        )}
        <p className="mt-3 text-[13px] text-muted">Depois de finalizar, o gabarito e a correção serão exibidos e as respostas não poderão ser alteradas.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setConfirm(false)}>
            Continuar resolvendo
          </Button>
          <Button onClick={finish} disabled={finishing}>
            {finishing ? 'Corrigindo…' : 'Finalizar'}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}


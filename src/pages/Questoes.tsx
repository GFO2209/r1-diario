import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { deleteAllQuestions, deleteQuestions } from '../data/repo';
import { useAuth } from '../sync/auth';
import { AREAS, areaLabel, ORIGIN_LABEL } from '../domain/catalog';
import { buildHistory } from '../domain/selection';
import { isDue } from '../domain/srs';
import type { AreaId, Question, QuestionMark, ReviewState } from '../domain/types';
import { dateKey, fmtDate, normalizeText } from '../domain/util';
import { Badge, Button, Chip, cx, Empty, inputCls, List, Notice, Page, Row, Segmented, Sheet } from '../ui/components';
import { IconCheck, IconRefresh, IconSearch, IconTrash } from '../ui/icons';
import { useInstitutionMap, useSettings } from '../ui/hooks';

type Tab = 'banco' | 'revisao';
type Notebook = 'erradas' | 'favoritas' | 'revisar' | 'sinalizadas' | 'dominadas';
const PAGE = 40;

export default function Questoes() {
  const [sp, setSp] = useSearchParams();
  const tab: Tab = sp.get('aba') === 'revisao' ? 'revisao' : 'banco';
  return (
    <Page title="Questões">
      <Segmented
        value={tab}
        onChange={(v) => setSp(v === 'revisao' ? { aba: 'revisao' } : {}, { replace: true })}
        options={[
          { value: 'banco', label: 'Banco de questões' },
          { value: 'revisao', label: 'Revisão' },
        ]}
      />
      <div className="mt-4">{tab === 'banco' ? <Bank /> : <Review />}</div>
    </Page>
  );
}

function useData() {
  return useLiveQuery(async () => {
    const [qs, attempts, reviews, marks] = await Promise.all([db.questions.toArray(), db.attempts.toArray(), db.reviews.toArray(), db.marks.toArray()]);
    return {
      qs,
      byId: new Map(qs.map((q) => [q.id, q])),
      history: buildHistory(attempts),
      reviews: new Map(reviews.map((r) => [r.questionId, r])),
      marks: new Map(marks.map((m) => [m.questionId, m])),
    };
  }, []);
}

function QuestionRow({ q, right, sub }: { q: Question; right?: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <Row to={`/questao/${q.id}`} right={right}>
      <QuestionSummary q={q} sub={sub} />
    </Row>
  );
}

/** Linha do banco no modo de seleção: tocar marca ou desmarca, em vez de abrir a questão. */
function SelectableRow({ q, checked, onToggle }: { q: Question; checked: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={onToggle} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
      <span className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2', checked ? 'border-accent bg-accent text-accent-ink' : 'border-line')}>
        {checked && <IconCheck size={14} />}
      </span>
      <div className="min-w-0 flex-1">
        <QuestionSummary q={q} />
      </div>
    </button>
  );
}

function QuestionSummary({ q, sub }: { q: Question; sub?: React.ReactNode }) {
  const inst = useInstitutionMap();
  return (
    <>
      <div className="line-clamp-2 text-[14px] leading-snug">{q.stem}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-faint">
        <span>
          {inst.get(q.institutionId)?.shortName ?? q.institutionId} {q.year}
        </span>
        <span>· {areaLabel(q.area, true)}</span>
        {q.topic && <span>· {q.topic}</span>}
        {q.origin !== 'oficial' && <Badge tone={q.origin === 'demonstracao' ? 'accent' : 'warn'}>{ORIGIN_LABEL[q.origin]}</Badge>}
        {q.status === 'rascunho' && <Badge>Rascunho</Badge>}
        {sub}
      </div>
    </>
  );
}

function Bank() {
  const data = useData();
  const settings = useSettings();
  const inst = useInstitutionMap();
  const nav = useNavigate();
  const [text, setText] = useState('');
  const [areas, setAreas] = useState<AreaId[]>([]);
  const [instId, setInstId] = useState('');
  const [status, setStatus] = useState<'todas' | 'ineditas' | 'resolvidas' | 'erradas'>('todas');
  const [limit, setLimit] = useState(PAGE);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<'selecionadas' | 'todas' | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!data) return [];
    const term = normalizeText(text);
    return data.qs
      .filter((q) => {
        if (q.status !== 'publicada') return false;
        if (q.origin === 'demonstracao' && !settings?.includeDemo) return false;
        if (areas.length && (!q.area || !areas.includes(q.area))) return false;
        if (instId && q.institutionId !== instId) return false;
        const h = data.history.get(q.id);
        if (status === 'ineditas' && h) return false;
        if (status === 'resolvidas' && !h) return false;
        if (status === 'erradas' && !h?.everWrong) return false;
        if (term && !normalizeText(`${q.stem} ${q.topic ?? ''} ${q.options.map((o) => o.text).join(' ')}`).includes(term)) return false;
        return true;
      })
      .sort((a, b) => b.year - a.year || (a.number ?? 0) - (b.number ?? 0));
  }, [data, text, areas, instId, status, settings?.includeDemo]);

  if (!data) return null;
  const officialCount = data.qs.filter((q) => q.status === 'publicada' && q.origin !== 'demonstracao').length;
  const instOptions = [...new Set(data.qs.filter((q) => q.status === 'publicada').map((q) => q.institutionId))].map((id) => inst.get(id)).filter(Boolean);
  // "Todo o banco": as de demonstração só contam se estiverem ligadas no Perfil
  const bankAll = data.qs.filter((q) => q.origin !== 'demonstracao' || settings?.includeDemo);
  // Questões selecionadas que ainda existem (outra aba ou a sincronização podem ter apagado alguma)
  const chosen = [...selected].filter((id) => data.byId.has(id));
  const allChosen = filtered.length > 0 && filtered.every((q) => selected.has(q.id));
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const leaveSelection = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const finished = (n: number) => {
    setConfirming(null);
    leaveSelection();
    setDone(n === 1 ? '1 questão apagada.' : `${n} questões apagadas.`);
  };

  return (
    <div>
      {done && (
        <Notice tone="ok" className="mb-3">
          {done}
        </Notice>
      )}
      {officialCount === 0 && (
        <Notice tone="warn" className="mb-3">
          Ainda não há questões de provas no seu banco. Importe provas oficiais (PDF, JSON ou CSV) para começar.
          <div className="mt-2">
            <Button size="sm" variant="secondary" onClick={() => nav('/admin')}>
              Importar provas
            </Button>
          </div>
        </Notice>
      )}
      <div className="relative">
        <IconSearch size={18} className="pointer-events-none absolute left-3 top-3 text-faint" />
        <input className={`${inputCls} pl-9`} placeholder="Buscar no enunciado, alternativas ou assunto" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {AREAS.map((a) => (
          <Chip key={a.id} active={areas.includes(a.id)} onClick={() => setAreas(areas.includes(a.id) ? areas.filter((x) => x !== a.id) : [...areas, a.id])} className="shrink-0">
            {a.short}
          </Chip>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <select className={inputCls} value={instId} onChange={(e) => setInstId(e.target.value)} aria-label="Instituição">
          <option value="">Todas as instituições</option>
          {instOptions.map((i) => (
            <option key={i!.id} value={i!.id}>
              {i!.shortName}
            </option>
          ))}
        </select>
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Situação">
          <option value="todas">Todas</option>
          <option value="ineditas">Não resolvidas</option>
          <option value="resolvidas">Resolvidas</option>
          <option value="erradas">Já errei</option>
        </select>
      </div>
      <div className="mb-2 mt-4 flex min-h-9 items-center justify-between gap-2">
        <div className="text-[13px] text-muted">{selecting ? `${chosen.length} selecionada(s) · ${filtered.length} na lista` : `${filtered.length} questão(ões)`}</div>
        {bankAll.length > 0 &&
          (selecting ? (
            <Button size="sm" variant="ghost" onClick={leaveSelection}>
              Cancelar
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDone(null);
                setSelecting(true);
              }}
            >
              Selecionar
            </Button>
          ))}
      </div>
      {selecting && filtered.length > 0 && (
        <Button size="sm" variant="secondary" className="mb-2" onClick={() => setSelected(allChosen ? new Set() : new Set([...selected, ...filtered.map((q) => q.id)]))}>
          {allChosen ? 'Desmarcar todas' : `Marcar todas da lista (${filtered.length})`}
        </Button>
      )}
      {filtered.length === 0 ? (
        <Empty title="Nenhuma questão encontrada">Ajuste os filtros ou importe novas provas.</Empty>
      ) : (
        <List>
          {filtered.slice(0, limit).map((q) => (selecting ? <SelectableRow key={q.id} q={q} checked={selected.has(q.id)} onToggle={() => toggle(q.id)} /> : <QuestionRow key={q.id} q={q} />))}
        </List>
      )}
      {filtered.length > limit && (
        <Button variant="ghost" block className="mt-2" onClick={() => setLimit(limit + PAGE)}>
          Mostrar mais
        </Button>
      )}
      {selecting && (
        <div className="pb-safe sticky bottom-16 z-10 -mx-4 mt-3 grid grid-cols-2 gap-2 bg-bg/95 px-4 py-3 backdrop-blur">
          <Button variant="danger" disabled={!chosen.length} onClick={() => setConfirming('selecionadas')}>
            <IconTrash size={18} /> Apagar ({chosen.length})
          </Button>
          <Button variant="secondary" className="text-bad" onClick={() => setConfirming('todas')}>
            Apagar tudo
          </Button>
        </div>
      )}
      <DeleteSheet
        mode={confirming}
        ids={chosen}
        all={bankAll}
        includeDemo={!!settings?.includeDemo}
        onClose={() => setConfirming(null)}
        onDone={finished}
      />
    </div>
  );
}

/** Confirmação antes de apagar. Apagar o banco inteiro pede que se digite APAGAR. */
function DeleteSheet({
  mode,
  ids,
  all,
  includeDemo,
  onClose,
  onDone,
}: {
  mode: 'selecionadas' | 'todas' | null;
  ids: string[];
  all: Question[];
  includeDemo: boolean;
  onClose: () => void;
  onDone: (n: number) => void;
}) {
  const { session, isAdmin } = useAuth();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setTyped('');
    setError(null);
    onClose();
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = mode === 'todas' ? await deleteAllQuestions({ includeDemo }) : await deleteQuestions(ids);
      setTyped('');
      onDone(r.deleted);
    } catch (e) {
      setError((e as Error).message || 'Não foi possível apagar.');
    } finally {
      setBusy(false);
    }
  };
  const drafts = all.filter((q) => q.status === 'rascunho').length;
  const n = mode === 'todas' ? all.length : ids.length;
  const ready = mode === 'selecionadas' || typed.trim().toUpperCase() === 'APAGAR';
  return (
    <Sheet open={!!mode} onClose={close} title={mode === 'todas' ? 'Apagar todo o banco de questões?' : `Apagar ${n === 1 ? '1 questão' : `${n} questões`}?`}>
      <div className="space-y-2 text-[14px] leading-relaxed">
        {mode === 'todas' && (
          <p>
            Todas as <b>{n}</b> questões serão apagadas{drafts > 0 ? `, incluindo ${drafts} rascunho(s)` : ''}.
          </p>
        )}
        <p>Elas saem do banco e dos próximos simulados. As respostas que você já deu continuam contando no Desempenho; favoritas, sinalizações e o caderno de erros dessas questões são apagados.</p>
        <p className="text-muted">
          {session && isAdmin
            ? 'Como você é administrador, elas também serão apagadas do servidor, em todos os aparelhos.'
            : session
              ? 'Elas saem deste aparelho. O servidor não muda: só administradores apagam questões de lá.'
              : 'Elas saem deste aparelho.'}{' '}
          Não dá para desfazer: para ter as questões de volta, importe a prova de novo.
        </p>
        {mode === 'todas' && (
          <label className="block pt-1">
            <span className="text-[13px] text-muted">
              Para confirmar, digite <b>APAGAR</b>
            </span>
            <input className={`${inputCls} mt-1`} value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" autoComplete="off" aria-label="Digite APAGAR para confirmar" />
          </label>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={close} disabled={busy}>
          Cancelar
        </Button>
        <Button variant="danger" onClick={run} disabled={!ready || busy || n === 0}>
          {busy ? 'Apagando…' : 'Apagar'}
        </Button>
      </div>
    </Sheet>
  );
}

function Review() {
  const data = useData();
  const settings = useSettings();
  const inst = useInstitutionMap();
  const nav = useNavigate();
  const [nb, setNb] = useState<Notebook>('erradas');
  const [area, setArea] = useState<AreaId | ''>('');
  const [topic, setTopic] = useState('');
  const [instId, setInstId] = useState('');
  const [period, setPeriod] = useState<'todos' | '7' | '30' | '90'>('todos');
  const today = dateKey();

  const lists = useMemo(() => {
    if (!data) return null;
    const rev = [...data.reviews.values()];
    const mk = [...data.marks.values()];
    return {
      erradas: rev.filter((r) => r.status === 'pendente'),
      dominadas: rev.filter((r) => r.status === 'dominada'),
      favoritas: mk.filter((m) => m.favorite),
      revisar: mk.filter((m) => m.toReview),
      sinalizadas: mk.filter((m) => m.flag),
    };
  }, [data]);

  if (!data || !lists) return null;
  const items: { q: Question; r?: ReviewState; m?: QuestionMark; at: number }[] = (lists[nb] as (ReviewState | QuestionMark)[])
    .map((x) => {
      const q = data.byId.get(x.questionId);
      const r = data.reviews.get(x.questionId);
      const m = data.marks.get(x.questionId);
      const at = 'lastSeenAt' in x ? x.lastSeenAt : x.updatedAt;
      return q ? { q, r, m, at } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .filter(({ q, at }) => {
      if (area && q.area !== area) return false;
      if (topic && q.topic !== topic) return false;
      if (instId && q.institutionId !== instId) return false;
      if (period !== 'todos' && Date.now() - at > Number(period) * 86400000) return false;
      return true;
    })
    .sort((a, b) => {
      if (nb === 'erradas' && a.r && b.r) return a.r.dueDate.localeCompare(b.r.dueDate) || b.r.wrongCount - a.r.wrongCount;
      return b.at - a.at;
    });

  const due = lists.erradas.filter((r) => isDue(r, today)).length;
  const topics = [...new Set((lists[nb] as { questionId: string }[]).map((x) => data.byId.get(x.questionId)?.topic).filter((t): t is string => !!t))].sort();
  const insts = [...new Set((lists[nb] as { questionId: string }[]).map((x) => data.byId.get(x.questionId)?.institutionId).filter((t): t is string => !!t))];

  return (
    <div>
      <div className="rounded-2xl border border-line bg-surface p-4">
        <div className="text-[13px] text-muted">Caderno de erros</div>
        <div className="mt-1 text-[15px]">
          <b>{lists.erradas.length}</b> questão(ões) para revisar · <b>{due}</b> vencida(s) hoje
        </div>
        <p className="mt-1 text-[12px] text-faint">
          Acertar uma vez não basta: a questão só sai do caderno depois de 3 acertos seguidos nas revisões, que voltam em intervalos crescentes.
          {!settings?.srsEnabled && ' A repetição espaçada está desativada no Perfil: as erradas não entram automaticamente no simulado diário.'}
        </p>
        <Button className="mt-3" block disabled={!lists.erradas.length} onClick={() => nav('/simulados/novo?tipo=erros')}>
          <IconRefresh size={18} /> Revisar meus erros
        </Button>
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ['erradas', `Erradas (${lists.erradas.length})`],
            ['favoritas', `Favoritas (${lists.favoritas.length})`],
            ['revisar', `Revisar depois (${lists.revisar.length})`],
            ['sinalizadas', `Sinalizadas (${lists.sinalizadas.length})`],
            ['dominadas', `Dominadas (${lists.dominadas.length})`],
          ] as [Notebook, string][]
        ).map(([k, l]) => (
          <Chip
            key={k}
            active={nb === k}
            className="shrink-0"
            onClick={() => {
              setNb(k);
              setTopic('');
              setInstId('');
            }}
          >
            {l}
          </Chip>
        ))}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <select className={inputCls} value={area} onChange={(e) => setArea(e.target.value as AreaId | '')} aria-label="Área">
          <option value="">Todas as áreas</option>
          {AREAS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
        <select className={inputCls} value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Assunto">
          <option value="">Todos os assuntos</option>
          {topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select className={inputCls} value={instId} onChange={(e) => setInstId(e.target.value)} aria-label="Instituição">
          <option value="">Todas as instituições</option>
          {insts.map((i) => (
            <option key={i} value={i}>
              {inst.get(i)?.shortName ?? i}
            </option>
          ))}
        </select>
        <select className={inputCls} value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} aria-label="Data">
          <option value="todos">Qualquer data</option>
          <option value="7">Últimos 7 dias</option>
          <option value="30">Últimos 30 dias</option>
          <option value="90">Últimos 90 dias</option>
        </select>
      </div>

      <div className="mt-4">
        {items.length === 0 ? (
          <Empty title="Nada por aqui">
            {nb === 'erradas' ? 'As questões que você errar nos simulados entram automaticamente aqui.' : 'Marque questões durante os simulados ou na correção.'}
          </Empty>
        ) : (
          <List>
            {items.map(({ q, r, m }) => (
              <QuestionRow
                key={q.id}
                q={q}
                sub={
                  <>
                    {r && nb === 'erradas' && (
                      <span className={isDue(r, today) ? 'font-medium text-bad' : ''}>
                        · errou {r.wrongCount}× · {isDue(r, today) ? 'revisar hoje' : `revisar ${fmtDate(r.dueDate)}`}
                      </span>
                    )}
                    {m?.flag && nb === 'sinalizadas' && <span>· sinalizada</span>}
                  </>
                }
              />
            ))}
          </List>
        )}
      </div>
    </div>
  );
}

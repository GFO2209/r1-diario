import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { createSimulado, deleteSimulado, filtersFromSettings, getSettings } from '../data/repo';
import { fmtDate, fmtPct } from '../domain/util';
import { Badge, Button, Empty, List, Notice, Page, Row, SectionTitle } from '../ui/components';
import { IconPlus, IconRefresh, IconStar, IconTrash } from '../ui/icons';

const KIND_LABEL = { diario: 'Diário', personalizado: 'Personalizado', erros: 'Erros', revisao: 'Revisão' } as const;

export default function Simulados() {
  const nav = useNavigate();
  const list = useLiveQuery(() => db.simulados.orderBy('createdAt').reverse().toArray(), []);
  const pendingErrors = useLiveQuery(() => db.reviews.where('status').equals('pendente').count(), []);
  const markedIds = useLiveQuery(async () => (await db.marks.toArray()).filter((m) => m.favorite || m.toReview).map((m) => m.questionId), []);
  const [msg, setMsg] = useState<string | null>(null);

  const open = (list ?? []).filter((s) => s.status === 'em_andamento');
  const done = (list ?? []).filter((s) => s.status === 'finalizado');

  const marked = async () => {
    const s = await getSettings();
    const ids = markedIds ?? [];
    const res = await createSimulado({
      kind: 'revisao',
      count: Math.min(ids.length, 50),
      filters: { ...filtersFromSettings(s), institutionIds: [], areas: [], yearFrom: null, yearTo: null, includeDemo: true },
      restrictTo: ids,
      title: 'Favoritas e marcadas',
    });
    if (res.simulado) nav(`/simulado/${res.simulado.id}`);
    else setMsg('Nenhuma questão favorita ou marcada para revisar disponível.');
  };

  return (
    <Page title="Simulados">
      <div className="grid grid-cols-1 gap-2">
        <Button size="lg" onClick={() => nav('/simulados/novo')}>
          <IconPlus size={18} /> Novo simulado personalizado
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={!pendingErrors} onClick={() => nav('/simulados/novo?tipo=erros')}>
            <IconRefresh size={18} /> Meus erros {pendingErrors ? `(${pendingErrors})` : ''}
          </Button>
          <Button variant="secondary" disabled={!markedIds?.length} onClick={marked}>
            <IconStar size={18} /> Marcadas {markedIds?.length ? `(${markedIds.length})` : ''}
          </Button>
        </div>
        {msg && <Notice tone="warn">{msg}</Notice>}
      </div>

      {open.length > 0 && (
        <>
          <SectionTitle>Em andamento</SectionTitle>
          <List>
            {open.map((s) => {
              const answered = Object.values(s.answers).filter(Boolean).length;
              return (
                <div key={s.id} className="flex items-center">
                  <div className="flex-1">
                    <Row to={`/simulado/${s.id}`}>
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[15px]">{s.title}</span>
                        <Badge>{KIND_LABEL[s.kind]}</Badge>
                      </div>
                      <div className="text-[12px] text-faint">
                        {fmtDate(s.dateKey)} · {answered}/{s.questionIds.length} respondidas
                      </div>
                    </Row>
                  </div>
                  <button
                    aria-label="Descartar simulado"
                    className="mr-2 rounded-lg p-2 text-faint hover:bg-surface-2 hover:text-bad"
                    onClick={async () => {
                      if (confirm('Descartar este simulado em andamento? As respostas dele serão perdidas.')) await deleteSimulado(s.id);
                    }}
                  >
                    <IconTrash size={18} />
                  </button>
                </div>
              );
            })}
          </List>
        </>
      )}

      <SectionTitle>Histórico</SectionTitle>
      {done.length === 0 ? (
        <Empty title="Nenhum simulado finalizado">Os simulados concluídos ficam guardados aqui, com a correção completa.</Empty>
      ) : (
        <List>
            {done.map((s) => (
              <Row key={s.id} to={`/simulado/${s.id}/resultado`} right={<span className="text-[15px] font-semibold tabular-nums">{fmtPct(s.result ? (s.result.correct / s.result.total) * 100 : null)}</span>}>
                <div className="flex items-center gap-2">
                  <span className="truncate text-[15px]">{s.title}</span>
                  <Badge>{KIND_LABEL[s.kind]}</Badge>
                </div>
                <div className="text-[12px] text-faint">
                  {fmtDate(s.dateKey)} · {s.result?.correct}/{s.result?.total} acertos
                </div>
              </Row>
            ))}
        </List>
      )}
    </Page>
  );
}

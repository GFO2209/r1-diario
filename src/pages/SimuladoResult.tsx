import { useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { createSimulado, filtersFromSettings, getSettings } from '../data/repo';
import { AREAS, areaLabel } from '../domain/catalog';
import type { Question } from '../domain/types';
import { fmtDate, fmtDuration, fmtPct } from '../domain/util';
import { Badge, Button, Card, List, Notice, Page, Row, SectionTitle, Segmented, Stat } from '../ui/components';
import { ChartFrame, MeterList } from '../ui/charts';
import { IconCheck, IconX } from '../ui/icons';
import { useInstitutionMap } from '../ui/hooks';

type Filter = 'todas' | 'erradas' | 'branco' | 'certas';

export default function SimuladoResult() {
  const { id } = useParams();
  const nav = useNavigate();
  const sim = useLiveQuery(() => db.simulados.get(id!), [id]);
  const questions = useLiveQuery(async () => (sim ? await db.questions.bulkGet(sim.questionIds) : []), [sim?.id]);
  const inst = useInstitutionMap();
  const [filter, setFilter] = useState<Filter>('todas');
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    if (!sim || !questions) return [];
    return sim.questionIds.map((qid, i) => {
      const q = questions[i] as Question | undefined;
      const chosen = sim.answers[qid] ?? null;
      const status: 'certa' | 'errada' | 'branco' | 'anulada' = !q ? 'branco' : !chosen ? 'branco' : q.correct === null ? 'anulada' : chosen === q.correct ? 'certa' : 'errada';
      return { i, qid, q, chosen, status, time: sim.timeSpentMs[qid] ?? 0 };
    });
  }, [sim, questions]);

  const groups = useMemo(() => {
    const by = (keyOf: (q: Question) => string | null, labelOf: (k: string) => string) => {
      const m = new Map<string, { total: number; correct: number; answered: number }>();
      for (const r of rows) {
        if (!r.q) continue;
        const k = keyOf(r.q) ?? '—';
        const t = m.get(k) ?? { total: 0, correct: 0, answered: 0 };
        t.total++;
        if (r.status === 'certa') t.correct++;
        if (r.chosen) t.answered++;
        m.set(k, t);
      }
      return [...m.entries()].map(([k, t]) => ({ key: k, label: labelOf(k), ...t, value: t.total ? (t.correct / t.total) * 100 : null }));
    };
    const order = AREAS.map((a) => a.id as string);
    return {
      area: by((q) => q.area, (k) => (k === '—' ? 'Sem área' : areaLabel(k as never))).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)),
      inst: by((q) => q.institutionId, (k) => inst.get(k)?.shortName ?? k),
    };
  }, [rows, inst]);

  if (sim === undefined || questions === undefined) return null;
  if (!sim) return <Navigate to="/" replace />;
  if (sim.status !== 'finalizado') return <Navigate to={`/simulado/${sim.id}`} replace />;
  const r = sim.result!;
  const score = r.total ? (r.correct / r.total) * 100 : null;
  const shown = rows.filter((x) => (filter === 'todas' ? true : filter === 'erradas' ? x.status === 'errada' : filter === 'branco' ? x.status === 'branco' : x.status === 'certa'));
  const firstWrong = rows.find((x) => x.status === 'errada');

  const redoWrong = async () => {
    setBusy(true);
    const s = await getSettings();
    const wrongIds = rows.filter((x) => x.status === 'errada' || x.status === 'branco').map((x) => x.qid);
    const res = await createSimulado({ kind: 'revisao', count: wrongIds.length, filters: { ...filtersFromSettings(s), institutionIds: [], areas: [], topics: [], difficulties: [], status: 'todas', yearFrom: null, yearTo: null, includeDemo: true }, restrictTo: wrongIds, title: `Refazer erros — ${sim.title}` });
    setBusy(false);
    if (res.simulado) nav(`/simulado/${res.simulado.id}`);
  };

  return (
    <Page title="Resultado" back="/">
      <Card className="mt-2 text-center">
        <div className="text-[13px] text-muted">
          {sim.title} · {fmtDate(sim.dateKey)}
        </div>
        <div className="mt-2 text-[56px] font-semibold leading-none tracking-tight">{fmtPct(score)}</div>
        <div className="mt-2 text-[15px] text-muted">
          {r.correct} de {r.total} questões certas
        </div>
        <div className="mt-5 grid grid-cols-4 gap-2 text-left">
          <Stat label="Acertos" value={r.correct} />
          <Stat label="Erros" value={r.wrong} />
          <Stat label="Em branco" value={r.unanswered} />
          <Stat label="Tempo" value={<span className="text-lg">{fmtDuration(r.elapsedMs)}</span>} sub={r.answered ? `${fmtDuration(r.elapsedMs / r.total)}/questão` : undefined} />
        </div>
        {r.answered > 0 && r.answered < r.total && <p className="mt-3 text-left text-[12px] text-faint">Acerto entre as respondidas: {fmtPct((r.correct / r.answered) * 100)}.</p>}
      </Card>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={!firstWrong} onClick={() => firstWrong && nav(`/simulado/${sim.id}/revisao/${firstWrong.i + 1}?f=erradas`)}>
          Revisar meus erros
        </Button>
        <Button disabled={busy || (r.wrong === 0 && r.unanswered === 0)} onClick={redoWrong}>
          Refazer erradas
        </Button>
      </div>

      {sim.warnings.length > 0 && (
        <Notice className="mt-3">
          <ul className="space-y-0.5 text-[13px]">
            {sim.warnings.map((w) => (
              <li key={w}>• {w}</li>
            ))}
          </ul>
        </Notice>
      )}

      <SectionTitle>Desempenho por área</SectionTitle>
      <ChartFrame title="Aproveitamento por área" subtitle="Acertos sobre o total de questões da área" table={{ columns: ['Área', 'Questões', 'Acertos', 'Aproveitamento'], rows: groups.area.map((g) => [g.label, g.total, g.correct, fmtPct(g.value)]) }}>
        <MeterList rows={groups.area.map((g) => ({ key: g.key, label: g.label, value: g.value, sub: `${g.correct}/${g.total} acertos` }))} />
      </ChartFrame>

      {groups.inst.length > 1 && (
        <>
          <SectionTitle>Desempenho por instituição</SectionTitle>
          <ChartFrame title="Aproveitamento por instituição" table={{ columns: ['Instituição', 'Questões', 'Acertos', 'Aproveitamento'], rows: groups.inst.map((g) => [g.label, g.total, g.correct, fmtPct(g.value)]) }}>
            <MeterList rows={groups.inst.map((g) => ({ key: g.key, label: g.label, value: g.value, sub: `${g.correct}/${g.total} acertos` }))} />
          </ChartFrame>
        </>
      )}

      <SectionTitle>Questões</SectionTitle>
      <Segmented
        size="sm"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'todas', label: `Todas (${rows.length})` },
          { value: 'erradas', label: `Erradas (${r.wrong})` },
          { value: 'branco', label: `Branco (${r.unanswered})` },
          { value: 'certas', label: `Certas (${r.correct})` },
        ]}
      />
      <div className="mt-3">
        <List>
          {shown.map((x) => (
            <Row
              key={x.qid}
              to={`/simulado/${sim.id}/revisao/${x.i + 1}${filter !== 'todas' ? `?f=${filter}` : ''}`}
              right={
                x.status === 'certa' ? (
                  <span className="flex items-center gap-1 text-[13px] font-medium text-ok">
                    <IconCheck size={16} /> Certa
                  </span>
                ) : x.status === 'errada' ? (
                  <span className="flex items-center gap-1 text-[13px] font-medium text-bad">
                    <IconX size={16} /> Errada
                  </span>
                ) : x.status === 'anulada' ? (
                  <Badge tone="warn">Anulada</Badge>
                ) : (
                  <span className="text-[13px] text-faint">Em branco</span>
                )
              }
            >
              <div className="flex items-center gap-2">
                <span className="w-6 text-[13px] font-semibold tabular-nums text-muted">{x.i + 1}</span>
                <div className="min-w-0">
                  <div className="truncate text-[15px]">{x.q ? x.q.topic ?? areaLabel(x.q.area) : 'Questão removida'}</div>
                  <div className="truncate text-[12px] text-faint">
                    {x.q ? `${inst.get(x.q.institutionId)?.shortName ?? ''} ${x.q.year} · ${areaLabel(x.q.area, true)}` : ''}
                    {x.chosen && x.q?.correct && x.status === 'errada' ? ` · marcou ${x.chosen}, gabarito ${x.q.correct}` : ''}
                  </div>
                </div>
              </div>
            </Row>
          ))}
          {shown.length === 0 && <div className="px-4 py-6 text-center text-sm text-muted">Nenhuma questão neste filtro.</div>}
        </List>
      </div>
    </Page>
  );
}

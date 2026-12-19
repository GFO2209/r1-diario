import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { AREAS, areaLabel } from '../domain/catalog';
import { byArea, dailySeries, groupBy, overview, topicRanking } from '../domain/stats';
import type { AreaId } from '../domain/types';
import { addDays, dateKey, fmtDate, fmtDuration, fmtPct } from '../domain/util';
import { Badge, Card, Chip, Empty, List, Page, Row, SectionTitle, Stat } from '../ui/components';
import { AccuracyLine, ChartFrame, MeterList, VolumeColumns } from '../ui/charts';
import { useInstitutionMap } from '../ui/hooks';

type Period = 30 | 90 | 0;

export default function Desempenho() {
  const nav = useNavigate();
  const inst = useInstitutionMap();
  const attempts = useLiveQuery(() => db.attempts.toArray(), []);
  const simulados = useLiveQuery(() => db.simulados.where('status').equals('finalizado').toArray(), []);
  const [period, setPeriod] = useState<Period>(30);
  const [area, setArea] = useState<AreaId | ''>('');
  const today = dateKey();

  const ov = useMemo(() => (attempts && simulados ? overview(attempts, simulados, today) : null), [attempts, simulados, today]);
  // Recorte usado por todos os gráficos abaixo dos filtros
  const slice = useMemo(() => {
    if (!attempts) return [];
    const from = period ? addDays(today, -(period - 1)) : null;
    return attempts.filter((a) => a.correct !== null && (!from || a.dateKey >= from) && (!area || a.area === area));
  }, [attempts, period, area, today]);
  const days = period || Math.min(365, Math.max(30, attempts?.length ? daysSinceFirst(attempts.map((a) => a.dateKey), today) : 30));
  const series = useMemo(() => dailySeries(slice, today, days), [slice, today, days]);
  const areas = useMemo(() => byArea(slice), [slice]);
  const ranking = useMemo(() => topicRanking(slice), [slice]);
  const weak = ranking.filter((t) => t.isWeak);
  const byInst = useMemo(() => groupBy(slice, (a) => a.institutionId, (k) => inst.get(k)?.shortName ?? k).sort((a, b) => b.answered - a.answered), [slice, inst]);
  const sliceAcc = slice.length ? (slice.filter((a) => a.correct).length / slice.length) * 100 : null;

  if (!ov) return null;
  if (ov.totalAnswered === 0)
    return (
      <Page title="Meu desempenho">
        <Empty title="Ainda não há dados">Finalize seu primeiro simulado para acompanhar acertos, evolução por área e pontos fracos.</Empty>
      </Page>
    );

  const acc7 = ov.last7.answered ? (ov.last7.correct / ov.last7.answered) * 100 : null;
  const acc30 = ov.last30.answered ? (ov.last30.correct / ov.last30.answered) * 100 : null;
  const periodLabel = period ? `últimos ${period} dias` : 'todo o período';

  return (
    <Page title="Meu desempenho">
      <Card>
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
          <Stat label="Acerto geral" value={fmtPct(ov.overallAccuracy)} sub={`${ov.totalCorrect.toLocaleString('pt-BR')} de ${ov.totalAnswered.toLocaleString('pt-BR')}`} />
          <Stat label="Questões resolvidas" value={ov.totalAnswered.toLocaleString('pt-BR')} />
          <Stat label="Simulados feitos" value={ov.simuladosDone.toLocaleString('pt-BR')} />
          <Stat label="Média em 7 dias" value={fmtPct(acc7)} sub={`${ov.last7.answered} questões`} />
          <Stat label="Média em 30 dias" value={fmtPct(acc30)} sub={`${ov.last30.answered} questões`} />
          <Stat label="Tempo médio por questão" value={ov.avgTimePerQuestionMs ? fmtDuration(ov.avgTimePerQuestionMs) : '—'} />
        </div>
      </Card>
      <p className="mt-2 px-1 text-[12px] text-faint">Percentuais calculados sobre as questões respondidas (as deixadas em branco não entram).</p>

      {/* Filtros: valem para tudo o que está abaixo */}
      <div className="sticky top-14 z-10 -mx-4 mt-5 bg-bg/95 px-4 py-2 backdrop-blur">
        <div className="flex gap-2 overflow-x-auto">
          {([30, 90, 0] as Period[]).map((p) => (
            <Chip key={p} active={period === p} onClick={() => setPeriod(p)} className="shrink-0">
              {p ? `${p} dias` : 'Tudo'}
            </Chip>
          ))}
          <span className="mx-1 w-px shrink-0 bg-line" />
          <Chip active={!area} onClick={() => setArea('')} className="shrink-0">
            Todas as áreas
          </Chip>
          {AREAS.map((a) => (
            <Chip key={a.id} active={area === a.id} onClick={() => setArea(a.id)} className="shrink-0">
              {a.short}
            </Chip>
          ))}
        </div>
      </div>

      <div className="mt-3 space-y-3">
        <ChartFrame
          title="Evolução do acerto"
          subtitle={`${area ? areaLabel(area) + ' · ' : ''}${periodLabel} · ${fmtPct(sliceAcc)} no recorte`}
          empty={slice.length === 0 ? 'Nenhuma questão respondida neste recorte.' : undefined}
          table={{ columns: ['Dia', 'Questões', 'Acertos', 'Acerto'], rows: series.filter((p) => p.answered).map((p) => [fmtDate(p.dateKey), p.answered, p.correct, fmtPct(p.accuracy)]) }}
        >
          <AccuracyLine points={series} />
        </ChartFrame>

        <ChartFrame
          title="Questões resolvidas por dia"
          subtitle={periodLabel}
          empty={slice.length === 0 ? 'Nenhuma questão respondida neste recorte.' : undefined}
          table={{ columns: ['Dia', 'Questões'], rows: series.filter((p) => p.answered).map((p) => [fmtDate(p.dateKey), p.answered]) }}
        >
          <VolumeColumns points={series} />
        </ChartFrame>

        {!area && (
          <ChartFrame title="Acerto por área" subtitle={periodLabel} table={{ columns: ['Área', 'Questões', 'Acertos', 'Acerto'], rows: areas.map((a) => [a.label, a.answered, a.correct, fmtPct(a.accuracy)]) }}>
            <MeterList
              rows={areas.map((a) => ({
                key: a.key,
                label: a.label,
                value: a.accuracy,
                sub: a.answered ? `${a.answered} questões` : 'sem respostas',
                onClick: a.answered ? () => setArea(a.area) : undefined,
              }))}
            />
          </ChartFrame>
        )}

        {byInst.length > 0 && (
          <ChartFrame title="Acerto por instituição" subtitle={periodLabel} table={{ columns: ['Instituição', 'Questões', 'Acertos', 'Acerto'], rows: byInst.map((g) => [g.label, g.answered, g.correct, fmtPct(g.accuracy)]) }}>
            <MeterList rows={byInst.slice(0, 8).map((g) => ({ key: g.key, label: g.label, value: g.accuracy, sub: `${g.answered} questões` }))} />
          </ChartFrame>
        )}
      </div>

      <SectionTitle>Meus pontos fracos</SectionTitle>
      {weak.length === 0 ? (
        <Empty title={ranking.length ? 'Nenhum ponto fraco claro neste recorte' : 'Poucos dados por assunto'}>
          {ranking.length ? 'Todos os assuntos com pelo menos 3 questões estão com acerto de 60% ou mais.' : 'Responda pelo menos 3 questões de um assunto para ele entrar na análise.'}
        </Empty>
      ) : (
        <List>
          {weak.slice(0, 8).map((t) => (
            <Row
              key={t.key}
              onClick={() => nav(`/simulados/novo?assunto=${encodeURIComponent(t.key)}`)}
              right={
                <span className="text-right">
                  <span className="block text-[15px] font-semibold tabular-nums">{fmtPct(t.accuracy)}</span>
                  <span className="block text-[11px] text-accent">Treinar</span>
                </span>
              }
            >
              <div className="flex items-center gap-2">
                <span className="truncate text-[15px]">{t.label}</span>
                <Badge tone="bad">ponto fraco</Badge>
              </div>
              <div className="text-[12px] text-faint">
                {areaLabel(t.area)} · {t.correct}/{t.answered} acertos
              </div>
            </Row>
          ))}
        </List>
      )}

      <SectionTitle>Assuntos por taxa de erro</SectionTitle>
      {ranking.length === 0 ? (
        <Empty title="Poucos dados por assunto">Os assuntos aparecem aqui depois de pelo menos 3 questões respondidas.</Empty>
      ) : (
        <ChartFrame
          title="Ranking de assuntos"
          subtitle="Do maior para o menor erro (mín. 3 questões)"
          table={{ columns: ['Assunto', 'Área', 'Questões', 'Erros', 'Erro'], rows: ranking.map((t) => [t.label, areaLabel(t.area, true), t.answered, t.answered - t.correct, fmtPct(100 - (t.accuracy ?? 0))]) }}
        >
          <MeterList
            rows={ranking.slice(0, 15).map((t) => ({
              key: t.key,
              label: t.label,
              value: 100 - (t.accuracy ?? 0),
              sub: `${areaLabel(t.area, true)} · ${t.answered - t.correct} erro(s) em ${t.answered}`,
            }))}
          />
          <p className="mt-3 text-[12px] text-faint">A barra mostra a taxa de erro. Ordenado pela estimativa conservadora de acerto (intervalo de Wilson), para não superestimar assuntos com poucas questões.</p>
        </ChartFrame>
      )}

      <SectionTitle>Histórico de simulados</SectionTitle>
      <List>
        {(simulados ?? [])
          .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
          .slice(0, 20)
          .map((s) => (
            <Row key={s.id} to={`/simulado/${s.id}/resultado`} right={<span className="text-[15px] font-semibold tabular-nums">{fmtPct(s.result ? (s.result.correct / s.result.total) * 100 : null)}</span>}>
              <div className="truncate text-[15px]">{s.title}</div>
              <div className="text-[12px] text-faint">
                {fmtDate(s.dateKey)} · {s.result?.correct}/{s.result?.total} · {fmtDuration(s.result?.elapsedMs ?? 0)}
              </div>
            </Row>
          ))}
      </List>
    </Page>
  );
}

function daysSinceFirst(keys: string[], today: string) {
  const first = keys.reduce((m, k) => (k < m ? k : m), today);
  const ms = new Date(today).getTime() - new Date(first).getTime();
  return Math.round(ms / 86400000) + 1;
}

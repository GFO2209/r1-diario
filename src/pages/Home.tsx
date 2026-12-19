import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { ensureTodayDaily, saveSettings, type CreateResult } from '../data/repo';
import { areaLabel } from '../domain/catalog';
import { isDue } from '../domain/srs';
import { byArea, dailySeries, estimateMinutes, overview, topicRanking } from '../domain/stats';
import { dateKey, fmtDate, fmtPct } from '../domain/util';
import { Badge, Button, Card, Empty, List, Notice, Page, Progress, Row, SectionTitle, Stat } from '../ui/components';
import { AccuracyLine, ChartFrame, MeterList } from '../ui/charts';
import { IconClock, IconPlay, IconRight } from '../ui/icons';
import { useSettings } from '../ui/hooks';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia!' : h < 18 ? 'Boa tarde!' : 'Boa noite!';
}

export default function Home() {
  const nav = useNavigate();
  const settings = useSettings();
  const [gen, setGen] = useState<CreateResult | null>(null);
  const today = dateKey();
  const questionsCount = useLiveQuery(() => db.questions.where('status').equals('publicada').count(), []);

  // (Re)gera o simulado do dia quando necessário — inclusive depois que questões forem importadas
  useEffect(() => {
    if (!settings?.onboarded) return;
    ensureTodayDaily().then(setGen);
  }, [settings?.onboarded, settings?.updatedAt, questionsCount]);

  const daily = useLiveQuery(
    () => db.simulados.where('dateKey').equals(today).filter((s) => s.kind === 'diario').sortBy('createdAt').then((l) => l[l.length - 1]),
    [today, gen],
  );
  const attempts = useLiveQuery(() => db.attempts.toArray(), []);
  const simulados = useLiveQuery(() => db.simulados.orderBy('createdAt').reverse().toArray(), []);
  const reviewsDue = useLiveQuery(async () => (await db.reviews.where('status').equals('pendente').toArray()).filter((r) => isDue(r, today)).length, [today]);

  const ov = useMemo(() => (attempts && simulados ? overview(attempts, simulados, today) : null), [attempts, simulados, today]);
  const series = useMemo(() => (attempts ? dailySeries(attempts, today, 30) : []), [attempts, today]);
  const areas = useMemo(() => (attempts ? byArea(attempts).filter((a) => settings?.areas.includes(a.area) ?? true) : []), [attempts, settings?.areas]);
  const weak = useMemo(() => (attempts ? topicRanking(attempts).filter((t) => t.isWeak).slice(0, 3) : []), [attempts]);

  if (!settings) return null;
  const answered = daily ? Object.values(daily.answers).filter(Boolean).length : 0;
  const minutes = daily ? estimateMinutes(daily.questionIds.length, ov?.avgTimePerQuestionMs ?? null, ov?.totalAnswered ?? 0) : 0;
  const history = (simulados ?? []).filter((s) => s.status === 'finalizado').slice(0, 5);

  return (
    <Page>
      <div className="pt-safe">
        <div className="pb-2 pt-8">
          <p className="text-[15px] text-muted">{greeting()}</p>
          <h1 className="text-[28px] font-semibold tracking-tight">Vamos estudar?</h1>
        </div>
      </div>

      {/* Simulado de hoje */}
      <Card className="mt-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[13px] font-medium text-muted">Simulado de hoje · {fmtDate(today)}</div>
            {daily ? (
              <div className="mt-1 text-xl font-semibold">{daily.questionIds.length} questões</div>
            ) : (
              <div className="mt-1 text-xl font-semibold">Sem simulado hoje</div>
            )}
          </div>
          {daily && daily.status !== 'finalizado' && (
            <span className="flex items-center gap-1 text-[13px] text-muted">
              <IconClock size={16} /> ~{minutes} min
            </span>
          )}
        </div>

        {daily && daily.status === 'em_andamento' && (
          <>
            {answered > 0 && (
              <div className="mt-3">
                <Progress value={answered / daily.questionIds.length} />
                <div className="mt-1 text-[12px] text-faint">
                  {answered} de {daily.questionIds.length} respondidas
                </div>
              </div>
            )}
            <Button block size="lg" className="mt-4" onClick={() => nav(`/simulado/${daily.id}`)}>
              <IconPlay size={18} /> {answered > 0 ? 'Continuar simulado' : 'Iniciar simulado'}
            </Button>
          </>
        )}

        {daily && daily.status === 'finalizado' && daily.result && (
          <>
            <div className="mt-2 flex items-center gap-2">
              <Badge tone="ok">Concluído</Badge>
              <span className="text-[14px] text-muted">
                {daily.result.correct}/{daily.result.total} acertos · {fmtPct((daily.result.correct / daily.result.total) * 100)}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => nav(`/simulado/${daily.id}/resultado`)}>
                Ver resultado
              </Button>
              <Button onClick={() => nav('/simulados/novo')}>Mais questões</Button>
            </div>
          </>
        )}

        {daily && daily.warnings.length > 0 && daily.status !== 'finalizado' && (
          <ul className="mt-3 space-y-1 text-[12px] text-muted">
            {daily.warnings.slice(0, 3).map((w) => (
              <li key={w}>• {w}</li>
            ))}
          </ul>
        )}

        {!daily && gen && (
          <div className="mt-3 space-y-3">
            <Notice tone="warn">
              <p className="font-medium">Não há questões disponíveis para montar o simulado com as suas configurações.</p>
              {gen.selection.gaps.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {gen.selection.gaps.slice(0, 6).map((g) => (
                    <li key={g}>• {g}</li>
                  ))}
                </ul>
              )}
            </Notice>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => nav('/admin')}>
                Importar provas
              </Button>
              {!settings.includeDemo ? (
                <Button onClick={() => saveSettings({ includeDemo: true })}>Usar demonstração</Button>
              ) : (
                <Button onClick={() => nav('/perfil')}>Ajustar filtros</Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {!!reviewsDue && (
        <Link to="/questoes?aba=revisao" className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-surface px-4 py-3 hover:bg-surface-2">
          <span className="text-[15px]">
            <span className="font-semibold">{reviewsDue}</span> {reviewsDue === 1 ? 'questão errada vence' : 'questões erradas vencem'} revisão hoje
          </span>
          <IconRight size={18} className="text-faint" />
        </Link>
      )}

      {/* Desempenho recente */}
      <SectionTitle action={<Link to="/desempenho" className="text-[13px] text-accent">Ver tudo</Link>}>Desempenho recente</SectionTitle>
      {ov && ov.totalAnswered > 0 ? (
        <>
          <Card>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4">
              <Stat label="Último simulado" value={fmtPct(ov.lastSimulado?.score ?? null)} sub={ov.lastSimulado ? `${ov.lastSimulado.correct}/${ov.lastSimulado.total} · ${fmtDate(ov.lastSimulado.dateKey)}` : undefined} />
              <Stat label="Média dos últimos 7 dias" value={fmtPct(ov.last7.answered ? (ov.last7.correct / ov.last7.answered) * 100 : null)} sub={`${ov.last7.answered} questões`} />
              <Stat label="Questões resolvidas" value={ov.totalAnswered.toLocaleString('pt-BR')} />
              <Stat label="Simulados feitos" value={ov.simuladosDone.toLocaleString('pt-BR')} />
            </div>
          </Card>

          <div className="mt-3">
            <ChartFrame
              title="Acerto nos últimos 30 dias"
              subtitle="Percentual de acertos por dia"
              empty={series.every((p) => p.answered === 0) ? 'Nenhuma questão respondida nos últimos 30 dias.' : undefined}
              table={{ columns: ['Dia', 'Questões', 'Acertos', 'Acerto'], rows: series.filter((p) => p.answered).map((p) => [fmtDate(p.dateKey), p.answered, p.correct, fmtPct(p.accuracy)]) }}
            >
              <AccuracyLine points={series} />
            </ChartFrame>
          </div>

          <div className="mt-3">
            <ChartFrame
              title="Acerto por área"
              table={{ columns: ['Área', 'Questões', 'Acertos', 'Acerto'], rows: areas.map((a) => [a.label, a.answered, a.correct, fmtPct(a.accuracy)]) }}
            >
              <MeterList rows={areas.map((a) => ({ key: a.key, label: a.label, value: a.accuracy, sub: a.answered ? `${a.answered} questões` : 'sem respostas ainda' }))} />
            </ChartFrame>
          </div>

          {weak.length > 0 && (
            <>
              <SectionTitle>Onde você mais erra</SectionTitle>
              <List>
                {weak.map((t) => (
                  <Row key={t.key} to={`/simulados/novo?assunto=${encodeURIComponent(t.key)}`} right={<span className="text-[14px] font-semibold tabular-nums">{fmtPct(t.accuracy)}</span>}>
                    <div className="truncate text-[15px]">{t.label}</div>
                    <div className="text-[12px] text-faint">
                      {areaLabel(t.area)} · {t.answered} questões
                    </div>
                  </Row>
                ))}
              </List>
            </>
          )}
        </>
      ) : (
        <Empty title="Seu desempenho aparece aqui">Finalize o primeiro simulado para ver acertos, evolução e pontos fracos.</Empty>
      )}

      {history.length > 0 && (
        <>
          <SectionTitle action={<Link to="/simulados" className="text-[13px] text-accent">Histórico</Link>}>Últimos simulados</SectionTitle>
          <List>
            {history.map((s) => (
              <Row key={s.id} to={`/simulado/${s.id}/resultado`} right={<span className="text-[14px] font-semibold tabular-nums">{fmtPct(s.result ? (s.result.correct / s.result.total) * 100 : null)}</span>}>
                <div className="truncate text-[15px]">{s.title}</div>
                <div className="text-[12px] text-faint">
                  {fmtDate(s.dateKey)} · {s.result?.correct}/{s.result?.total} acertos
                </div>
              </Row>
            ))}
          </List>
        </>
      )}
    </Page>
  );
}

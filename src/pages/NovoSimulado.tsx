import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { createSimulado, filtersFromSettings } from '../data/repo';
import { AREAS, DIFFICULTY_LABEL, TOPICS } from '../domain/catalog';
import { buildHistory, matchesFilters } from '../domain/selection';
import type { Difficulty, GenerationFilters, SimuladoKind } from '../domain/types';
import { Button, Chip, inputCls, Notice, NumberInput, Page, SectionTitle, Segmented, Toggle } from '../ui/components';
import { useInstitutionMap, useSettings } from '../ui/hooks';
import { YearRange } from '../ui/settingsWidgets';

const COUNTS = [10, 20, 30, 50, 100];

export default function NovoSimulado() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const settings = useSettings();
  const inst = useInstitutionMap();
  const tipo = (sp.get('tipo') as SimuladoKind | null) ?? 'personalizado';
  const kind: SimuladoKind = tipo === 'erros' ? 'erros' : 'personalizado';
  const [f, setF] = useState<GenerationFilters | null>(null);
  const [count, setCount] = useState<number>(20);
  const [customCount, setCustomCount] = useState(false);
  const [topicQuery, setTopicQuery] = useState('');
  const [result, setResult] = useState<{ gaps: string[]; warnings: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings || f) return;
    const assunto = sp.get('assunto');
    const base = filtersFromSettings(settings);
    setF({ ...base, topics: assunto ? [assunto] : [], areas: assunto ? [] : base.areas });
    setCount(kind === 'erros' ? Math.min(settings.dailyCount, 20) : settings.dailyCount);
  }, [settings, f, sp, kind]);

  const data = useLiveQuery(async () => {
    const [qs, attempts, reviews] = await Promise.all([db.questions.where('status').equals('publicada').toArray(), db.attempts.toArray(), db.reviews.toArray()]);
    return { qs, history: buildHistory(attempts), reviews: new Map(reviews.map((r) => [r.questionId, r])) };
  }, []);

  const available = useMemo(() => {
    if (!f || !data) return null;
    return data.qs.filter((q) => {
      if (!matchesFilters(q, f)) return false;
      if (kind === 'erros') return data.reviews.get(q.id)?.status === 'pendente';
      const h = data.history.get(q.id);
      if (f.status === 'ineditas') return !h;
      if (f.status === 'resolvidas') return !!h;
      if (f.status === 'erradas') return !!h?.everWrong || (data.reviews.get(q.id)?.wrongCount ?? 0) > 0;
      return true;
    }).length;
  }, [f, data, kind]);

  const instWithQuestions = useMemo(() => {
    const ids = new Set((data?.qs ?? []).filter((q) => q.origin !== 'demonstracao').map((q) => q.institutionId));
    for (const id of settings?.institutionIds ?? []) ids.add(id);
    return [...ids].map((id) => inst.get(id)).filter((x): x is NonNullable<typeof x> => !!x && x.id !== 'demo').sort((a, b) => a.shortName.localeCompare(b.shortName));
  }, [data, settings?.institutionIds, inst]);

  if (!f || !settings) return null;
  const set = (p: Partial<GenerationFilters>) => {
    setResult(null);
    setF({ ...f, ...p });
  };
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const topicChoices = (f.areas.length ? f.areas : AREAS.map((a) => a.id)).flatMap((a) => TOPICS[a]);
  const extraTopics = f.topics.filter((t) => !topicChoices.includes(t));
  const filteredTopics = [...extraTopics, ...topicChoices].filter((t) => !topicQuery || t.toLowerCase().includes(topicQuery.toLowerCase()));
  const yearsInvalid = f.yearFrom !== null && f.yearTo !== null && f.yearFrom > f.yearTo;

  const generate = async () => {
    setBusy(true);
    const res = await createSimulado({ kind, count, filters: f, title: kind === 'erros' ? 'Revisão dos meus erros' : undefined });
    setBusy(false);
    if (res.simulado) nav(`/simulado/${res.simulado.id}`, { replace: true });
    else setResult({ gaps: res.selection.gaps, warnings: res.selection.warnings });
  };

  return (
    <Page title={kind === 'erros' ? 'Revisar meus erros' : 'Novo simulado'} back="/simulados">
      {kind === 'erros' && <p className="mt-1 text-[14px] text-muted">Questões do seu caderno de erros, priorizando as revisões vencidas e as que você mais erra.</p>}

      <SectionTitle>Quantidade de questões</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {COUNTS.map((c) => (
          <Chip
            key={c}
            active={!customCount && count === c}
            onClick={() => {
              setCustomCount(false);
              setCount(c);
            }}
          >
            {c}
          </Chip>
        ))}
        <Chip active={customCount} onClick={() => setCustomCount(true)}>
          Outra
        </Chip>
      </div>
      {customCount && (
        <div className="mt-2 w-40">
          <NumberInput value={count} min={1} max={300} onChange={(n) => setCount(n ?? 1)} aria-label="Quantidade" />
        </div>
      )}

      <SectionTitle action={<button className="text-[13px] text-accent" onClick={() => set({ institutionIds: [] })}>Todas</button>}>Instituições</SectionTitle>
      {instWithQuestions.length === 0 ? (
        <p className="text-[14px] text-muted">Nenhuma instituição com questões cadastradas.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {instWithQuestions.map((i) => (
            <Chip key={i.id} active={f.institutionIds.includes(i.id)} onClick={() => set({ institutionIds: toggle(f.institutionIds, i.id) })}>
              {i.shortName}
            </Chip>
          ))}
        </div>
      )}
      <p className="mt-1 text-[12px] text-faint">{f.institutionIds.length === 0 ? 'Nenhuma marcada = todas as instituições.' : `${f.institutionIds.length} marcada(s).`}</p>

      <SectionTitle>Áreas</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {AREAS.map((a) => (
          <Chip key={a.id} active={f.areas.includes(a.id)} onClick={() => set({ areas: toggle(f.areas, a.id) })}>
            {a.label}
          </Chip>
        ))}
      </div>
      <p className="mt-1 text-[12px] text-faint">Nenhuma marcada = todas as áreas. A distribuição segue o seu perfil.</p>

      <SectionTitle action={f.topics.length > 0 && <button className="text-[13px] text-accent" onClick={() => set({ topics: [] })}>Limpar</button>}>Assuntos</SectionTitle>
      <input className={inputCls} placeholder="Buscar assunto" value={topicQuery} onChange={(e) => setTopicQuery(e.target.value)} />
      <div className="mt-2 flex max-h-48 flex-wrap gap-2 overflow-y-auto">
        {filteredTopics.map((t) => (
          <Chip key={t} active={f.topics.includes(t)} onClick={() => set({ topics: toggle(f.topics, t) })}>
            {t}
          </Chip>
        ))}
      </div>

      <SectionTitle>Período</SectionTitle>
      <YearRange from={f.yearFrom} to={f.yearTo} onChange={(a, b) => set({ yearFrom: a, yearTo: b })} />
      {yearsInvalid && <Notice tone="bad" className="mt-2">O ano inicial é maior que o final.</Notice>}

      <SectionTitle>Dificuldade</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map((d) => (
          <Chip key={d} active={f.difficulties.includes(d)} onClick={() => set({ difficulties: toggle(f.difficulties, d) })}>
            {DIFFICULTY_LABEL[d]}
          </Chip>
        ))}
      </div>
      <p className="mt-1 text-[12px] text-faint">Questões sem dificuldade cadastrada ficam de fora quando algum nível é marcado.</p>

      {kind !== 'erros' && (
        <>
          <SectionTitle>Situação</SectionTitle>
          <Segmented
            size="sm"
            value={f.status}
            onChange={(v) => set({ status: v })}
            options={[
              { value: 'todas', label: 'Todas' },
              { value: 'ineditas', label: 'Não resolvidas' },
              { value: 'resolvidas', label: 'Resolvidas' },
              { value: 'erradas', label: 'Já errei' },
            ]}
          />
        </>
      )}

      <div className="mt-4">
        <Toggle checked={f.includeDemo} onChange={(v) => set({ includeDemo: v })} label="Incluir questões de demonstração" hint="Questões autorais, não oficiais, sempre identificadas." />
      </div>

      <div className="pb-safe sticky bottom-16 mt-6 bg-bg pb-3 pt-2">
        <p className="mb-1.5 text-[13px] font-medium text-muted" aria-live="polite">
          {available === null ? 'Calculando…' : `${available} questão(ões) atendem aos filtros`}
        </p>
        <Button block size="lg" disabled={busy || !available || count < 1 || yearsInvalid} onClick={generate}>
          {busy ? 'Montando…' : `Gerar simulado com ${Math.min(count, available ?? count)} questões`}
        </Button>
        {available === 0 && <p className="mt-2 text-[13px] text-muted">Nenhuma questão atende a esses filtros. Amplie as instituições, áreas, período ou assuntos.</p>}
        {result && (
          <Notice tone="warn" className="mt-2">
            {[...result.gaps, ...result.warnings].map((g) => (
              <div key={g}>• {g}</div>
            ))}
          </Notice>
        )}
      </div>
    </Page>
  );
}

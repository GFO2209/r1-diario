import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, enqueue } from '../data/db';
import { AREAS, REGION_ORDER } from '../domain/catalog';
import { autoDistribution, distributionSum } from '../domain/quotas';
import type { AreaId, Institution, Region } from '../domain/types';
import { Badge, Button, Chip, Field, inputCls, Notice, NumberInput, Segmented, Sheet } from './components';
import { IconCheck, IconPlus } from './icons';

const KIND_LABEL: Record<Institution['kind'], string> = {
  instituicao: 'Instituição',
  processo_unificado: 'Processo unificado',
  exame_nacional: 'Exame nacional',
};

/** Contagem de questões publicadas por instituição (para avisar quando não há questões). */
export function useQuestionCountByInstitution() {
  return useLiveQuery(async () => {
    const map = new Map<string, number>();
    await db.questions
      .where('status')
      .equals('publicada')
      .each((q) => map.set(q.institutionId, (map.get(q.institutionId) ?? 0) + 1));
    return map;
  }, []);
}

export function InstitutionPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const list = useLiveQuery(() => db.institutions.toArray(), []);
  const counts = useQuestionCountByInstitution();
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const l = (list ?? []).filter((i) => i.id !== 'demo');
    const term = q.trim().toLowerCase();
    const filtered = term ? l.filter((i) => `${i.shortName} ${i.name} ${i.uf ?? ''}`.toLowerCase().includes(term)) : l;
    const byRegion = new Map<Region, Institution[]>();
    for (const i of filtered) byRegion.set(i.region, [...(byRegion.get(i.region) ?? []), i]);
    return REGION_ORDER.filter((r) => byRegion.has(r)).map((r) => ({
      region: r,
      items: byRegion.get(r)!.sort((a, b) => (a.uf ?? '').localeCompare(b.uf ?? '') || a.shortName.localeCompare(b.shortName)),
    }));
  }, [list, q]);
  const sel = new Set(value);
  const toggle = (id: string) => onChange(sel.has(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div>
      <input className={inputCls} placeholder="Buscar instituição ou estado" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar instituição" />
      <div className="mt-2 flex items-center justify-between text-[13px] text-muted">
        <span>{value.length} selecionada(s)</span>
        <span className="flex gap-3">
          <button className="text-accent" onClick={() => onChange((list ?? []).filter((i) => i.id !== 'demo').map((i) => i.id))}>
            Todas
          </button>
          <button className="text-accent" onClick={() => onChange([])}>
            Limpar
          </button>
        </span>
      </div>
      {groups.map((g) => (
        <div key={g.region} className="mt-4">
          <h3 className="mb-2 text-[13px] font-semibold text-muted">{g.region}</h3>
          <div className="space-y-1.5">
            {g.items.map((i) => {
              const n = counts?.get(i.id) ?? 0;
              const on = sel.has(i.id);
              return (
                <button
                  key={i.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(i.id)}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${on ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-surface-2'}`}
                >
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${on ? 'border-accent bg-accent text-accent-ink' : 'border-line'}`}>{on && <IconCheck size={14} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{i.shortName}</span>
                      {i.uf && <span className="text-[12px] text-faint">{i.uf}</span>}
                      {i.kind !== 'instituicao' && <Badge>{KIND_LABEL[i.kind]}</Badge>}
                      {i.custom && <Badge>adicionada</Badge>}
                    </span>
                    <span className="block truncate text-[13px] text-muted">{i.name}</span>
                  </span>
                  <span className={`shrink-0 text-[12px] tabular-nums ${n ? 'text-muted' : 'text-faint'}`}>{n ? `${n} q.` : 'sem questões'}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <Button variant="secondary" className="mt-4" block onClick={() => setAdding(true)}>
        <IconPlus size={18} /> Adicionar instituição ou processo
      </Button>
      <p className="mt-2 text-[12px] text-faint">
        Instituição (quem oferece as vagas) é diferente da banca (quem aplica a prova). A banca é registrada em cada prova importada, pois pode mudar a cada ano.
      </p>
      <AddInstitutionSheet
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(id) => {
          onChange([...value, id]);
          setAdding(false);
        }}
      />
    </div>
  );
}

function AddInstitutionSheet({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  const [name, setName] = useState('');
  const [shortName, setShort] = useState('');
  const [uf, setUf] = useState('');
  const [region, setRegion] = useState<Region>('Sudeste');
  const [kind, setKind] = useState<Institution['kind']>('instituicao');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim() || !shortName.trim()) return setErr('Informe o nome e a sigla.');
    const id = `custom-${shortName.trim().toLowerCase().normalize('NFD').replace(/[^\w]+/g, '-')}`;
    if (await db.institutions.get(id)) return setErr('Já existe uma instituição com essa sigla.');
    const inst: Institution = { id, name: name.trim(), shortName: shortName.trim(), uf: uf.trim().toUpperCase() || null, region, kind, custom: true, note: null };
    await db.institutions.put(inst);
    await enqueue('catalog:institutions', id, inst);
    setName('');
    setShort('');
    setUf('');
    setErr(null);
    onAdded(id);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Nova instituição ou processo">
      <div className="space-y-3">
        <Field label="Nome completo">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Hospital do Servidor Público Municipal" />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <Field label="Sigla">
              <input className={inputCls} value={shortName} onChange={(e) => setShort(e.target.value)} placeholder="Ex.: HSPM" />
            </Field>
          </div>
          <Field label="UF">
            <input className={inputCls} value={uf} maxLength={2} onChange={(e) => setUf(e.target.value)} placeholder="SP" />
          </Field>
        </div>
        <Field label="Região">
          <select className={inputCls} value={region} onChange={(e) => setRegion(e.target.value as Region)}>
            {REGION_ORDER.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <Field label="Tipo">
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as Institution['kind'])}>
            {Object.entries(KIND_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        {err && <Notice tone="bad">{err}</Notice>}
        <Button block onClick={save}>
          Adicionar
        </Button>
      </div>
    </Sheet>
  );
}

export const DAILY_OPTIONS = [10, 15, 20, 30, 40, 50];

export function DailyCountPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const custom = !DAILY_OPTIONS.includes(value);
  const [showCustom, setShowCustom] = useState(custom);
  return (
    <div>
      <div className="grid grid-cols-4 gap-2">
        {DAILY_OPTIONS.map((n) => (
          <Chip
            key={n}
            active={!showCustom && value === n}
            className="justify-center"
            onClick={() => {
              setShowCustom(false);
              onChange(n);
            }}
          >
            {n}
          </Chip>
        ))}
        <Chip active={showCustom} className="col-span-2 justify-center" onClick={() => setShowCustom(true)}>
          Personalizado
        </Chip>
      </div>
      {showCustom && (
        <div className="mt-3">
          <Field label="Quantidade de questões por dia (1 a 200)">
            <NumberInput value={value} min={1} max={200} onChange={(n) => onChange(n ?? 1)} aria-label="Quantidade personalizada" />
          </Field>
        </div>
      )}
    </div>
  );
}

export function AreaDistributionEditor({
  areas,
  mode,
  distribution,
  onChange,
  dailyCount,
}: {
  areas: AreaId[];
  mode: 'auto' | 'custom';
  distribution: Record<AreaId, number>;
  dailyCount?: number;
  onChange: (v: { areas: AreaId[]; mode: 'auto' | 'custom'; distribution: Record<AreaId, number> }) => void;
}) {
  const sum = distributionSum(distribution, areas);
  const set = (patch: Partial<{ areas: AreaId[]; mode: 'auto' | 'custom'; distribution: Record<AreaId, number> }>) => {
    const next = { areas, mode, distribution, ...patch };
    if (next.mode === 'auto') next.distribution = autoDistribution(next.areas);
    onChange(next);
  };
  const toggleArea = (id: AreaId) => {
    const nextAreas = areas.includes(id) ? areas.filter((a) => a !== id) : AREAS.map((a) => a.id).filter((a) => a === id || areas.includes(a));
    if (nextAreas.length === 0) return;
    const dist = { ...distribution };
    if (!nextAreas.includes(id)) dist[id] = 0;
    set({ areas: nextAreas, distribution: mode === 'auto' ? autoDistribution(nextAreas) : dist });
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {AREAS.map((a) => (
          <Chip key={a.id} active={areas.includes(a.id)} onClick={() => toggleArea(a.id)}>
            {areas.includes(a.id) && <IconCheck size={14} />} {a.label}
          </Chip>
        ))}
      </div>
      <div className="mt-4">
        <Segmented
          value={mode}
          onChange={(m) => set({ mode: m, distribution: m === 'auto' ? autoDistribution(areas) : distribution })}
          options={[
            { value: 'auto', label: 'Equilibrada (automática)' },
            { value: 'custom', label: 'Personalizada' },
          ]}
        />
      </div>
      <div className="mt-3 space-y-2">
        {areas.map((id) => {
          const label = AREAS.find((a) => a.id === id)!.label;
          const v = distribution[id] ?? 0;
          return (
            <div key={id} className="flex items-center gap-3">
              <span className="flex-1 text-[15px]">{label}</span>
              {dailyCount ? <span className="text-[12px] text-faint tabular-nums">≈ {Math.round(((v || 0) / 100) * dailyCount)} q.</span> : null}
              {mode === 'custom' ? (
                <div className="flex w-24 items-center gap-1">
                  <NumberInput
                    value={v}
                    max={100}
                    className="text-right"
                    aria-label={`Percentual de ${label}`}
                    onChange={(n) => set({ distribution: { ...distribution, [id]: n ?? 0 } })}
                  />
                  <span className="text-muted">%</span>
                </div>
              ) : (
                <span className="w-24 text-right tabular-nums text-muted">{v}%</span>
              )}
            </div>
          );
        })}
      </div>
      {mode === 'custom' && (
        <div className="mt-3 flex items-center justify-between">
          <span className={`text-sm font-medium tabular-nums ${sum === 100 ? 'text-ok' : 'text-bad'}`}>Total: {sum}%{sum !== 100 && ' (precisa somar 100%)'}</span>
          <button className="text-sm text-accent" onClick={() => set({ distribution: autoDistribution(areas) })}>
            Distribuir igualmente
          </button>
        </div>
      )}
    </div>
  );
}

export function YearRange({ from, to, onChange }: { from: number | null; to: number | null; onChange: (from: number | null, to: number | null) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="De (ano)">
        <NumberInput value={from} max={2100} placeholder="Qualquer" onChange={(n) => onChange(n, to)} aria-label="Ano inicial" />
      </Field>
      <Field label="Até (ano)">
        <NumberInput value={to} max={2100} placeholder="Qualquer" onChange={(n) => onChange(from, n)} aria-label="Ano final" />
      </Field>
    </div>
  );
}

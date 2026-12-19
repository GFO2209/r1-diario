import type { AreaId } from './types';

/** Distribui `total` em inteiros proporcionais aos pesos (método dos maiores restos). */
export function largestRemainder<K extends string>(total: number, weights: Partial<Record<K, number>>): Record<K, number> {
  const keys = (Object.keys(weights) as K[]).filter((k) => (weights[k] ?? 0) > 0);
  const out = {} as Record<K, number>;
  if (total <= 0 || keys.length === 0) {
    for (const k of keys) out[k] = 0;
    return out;
  }
  const sum = keys.reduce((s, k) => s + (weights[k] ?? 0), 0);
  const raw = keys.map((k) => ({ k, exact: (total * (weights[k] ?? 0)) / sum }));
  let assigned = 0;
  for (const r of raw) {
    out[r.k] = Math.floor(r.exact);
    assigned += out[r.k];
  }
  // Ordem estável: maior resto primeiro; empate decidido pela ordem original
  const rest = raw
    .map((r, i) => ({ ...r, rem: r.exact - Math.floor(r.exact), i }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let i = 0; assigned < total; i++, assigned++) out[rest[i % rest.length].k] += 1;
  return out;
}

export interface QuotaResult {
  quotas: Partial<Record<AreaId, number>>;
  shortfalls: { area: AreaId; requested: number; available: number }[];
  total: number;
}

/**
 * Calcula quantas questões cada área recebe, respeitando a disponibilidade.
 * Quando uma área não tem questões suficientes, as vagas restantes são redistribuídas
 * para as demais áreas, proporcionalmente aos seus pesos.
 */
export function allocateQuotas(
  total: number,
  weights: Partial<Record<AreaId, number>>,
  available: Partial<Record<AreaId, number>>,
): QuotaResult {
  const areas = (Object.keys(weights) as AreaId[]).filter((a) => (weights[a] ?? 0) > 0);
  const capacity = areas.reduce((s, a) => s + (available[a] ?? 0), 0);
  const target = Math.min(total, capacity);
  const ideal = largestRemainder(total, Object.fromEntries(areas.map((a) => [a, weights[a] ?? 0])) as Partial<Record<AreaId, number>>);
  const quotas: Partial<Record<AreaId, number>> = {};
  const shortfalls: QuotaResult['shortfalls'] = [];
  let excess = 0;
  for (const a of areas) {
    const want = ideal[a] ?? 0;
    const avail = available[a] ?? 0;
    if (want > avail) {
      shortfalls.push({ area: a, requested: want, available: avail });
      quotas[a] = avail;
      excess += want - avail;
    } else {
      quotas[a] = want;
    }
  }
  // Corrige caso total > capacidade
  excess = Math.min(excess, target - areas.reduce((s, a) => s + (quotas[a] ?? 0), 0));
  let guard = 0;
  while (excess > 0 && guard++ < 50) {
    const open = areas.filter((a) => (quotas[a] ?? 0) < (available[a] ?? 0));
    if (open.length === 0) break;
    const extra = largestRemainder(excess, Object.fromEntries(open.map((a) => [a, weights[a] ?? 0])) as Partial<Record<AreaId, number>>);
    let moved = 0;
    for (const a of open) {
      const room = (available[a] ?? 0) - (quotas[a] ?? 0);
      const add = Math.min(room, extra[a] ?? 0);
      quotas[a] = (quotas[a] ?? 0) + add;
      moved += add;
    }
    if (moved === 0) {
      // Pesos arredondaram para zero: distribui uma a uma
      for (const a of open) {
        if (excess - moved <= 0) break;
        quotas[a] = (quotas[a] ?? 0) + 1;
        moved++;
      }
    }
    excess -= moved;
  }
  return { quotas, shortfalls, total: areas.reduce((s, a) => s + (quotas[a] ?? 0), 0) };
}

/** Distribuição automática e equilibrada entre as áreas selecionadas (soma 100). */
export function autoDistribution(areas: AreaId[]): Record<AreaId, number> {
  const base = { clinica: 0, cirurgia: 0, go: 0, pediatria: 0, preventiva: 0 } as Record<AreaId, number>;
  if (areas.length === 0) return base;
  const parts = largestRemainder(100, Object.fromEntries(areas.map((a) => [a, 1])) as Record<AreaId, number>);
  return { ...base, ...parts };
}

export function distributionSum(d: Partial<Record<AreaId, number>>, areas: AreaId[]): number {
  return areas.reduce((s, a) => s + (Number(d[a]) || 0), 0);
}

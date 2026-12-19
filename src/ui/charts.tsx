/**
 * Gráficos em SVG puro, sem bibliotecas: uma série por gráfico, marcas finas, grade discreta,
 * tooltip por cruz (linha) ou por barra (colunas), e sempre uma visão em tabela equivalente.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DayPoint } from '../domain/stats';
import { fmtDate, fmtPct } from '../domain/util';
import { cx } from './components';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface TableSpec {
  columns: string[];
  rows: (string | number)[][];
}

/** Moldura do gráfico: título, subtítulo e alternância para a visão em tabela. */
export function ChartFrame({ title, subtitle, table, children, empty }: { title: ReactNode; subtitle?: ReactNode; table: TableSpec; children: ReactNode; empty?: ReactNode }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <figure className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <figcaption className="min-w-0">
          <div className="text-[15px] font-semibold">{title}</div>
          {subtitle && <div className="text-[13px] text-muted">{subtitle}</div>}
        </figcaption>
        {!empty && (
          <button className="shrink-0 text-[13px] text-accent" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
            {showTable ? 'Ver gráfico' : 'Ver tabela'}
          </button>
        )}
      </div>
      {empty ? (
        <div className="py-6 text-center text-sm text-muted">{empty}</div>
      ) : showTable ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="sticky top-0 bg-surface text-muted">
              <tr>
                {table.columns.map((c) => (
                  <th key={c} className="py-1.5 pr-3 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-line">
                  {r.map((c, j) => (
                    <td key={j} className="py-1.5 pr-3">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </figure>
  );
}

const PAD = { top: 12, right: 44, bottom: 24, left: 42 };

function Tooltip({ x, w, children }: { x: number; w: number; children: ReactNode }) {
  const tw = 132;
  const left = Math.max(0, Math.min(w - tw, x - tw / 2));
  return (
    <div className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] shadow-md" style={{ left, width: tw }}>
      {children}
    </div>
  );
}

/** Taxa de acerto diária (0–100%) nos últimos N dias. Dias sem respostas ficam sem ponto. */
export function AccuracyLine({ points, height = 160 }: { points: DayPoint[]; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const iw = Math.max(0, w - PAD.left - PAD.right);
  const ih = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.top + ih - (v / 100) * ih;
  const data = points.map((p, i) => ({ ...p, i })).filter((p) => p.accuracy !== null);
  const path = data.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.accuracy!).toFixed(1)}`).join('');
  const last = data[data.length - 1];
  const showDots = data.length <= 15;
  const ticks = [0, 50, 100];
  const xLabels = n ? [0, Math.floor((n - 1) / 2), n - 1] : [];

  const pick = (clientX: number) => {
    const el = ref.current;
    if (!el || n === 0) return;
    const rx = clientX - el.getBoundingClientRect().left - PAD.left;
    setHover(Math.max(0, Math.min(n - 1, Math.round((rx / Math.max(1, iw)) * (n - 1)))));
  };
  const hp = hover !== null ? points[hover] : null;

  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      {w > 0 && (
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={`Taxa de acerto diária nos últimos ${n} dias${last ? `; último valor ${fmtPct(last.accuracy)}` : ''}`}
          tabIndex={0}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1));
            if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
          }}
          className="outline-none"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {t}%
              </text>
            </g>
          ))}
          {xLabels.map((i, k) => (
            <text key={i} x={x(i)} y={height - 6} fontSize={11} fill="var(--muted)" textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}>
              {fmtDate(points[i].dateKey)}
            </text>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + ih} stroke="var(--axis)" strokeWidth={1} />}
          <path d={path} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {(showDots ? data : last ? [last] : []).map((p) => (
            <circle key={p.i} cx={x(p.i)} cy={y(p.accuracy!)} r={4} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
          ))}
          {hp && hp.accuracy !== null && <circle cx={x(hover!)} cy={y(hp.accuracy)} r={5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />}
          {last && (
            <text x={x(last.i) + 8} y={y(last.accuracy!)} dy="0.32em" fontSize={12} fontWeight={600} fill="var(--ink)">
              {fmtPct(last.accuracy)}
            </text>
          )}
        </svg>
      )}
      {hp && (
        <Tooltip x={x(hover!)} w={w}>
          <div className="text-[14px] font-semibold text-ink">{hp.accuracy === null ? 'Sem respostas' : fmtPct(hp.accuracy)}</div>
          <div className="text-muted">
            {fmtDate(hp.dateKey)}
            {hp.answered ? ` · ${hp.answered} questões` : ''}
          </div>
        </Tooltip>
      )}
    </div>
  );
}

function niceMax(v: number) {
  if (v <= 5) return 5;
  if (v <= 10) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Questões respondidas por dia (colunas finas, uma série). */
export function VolumeColumns({ points, height = 140 }: { points: DayPoint[]; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const pad = { ...PAD, right: 12 };
  const iw = Math.max(0, w - pad.left - pad.right);
  const ih = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(1, ...points.map((p) => p.answered)));
  const band = n ? iw / n : 0;
  const bw = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => pad.top + ih - (v / max) * ih;
  const xLabels = n ? [0, Math.floor((n - 1) / 2), n - 1] : [];
  const hp = hover !== null ? points[hover] : null;
  const r = Math.min(4, bw / 2);
  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`Questões respondidas por dia nos últimos ${n} dias`} onPointerLeave={() => setHover(null)}>
          {[0, max / 2, max].map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={pad.left + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {Number.isInteger(t) ? t : t.toFixed(1).replace('.', ',')}
              </text>
            </g>
          ))}
          {points.map((p, i) => {
            const cxp = pad.left + band * i + band / 2;
            const h = (p.answered / max) * ih;
            const top = pad.top + ih - h;
            const x0 = cxp - bw / 2;
            const d =
              h <= 0
                ? ''
                : h < r
                  ? `M${x0},${pad.top + ih}h${bw}v${-h}h${-bw}z`
                  : `M${x0},${pad.top + ih}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${pad.top + ih}z`;
            return (
              <g key={p.dateKey}>
                {d && <path d={d} fill="var(--series-1)" opacity={hover === null || hover === i ? 1 : 0.55} />}
                <rect
                  x={pad.left + band * i}
                  y={pad.top}
                  width={band}
                  height={ih}
                  fill="transparent"
                  tabIndex={-1}
                  onPointerEnter={() => setHover(i)}
                  onPointerDown={() => setHover(i)}
                />
              </g>
            );
          })}
          {xLabels.map((i, k) => (
            <text key={i} x={pad.left + band * i + band / 2} y={height - 6} fontSize={11} fill="var(--muted)" textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}>
              {fmtDate(points[i].dateKey)}
            </text>
          ))}
        </svg>
      )}
      {hp && (
        <Tooltip x={pad.left + band * hover! + band / 2} w={w}>
          <div className="text-[14px] font-semibold text-ink">{hp.answered} questões</div>
          <div className="text-muted">
            {fmtDate(hp.dateKey)}
            {hp.answered ? ` · ${fmtPct(hp.accuracy)} de acerto` : ''}
          </div>
        </Tooltip>
      )}
    </div>
  );
}

export interface MeterRow {
  key: string;
  label: ReactNode;
  value: number | null; // 0–100
  sub?: ReactNode;
  badge?: ReactNode;
  onClick?: () => void;
}

/** Lista de medidores: nome, barra (sobre trilho do mesmo tom) e o número. */
export function MeterList({ rows }: { rows: MeterRow[] }) {
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const Inner = (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-[14px]">
                {r.label} {r.badge}
              </span>
              <span className="shrink-0 text-[14px] font-semibold tabular-nums">{fmtPct(r.value)}</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-series-track" aria-hidden="true">
              <div className="h-full rounded-full bg-series-1" style={{ width: `${Math.max(0, Math.min(100, r.value ?? 0))}%` }} />
            </div>
            {r.sub && <div className="mt-1 text-[12px] text-faint">{r.sub}</div>}
          </>
        );
        return (
          <li key={r.key}>
            {r.onClick ? (
              <button type="button" onClick={r.onClick} className="w-full rounded-lg text-left hover:opacity-80">
                {Inner}
              </button>
            ) : (
              Inner
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Pequena mudança de valor com direção (para cima é bom). */
export function Delta({ value, suffix = ' p.p.' }: { value: number | null; suffix?: string }) {
  if (value === null || Number.isNaN(value) || Math.abs(value) < 0.05) return null;
  const up = value > 0;
  return (
    <span className={cx('text-[12px] font-medium', up ? 'text-ok' : 'text-bad')}>
      {up ? '▲' : '▼'} {Math.abs(value).toFixed(1).replace('.', ',')}
      {suffix}
    </span>
  );
}

export function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

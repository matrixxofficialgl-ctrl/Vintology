"use client";

import { useId, useMemo, useRef, useState } from "react";

/**
 * Small dependency-free SVG charts for dashboards.
 * Single series → no legend; the card title names it. Series colour is a gold
 * step validated at ≥3:1 on the white card surface (#a47f37). Text uses ink
 * tokens, never the series colour. Every chart ships a hover/focus readout and
 * a table view so no value is gated behind hover.
 */
const SERIES = "#a47f37";
const GRID = "#ece6db";
const AXIS_TEXT = "#8a857c";

export type Point = { label: string; value: number };

const compact = (n: number) => (Math.abs(n) >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : Math.abs(n) >= 10_000 ? `${+(n / 1000).toFixed(1)}K` : Math.round(n).toLocaleString("en-US"));

/**
 * Value formats by name. Server pages pass the name: functions can't cross
 * the server → client boundary.
 */
const FORMATS = {
  compact,
  count: (n: number) => Math.round(n).toLocaleString("en-US"),
  rs: (n: number) => `Rs ${Math.round(n).toLocaleString("en-US")}`,
  rsCompact: (n: number) => `Rs ${compact(n)}`,
} as const;
export type ValueFormat = keyof typeof FORMATS;

function niceMax(max: number) {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  const n = max / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

function TableView({ data, valueLabel, format }: { data: Point[]; valueLabel: string; format: (n: number) => string }) {
  return (
    <details className="mt-2 text-[12px] text-ink-3">
      <summary className="cursor-pointer select-none hover:text-ink">Show data table</summary>
      <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-paper-2">
            <tr><th className="px-3 py-1.5 font-medium">Date</th><th className="px-3 py-1.5 text-right font-medium">{valueLabel}</th></tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label} className="border-t border-line"><td className="px-3 py-1">{d.label}</td><td className="px-3 py-1 text-right tabular-nums">{format(d.value)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const W = 640;
const H = 220;
const PAD = { l: 44, r: 56, t: 14, b: 26 };

/** Line + 10% area wash, crosshair tooltip, end-value label. */
export function TrendChart({ data, valueLabel, valueFormat = "compact", ariaLabel }: { data: Point[]; valueLabel: string; valueFormat?: ValueFormat; ariaLabel: string }) {
  const format = FORMATS[valueFormat];
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gid = useId();
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const path = useMemo(() => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(""), [data, max]); // eslint-disable-line react-hooks/exhaustive-deps
  const area = data.length ? `${path}L${x(data.length - 1)},${PAD.t + ih}L${x(0)},${PAD.t + ih}Z` : "";
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const last = data[data.length - 1];
  const every = Math.max(1, Math.ceil(data.length / 6));

  function move(clientX: number) {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || !data.length) return;
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.round(((px - PAD.l) / iw) * (data.length - 1));
    setHover(Math.min(data.length - 1, Math.max(0, i)));
  }

  return (
    <div>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-none"
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          onPointerMove={(e) => move(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(data.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? data.length) - 1));
            if (e.key === "ArrowRight") setHover((h) => Math.min(data.length - 1, (h ?? -1) + 1));
          }}
        >
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={SERIES} stopOpacity="0.12" />
              <stop offset="1" stopColor={SERIES} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT} className="tabular-nums">{compact(t)}</text>
            </g>
          ))}
          {data.map((d, i) => (i % every === 0 || i === data.length - 1 ? <text key={d.label} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill={AXIS_TEXT}>{d.label}</text> : null))}
          <path d={area} fill={`url(#${gid})`} />
          <path d={path} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {last && (
            <>
              <circle cx={x(data.length - 1)} cy={y(last.value)} r={4} fill={SERIES} stroke="#fff" strokeWidth={2} />
              {/* right-aligned over the point so long amounts can't run off the chart */}
              <text x={W - 2} y={Math.max(12, y(last.value) - 10)} textAnchor="end" fontSize={12} fontWeight={600} fill="#2a2825" stroke="#fff" strokeWidth={3} paintOrder="stroke">{format(last.value)}</text>
            </>
          )}
          {hover !== null && data[hover] && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ih} stroke="#57534c" strokeWidth={1} />
              <circle cx={x(hover)} cy={y(data[hover].value)} r={4.5} fill={SERIES} stroke="#fff" strokeWidth={2} />
            </>
          )}
        </svg>
        {hover !== null && data[hover] && (
          <div
            className="pointer-events-none absolute top-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[12px] shadow-sm"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > data.length / 2 ? "-105%" : "5%"})` }}
            role="status"
          >
            <p className="font-semibold text-ink">{format(data[hover].value)}</p>
            <p className="text-ink-4">{valueLabel} · {data[hover].label}</p>
          </div>
        )}
      </div>
      <TableView data={data} valueLabel={valueLabel} format={format} />
    </div>
  );
}

/** Columns from one baseline: ≤24px, 4px rounded tops, 2px surface gap, per-bar hover. */
export function ColumnChart({ data, valueLabel, valueFormat = "compact", ariaLabel }: { data: Point[]; valueLabel: string; valueFormat?: ValueFormat; ariaLabel: string }) {
  const format = FORMATS[valueFormat];
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const iw = W - PAD.l - 16;
  const ih = H - PAD.t - PAD.b;
  const band = data.length ? iw / data.length : iw;
  const bw = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const every = Math.max(1, Math.ceil(data.length / 6));
  const peak = data.reduce((m, d, i) => (d.value > (data[m]?.value ?? -1) ? i : m), 0);

  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel} onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={W - 16} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT}>{compact(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = PAD.l + band * i + band / 2;
            const top = y(d.value);
            const h = PAD.t + ih - top;
            const r = Math.min(4, bw / 2, h);
            return (
              <g key={d.label}>
                {h > 0 && (
                  <path
                    d={`M${cx - bw / 2},${PAD.t + ih}V${top + r}Q${cx - bw / 2},${top} ${cx - bw / 2 + r},${top}H${cx + bw / 2 - r}Q${cx + bw / 2},${top} ${cx + bw / 2},${top + r}V${PAD.t + ih}Z`}
                    fill={SERIES}
                    opacity={hover === null || hover === i ? 1 : 0.45}
                  />
                )}
                {/* hit target: full band height, larger than the mark */}
                <rect x={PAD.l + band * i} y={PAD.t} width={band} height={ih} fill="transparent" tabIndex={0} aria-label={`${d.label}: ${format(d.value)} ${valueLabel}`} onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
                {(i % every === 0 || i === data.length - 1) && <text x={cx} y={H - 6} textAnchor="middle" fontSize={11} fill={AXIS_TEXT}>{d.label}</text>}
                {i === peak && d.value > 0 && hover === null && <text x={cx} y={top - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#2a2825">{format(d.value)}</text>}
              </g>
            );
          })}
        </svg>
        {hover !== null && data[hover] && (
          <div className="pointer-events-none absolute top-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[12px] shadow-sm" style={{ left: `${((PAD.l + band * hover + band / 2) / W) * 100}%`, transform: `translateX(${hover > data.length / 2 ? "-105%" : "5%"})` }} role="status">
            <p className="font-semibold text-ink">{format(data[hover].value)}</p>
            <p className="text-ink-4">{valueLabel} · {data[hover].label}</p>
          </div>
        )}
      </div>
      <TableView data={data} valueLabel={valueLabel} format={format} />
    </div>
  );
}

/** Ranked horizontal bars with the value at the tip (one number per bar). */
export function BarList({ items, valueFormat = "compact" }: { items: { label: string; value: number; href?: string }[]; valueFormat?: ValueFormat }) {
  const format = FORMATS[valueFormat];
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="text-sm text-ink-4">No data yet.</p>;
  return (
    <ul className="space-y-3">
      {items.map((it) => (
        <li key={it.label} title={`${it.label}: ${format(it.value)}`}>
          <p className="mb-1 truncate text-[13px] text-ink-2">{it.href ? <a href={it.href} className="hover:underline">{it.label}</a> : it.label}</p>
          <div className="flex items-center gap-2">
            <div className="h-3 flex-1">
              <div className="h-3 rounded-r-[4px]" style={{ width: `${Math.max(1, (it.value / max) * 100)}%`, background: SERIES }} />
            </div>
            <span className="w-16 shrink-0 text-right text-[12px] font-semibold tabular-nums text-ink-2">{format(it.value)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

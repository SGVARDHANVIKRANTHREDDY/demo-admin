import React, { useState } from 'react';
import type { MonthlyMetric, ProjectStatus } from '../../types/buildx';

export function ApprovalBarChart({ data }: { data: MonthlyMetric[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = 60;
  const chartHeight = 190;
  const chartWidth = 540;
  const padLeft = 34;
  const padRight = 12;
  const padTop = 12;
  const padBottom = 26;
  const innerH = chartHeight - padTop - padBottom;
  const innerW = chartWidth - padLeft - padRight;
  const groupW = innerW / data.length;

  const yTicks = [0, 15, 30, 45, 60];

  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--bx-accent)]" />
          Approved
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
          Pending
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
          Rejected
        </span>
      </div>

      <svg
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
        className="h-52 w-full overflow-visible"
        role="img"
        aria-label="Monthly project approval bar chart"
      >
        {yTicks.map((tick) => {
          const y = padTop + innerH - (tick / maxVal) * innerH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={chartWidth - padRight}
                y2={y}
                stroke="#E2E8F0"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono tabular-nums"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const gx = padLeft + idx * groupW;
          const barW = Math.min(13, groupW * 0.22);
          const centerX = gx + groupW / 2;

          const hApp = (d.approved / maxVal) * innerH;
          const hPen = (d.pending / maxVal) * innerH;
          const hRej = (d.rejected / maxVal) * innerH;

          return (
            <g
              key={d.month}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              {hoveredIdx === idx && (
                <rect
                  x={gx + 4}
                  y={padTop}
                  width={groupW - 8}
                  height={innerH}
                  rx={6}
                  fill="#F1F5F9"
                />
              )}
              <rect
                x={centerX - barW * 1.65}
                y={padTop + innerH - hApp}
                width={barW}
                height={Math.max(2, hApp)}
                rx={3}
                fill="var(--bx-accent)"
              />
              <rect
                x={centerX - barW * 0.5}
                y={padTop + innerH - hPen}
                width={barW}
                height={Math.max(2, hPen)}
                rx={3}
                fill="#F59E0B"
              />
              <rect
                x={centerX + barW * 0.65}
                y={padTop + innerH - hRej}
                width={barW}
                height={Math.max(2, hRej)}
                rx={3}
                fill="#CBD5E1"
              />
              <text
                x={centerX}
                y={chartHeight - 6}
                textAnchor="middle"
                className="fill-slate-500 text-[11px]"
              >
                {d.month}
              </text>
            </g>
          );
        })}
      </svg>

      {hoveredIdx !== null && data[hoveredIdx] && (
        <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 tabular-nums">
          <span className="font-semibold">{data[hoveredIdx].month} 2026</span>
          <span>
            Approved: <strong>{data[hoveredIdx].approved}</strong> · Pending:{' '}
            <strong>{data[hoveredIdx].pending}</strong> · Rejected:{' '}
            <strong>{data[hoveredIdx].rejected}</strong>
          </span>
        </div>
      )}
    </div>
  );
}

const PIPELINE_COLORS: { status: ProjectStatus; color: string }[] = [
  { status: 'Approved', color: '#10B981' },
  { status: 'Under Review', color: 'var(--bx-accent)' },
  { status: 'Pending', color: '#F59E0B' },
  { status: 'Revision Required', color: '#F97316' },
  { status: 'Rejected', color: '#94A3B8' },
];

export function PipelineDonutChart({
  pipeline,
}: {
  pipeline: Record<ProjectStatus, number>;
}) {
  const [hoveredStatus, setHoveredStatus] = useState<ProjectStatus | null>(null);
  const total = Object.values(pipeline).reduce((acc, v) => acc + v, 0);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;
  const segments = PIPELINE_COLORS.map((item) => {
    const count = pipeline[item.status] ?? 0;
    const fraction = total > 0 ? count / total : 0;
    const length = fraction * circumference;
    const dashOffset = -offset;
    offset += length;
    const percent = total > 0 ? Math.round(fraction * 100) : 0;
    return { ...item, count, length, dashOffset, percent };
  });

  const activeSegment = segments.find((s) => s.status === hoveredStatus);

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative flex h-44 w-44 items-center justify-center">
        <svg
          viewBox="0 0 160 160"
          className="h-44 w-44 -rotate-90"
          role="img"
          aria-label="Current pipeline donut chart"
        >
          <circle cx="80" cy="80" r={radius} fill="none" stroke="#F1F5F9" strokeWidth="18" />
          {segments.map((seg) =>
            seg.count > 0 ? (
              <circle
                key={seg.status}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={hoveredStatus === seg.status ? 21 : 18}
                strokeDasharray={`${seg.length} ${circumference}`}
                strokeDashoffset={seg.dashOffset}
                onMouseEnter={() => setHoveredStatus(seg.status)}
                onMouseLeave={() => setHoveredStatus(null)}
                className="cursor-pointer transition-all duration-150"
              />
            ) : null,
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
            {activeSegment ? activeSegment.count : total}
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            {activeSegment ? activeSegment.status : 'in cycle'}
          </span>
        </div>
      </div>

      <ul className="w-full space-y-2 text-xs">
        {segments.map((seg) => (
          <li
            key={seg.status}
            onMouseEnter={() => setHoveredStatus(seg.status)}
            onMouseLeave={() => setHoveredStatus(null)}
            className={`flex items-center justify-between rounded-md px-1.5 py-0.5 transition-colors ${
              hoveredStatus === seg.status ? 'bg-slate-100 text-slate-900' : 'text-slate-600'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: seg.color }}
              />
              <span>{seg.status}</span>
            </span>
            <span className="font-medium text-slate-900 tabular-nums">
              {seg.count}{' '}
              <span className="text-[11px] font-normal text-slate-400">({seg.percent}%)</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RegistrationsAreaChart({ data }: { data: MonthlyMetric[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = 1000;
  const chartW = 540;
  const chartH = 190;
  const padL = 40;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const points = data.map((d, i) => {
    const x = padL + (i / Math.max(1, data.length - 1)) * innerW;
    const y = padT + innerH - (d.registrations / maxVal) * innerH;
    return { x, y, ...d };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const yTicks = [0, 250, 500, 750, 1000];

  return (
    <div>
      <svg
        viewBox={`0 0 ${chartW} ${chartH}`}
        className="h-52 w-full overflow-visible"
        role="img"
        aria-label="Student registrations per month"
      >
        <defs>
          <linearGradient id="bxRegFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--bx-accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--bx-accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {yTicks.map((t) => {
          const y = padT + innerH - (t / maxVal) * innerH;
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={chartW - padR}
                y2={y}
                stroke="#E2E8F0"
                strokeDasharray={t === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono tabular-nums"
              >
                {t}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#bxRegFill)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--bx-accent)"
          strokeWidth="2.25"
          strokeLinejoin="round"
        />

        {points.map((pt, idx) => (
          <g
            key={pt.month}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            className="cursor-pointer"
          >
            <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
            <circle
              cx={pt.x}
              cy={pt.y}
              r={hoveredIdx === idx ? 5.5 : 3.5}
              fill="#ffffff"
              stroke="var(--bx-accent)"
              strokeWidth="2"
            />
            <text
              x={pt.x}
              y={chartH - 6}
              textAnchor="middle"
              className="fill-slate-500 text-[11px]"
            >
              {pt.month}
            </text>
          </g>
        ))}
      </svg>

      {hoveredIdx !== null && points[hoveredIdx] && (
        <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 tabular-nums">
          <span className="font-semibold">{points[hoveredIdx].month} 2026</span>
          <span>
            New accounts: <strong>{points[hoveredIdx].registrations}</strong>
          </span>
        </div>
      )}
    </div>
  );
}


import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, type TooltipContentProps, XAxis, YAxis } from 'recharts';
import type { DashboardOverview, TrendPoint } from '../../shared/types';
import { Card, CardHeader } from './ui/Card';
import { SegmentedControl } from './ui/Fields';

type Range = keyof DashboardOverview['removalTrend'];
type SeriesKey = 'removed' | 'requested' | 'relisted';

/** Hues checked for color-blind separation and contrast on the card surface. */
const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: 'removed', label: 'Removed', color: '#10b981' },
  { key: 'requested', label: 'Requested', color: '#7c5cff' },
  { key: 'relisted', label: 'Re-listed', color: '#f43f5e' },
];
const RANGES: { value: Range; label: string }[] = [
  { value: 'weekly', label: '8 Weeks' },
  { value: 'daily', label: '30 Days' },
];
const VIEWS = [
  { value: 'chart', label: 'Chart' },
  { value: 'table', label: 'Table' },
] as const;

const periodLabel = (point: TrendPoint, range: Range) => (range === 'weekly' ? `Week of ${point.label}` : point.label);

function TrendTooltip({ active, payload, range }: Pick<TooltipContentProps, 'active' | 'payload'> & { range: Range }) {
  const point = payload?.[0]?.payload as TrendPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border border-line-strong bg-hover px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 text-faint">{periodLabel(point, range)}</p>
      {SERIES.map(({ key, label, color }) => (
        <p key={key} className="flex items-center gap-2 leading-5">
          <span className="h-0.5 w-3 rounded-full" style={{ background: color }} />
          <span className="flex-1 pr-4 text-muted">{label}</span>
          <span className="font-semibold tabular-nums">{point[key]}</span>
        </p>
      ))}
    </div>
  );
}

function TrendTable({ points, range }: { points: TrendPoint[]; range: Range }) {
  return (
    <div tabIndex={0} className="h-60 overflow-y-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-card text-left text-faint">
          <tr>
            <th className="py-1.5 font-medium">Period</th>
            {SERIES.map(({ key, label }) => (
              <th key={key} className="py-1.5 text-right font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.date} className="border-t border-line">
              <td className="py-1.5 text-muted">{periodLabel(point, range)}</td>
              {SERIES.map(({ key }) => (
                <td key={key} className="py-1.5 text-right tabular-nums">
                  {point[key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RemovalTimeline({ trend, className }: { trend: DashboardOverview['removalTrend']; className?: string }) {
  const [range, setRange] = useState<Range>('weekly');
  const [view, setView] = useState<(typeof VIEWS)[number]['value']>('chart');
  const points = trend[range];

  return (
    <Card className={className}>
      <CardHeader
        title="Removal progress"
        subtitle={range === 'weekly' ? 'Events per week' : 'Events per day'}
        action={
          <div className="flex gap-2">
            <SegmentedControl label="View as" value={view} options={VIEWS} onChange={setView} />
            <SegmentedControl label="Time range" value={range} options={RANGES} onChange={setRange} />
          </div>
        }
      />
      {view === 'table' ? (
        <TrendTable points={points} range={range} />
      ) : (
        <>
          <ul className="mb-2 flex gap-4 text-xs text-muted">
            {SERIES.map(({ key, label, color }) => (
              <li key={key} className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded-full" style={{ background: color }} />
                {label}
              </li>
            ))}
          </ul>
          <div className="h-53">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="rgb(255 255 255 / 0.06)" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: 'rgb(255 255 255 / 0.1)' }}
                  tick={{ fill: '#7d8398', fontSize: 11 }}
                  minTickGap={28}
                  tickMargin={8}
                />
                <YAxis
                  allowDecimals={false}
                  width={28}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#7d8398', fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ stroke: 'rgb(255 255 255 / 0.25)', strokeWidth: 1 }}
                  isAnimationActive={false}
                  content={({ active, payload }) => <TrendTooltip active={active} payload={payload} range={range} />}
                />
                {SERIES.map(({ key, label, color }) => (
                  <Area
                    key={key}
                    type="linear"
                    dataKey={key}
                    name={label}
                    stroke={color}
                    strokeWidth={2}
                    fill={color}
                    fillOpacity={0.1}
                    dot={false}
                    activeDot={{ r: 4, fill: color, stroke: '#151822', strokeWidth: 2 }}
                    animationDuration={500}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Card>
  );
}

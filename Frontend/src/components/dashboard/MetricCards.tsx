import type { Dashboard } from '@agentry/shared';
import { Check, Clock, type LucideIcon, MessageSquare, Send } from 'lucide-react';
import { smoothPath } from '../../lib/chart';

const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const RING = 2 * Math.PI * 22;

/** Shape only: the exact numbers per day are in the chart below. */
function Sparkline({ values }: { values: number[] }) {
  const top = Math.max(1, ...values);
  const points = values.map((v, i): [number, number] => [(i * 100) / (values.length - 1), 40 - (v / top) * 36]);
  const line = smoothPath(points);
  return (
    <svg className="metric-visual spark" viewBox="0 0 100 44" aria-hidden="true">
      <path className="area" d={`${line}L100,44L0,44Z`} />
      <path className="line" d={line} />
      <circle cx="100" cy={points.at(-1)?.[1]} r="3.5" />
    </svg>
  );
}

function Ring({ part, whole }: { part: number; whole: number }) {
  return (
    <svg className="metric-visual ring" viewBox="0 0 54 54" aria-hidden="true">
      <circle className="track" cx="27" cy="27" r="22" />
      {part > 0 && (
        <circle className="line" cx="27" cy="27" r="22" strokeDasharray={`${(part / whole) * RING} ${RING}`} />
      )}
    </svg>
  );
}

export default function MetricCards({ data }: { data: Dashboard }) {
  const { daily, funnel } = data;
  const series = (key: 'sent' | 'replies' | 'conversions') => daily.map((d) => d[key]);
  const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);
  const people = funnel.contacted === 1 ? 'streamer' : 'streamers';

  const cards: { label: string; value: number; note: string; icon: LucideIcon; tone: string; values?: number[] }[] = [
    {
      label: 'Messages sent',
      value: sum(series('sent')),
      note: `to ${funnel.contacted} ${people}`,
      icon: Send,
      tone: 'ink',
      values: series('sent'),
    },
    {
      label: 'Replies',
      value: sum(series('replies')),
      note: `${share(funnel.replied, funnel.contacted)}% of streamers replied`,
      icon: MessageSquare,
      tone: 'accent',
      values: series('replies'),
    },
    {
      label: 'Conversions',
      value: sum(series('conversions')),
      note: `${share(funnel.converted, funnel.contacted)}% of those contacted`,
      icon: Check,
      tone: 'success',
      values: series('conversions'),
    },
    {
      label: 'Waiting for a reply',
      value: data.pending,
      note: `of ${data.started} started so far`,
      icon: Clock,
      tone: 'info',
    },
  ];

  return (
    <dl className="metric-cards">
      {cards.map(({ label, value, note, icon: Icon, tone, values }) => (
        <div key={label} className={`panel metric-card metric-${tone}`}>
          <dt>
            <span className="metric-icon">
              <Icon size={18} aria-hidden />
            </span>
            {label}
          </dt>
          <dd className="metric-value">{value.toLocaleString('en')}</dd>
          <dd className="note">{note}</dd>
          <dd className="metric-figure">
            {values ? <Sparkline values={values} /> : <Ring part={value} whole={data.started} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

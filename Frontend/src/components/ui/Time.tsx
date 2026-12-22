const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });
const full = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

const exact = new Intl.DateTimeFormat('sv', { dateStyle: 'short', timeStyle: 'medium' });

/** Local time as 2026-01-31 14:05:09, for logs. */
export const exactTime = (iso: string) => exact.format(new Date(iso));

export const fullTime = (iso: string) => full.format(new Date(iso));

const clock = new Intl.DateTimeFormat('en', { timeStyle: 'short' });
export const clockTime = (iso: string) => clock.format(new Date(iso));

const thisYear = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' });
const otherYear = new Intl.DateTimeFormat('en', { dateStyle: 'long' });

/** "Today", "Yesterday", "Monday, December 21", or the full date in another year. */
export function dayName(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return (date.getFullYear() === now.getFullYear() ? thisYear : otherYear).format(date);
}

export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (minutes === 0) return 'just now';
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour');
  return relative.format(Math.round(hours / 24), 'day');
}

/** "3 days ago", with the exact time on hover. */
export default function Time({ value, empty = 'Never' }: { value: string | null; empty?: string }) {
  if (!value) return <span className="muted">{empty}</span>;
  return (
    <time dateTime={value} title={full.format(new Date(value))}>
      {timeAgo(value)}
    </time>
  );
}

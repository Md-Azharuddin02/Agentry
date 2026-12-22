import { Circle, CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

export const toneIcons = {
  neutral: Circle,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
  info: Info,
};
export type Tone = keyof typeof toneIcons;

/** Tone shows in the icon's shape as well as its colour. */
export default function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  const Icon = toneIcons[tone];
  return (
    <span className="badge">
      <Icon size={12} aria-hidden className={`tone-${tone}`} />
      {children}
    </span>
  );
}

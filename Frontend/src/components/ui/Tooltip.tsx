import { cloneElement, type ReactElement, useId, useRef } from 'react';
import { place } from './place';

type Trigger = ReactElement<{ 'aria-label'?: string; 'aria-describedby'?: string }>;

/** Shows on hover and keyboard focus; Escape hides it. The child must be focusable. */
export default function Tooltip({ label, children }: { label: string; children: Trigger }) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);

  const show = () => {
    if (!tip.current || !anchor.current) return;
    tip.current.showPopover();
    place(tip.current, anchor.current);
  };
  const hide = () => tip.current?.hidePopover();

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only listens to its focusable child
    <span
      ref={anchor}
      className="tooltip-anchor"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
    >
      {/* An icon button already named by the same text would be read twice. */}
      {children.props['aria-label'] === label ? children : cloneElement(children, { 'aria-describedby': id })}
      <span ref={tip} id={id} role="tooltip" popover="manual" className="tooltip">
        {label}
      </span>
    </span>
  );
}

import { ChevronDown, type LucideIcon } from 'lucide-react';
import { type KeyboardEvent, useId, useRef } from 'react';
import Button from './Button';
import { place } from './place';

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

interface DropdownProps {
  label: string;
  items: MenuItem[];
  /** Show only this icon on the trigger; `label` becomes its accessible name. */
  icon?: LucideIcon;
  variant?: 'secondary' | 'ghost';
  size?: 'md' | 'sm';
}

export default function Dropdown({ label, items, icon, variant, size }: DropdownProps) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const position = () => {
    if (menu.current && trigger.current) place(menu.current, trigger.current);
  };

  const focusItem = (offset: number, from?: Element | null) => {
    const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? [])];
    const start = buttons.indexOf(from as HTMLButtonElement);
    buttons.at((start + offset) % buttons.length)?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') focusItem(1, document.activeElement);
    else if (e.key === 'ArrowUp') focusItem(-1, document.activeElement);
    else if (e.key === 'Home') focusItem(1);
    else if (e.key === 'End') focusItem(0);
    else if (e.key === 'Tab') return menu.current?.hidePopover();
    else return;
    e.preventDefault();
  };

  return (
    <>
      <Button
        ref={trigger}
        variant={variant}
        size={size}
        icon={icon}
        popoverTarget={id}
        aria-haspopup="menu"
        aria-label={icon ? label : undefined}
      >
        {!icon && (
          <>
            {label}
            <ChevronDown size={16} aria-hidden />
          </>
        )}
      </Button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="menu"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        // Before opening for the first paint, then again once the size is known.
        onBeforeToggle={position}
        onToggle={(e) => {
          if (e.newState !== 'open') return;
          position();
          focusItem(1);
          // The menu is fixed to the viewport, so it would drift away from its trigger.
          window.addEventListener('scroll', () => menu.current?.hidePopover(), { capture: true, once: true });
        }}
      >
        {items.map(({ label: text, icon: Icon, onSelect, danger, disabled }) => (
          <button
            key={text}
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={disabled}
            className={danger ? 'danger' : undefined}
            onClick={() => {
              menu.current?.hidePopover();
              onSelect();
            }}
          >
            {Icon && <Icon size={16} aria-hidden />}
            {text}
          </button>
        ))}
      </div>
    </>
  );
}

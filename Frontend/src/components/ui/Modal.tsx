import { X } from 'lucide-react';
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import Button from './Button';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Blocks closing while a request is running. */
  busy?: boolean;
  placement?: 'center' | 'left';
}

/** Render it only while open. Native <dialog> traps focus, handles Escape and returns focus on close. */
export default function Modal({ title, onClose, children, footer, busy = false, placement = 'center' }: ModalProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      className={`modal modal-${placement}`}
      onCancel={(e) => {
        // React also passes on the Escape of a dialog opened from inside this one.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (!busy) onClose();
      }}
      // Browsers may force-close on a repeated Escape; keep React's state in step.
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
    >
      <div className="modal-head">
        <h2 id={id}>{title}</h2>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
      {/* Last in the DOM so the first field or the Cancel button gets the initial focus. */}
      <div className="modal-close">
        <Button variant="ghost" size="sm" icon={X} aria-label="Close" disabled={busy} onClick={onClose} />
      </div>
    </dialog>
  );
}

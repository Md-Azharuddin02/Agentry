import { CircleAlert, type LucideIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import Button from './Button';
import Modal from './Modal';

interface ConfirmDialogProps {
  title: string;
  /** Say what will happen and whether it can be undone. */
  children: ReactNode;
  /** Name the action ("Delete campaign"), not "OK". */
  confirmLabel: string;
  icon: LucideIcon;
  /** "primary" for a big step that isn't destructive, such as launching. */
  variant?: 'danger' | 'primary';
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}

/** For actions worth a second look. Stays open and shows the message if onConfirm fails. */
export default function ConfirmDialog({
  title,
  children,
  confirmLabel,
  icon,
  variant = 'danger',
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const confirm = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant={variant} icon={icon} loading={busy} onClick={confirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div>{children}</div>
      {error && (
        <p role="alert" className="inline-error">
          <CircleAlert size={16} aria-hidden />
          {error}
        </p>
      )}
    </Modal>
  );
}

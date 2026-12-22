import { CircleAlert } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { errorMessage } from '../../lib/useApi';
import Button from './Button';
import Modal from './Modal';

interface FormDialogProps {
  title: string;
  submitLabel: string;
  /** Return false to stay open, e.g. when a field is invalid. Errors thrown here are shown in the dialog. */
  // biome-ignore lint/suspicious/noConfusingVoidType: most handlers return nothing
  onSubmit: () => Promise<false | void>;
  onClose: () => void;
  children: ReactNode;
}

/** A form in a modal: submit on Enter, busy state, and server errors shown next to the fields. */
export default function FormDialog({ title, submitLabel, onSubmit, onClose, children }: FormDialogProps) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      if ((await onSubmit()) !== false) return onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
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
          <Button type="submit" form={id} variant="primary" loading={busy}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={id} className="form" onSubmit={submit} noValidate>
        {children}
        {error && (
          <p role="alert" className="inline-error">
            <CircleAlert size={16} aria-hidden />
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

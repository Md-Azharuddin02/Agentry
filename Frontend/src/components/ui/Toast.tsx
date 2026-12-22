import { X } from 'lucide-react';
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { toneIcons } from './Badge';
import Button from './Button';

type ToastTone = 'success' | 'error' | 'info';
type ShowToast = (message: string, tone?: ToastTone) => void;

const ToastContext = createContext<ShowToast>(() => {});
export const useToast = () => useContext(ToastContext);

/** Errors stay until dismissed; everything else leaves after 6 seconds. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; message: string; tone: ToastTone }[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback<ShowToast>(
    (message, tone = 'success') => {
      const id = nextId.current++;
      setToasts((list) => [...list, { id, message, tone }]);
      if (tone !== 'error') setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );

  return (
    <ToastContext value={show}>
      {children}
      {/* Always mounted: screen readers only announce changes inside an existing live region. */}
      <div className="toasts" role="log" aria-label="Notifications" aria-live="polite">
        {toasts.map(({ id, message, tone }) => {
          const Icon = toneIcons[tone];
          return (
            <div key={id} className="toast">
              <Icon size={16} aria-hidden className={`tone-${tone}`} />
              <span>{message}</span>
              <Button
                variant="ghost"
                size="sm"
                icon={X}
                aria-label="Dismiss notification"
                onClick={() => dismiss(id)}
              />
            </div>
          );
        })}
      </div>
    </ToastContext>
  );
}

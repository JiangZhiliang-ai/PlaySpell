import { X } from 'lucide-react';
import React, {
  useEffect,
  useId,
  useRef,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
} from 'react';

interface ModalProps extends PropsWithChildren {
  eyebrow: string;
  title: string;
  description?: string;
  className?: string;
  footer?: ReactNode;
  closeLabel?: string;
  onClose?: () => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
  backdropClassName?: string;
}

export function Modal({
  eyebrow,
  title,
  description,
  className = '',
  footer,
  closeLabel = '关闭',
  onClose,
  initialFocusRef,
  backdropClassName = '',
  children,
}: ModalProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const id = useId();
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const topmostDialog = () => [...document.querySelectorAll('.modal[aria-modal="true"]')].at(-1);
    const isTopmost = () => topmostDialog() === dialog;
    const frame = requestAnimationFrame(() => {
      if (isTopmost()) (initialFocusRef?.current ?? focusableElements(dialog)[0] ?? dialog)?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopmost() || event.defaultPrevented) return;
      if (event.key === 'Escape' && onCloseRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = focusableElements(dialog);
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable.at(-1)!;
      const active = document.activeElement;
      const outside = !focusable.some(element => element === active);
      if (event.shiftKey && (active === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      const topmost = topmostDialog();
      if (previousFocus?.isConnected && (!topmost || topmost === dialog || topmost.contains(previousFocus))) {
        previousFocus.focus();
      }
    };
  }, [initialFocusRef]);

  return (
    <div
      className={`modal-backdrop ${backdropClassName}`}
      role="presentation"
      onMouseDown={(event) => {
        if (onClose && event.currentTarget === event.target) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={`modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <header className="modal-header">
          <div>
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          {onClose ? (
            <button
              className="icon-button"
              type="button"
              aria-label={closeLabel}
              title={closeLabel}
              onClick={onClose}
            >
              <X size={17} />
            </button>
          ) : null}
        </header>
        <div className="modal-content">{children}</div>
        {footer ? <footer className="modal-footer">{footer}</footer> : null}
      </section>
    </div>
  );
}

function focusableElements(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>(
    'button, a[href], input, textarea, select, summary, [tabindex]',
  )].filter((element) =>
    element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[aria-hidden="true"]')
      && element.getClientRects().length > 0,
  );
}

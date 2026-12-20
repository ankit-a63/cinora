import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface NativeModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const NativeModal: React.FC<NativeModalProps> = ({
  open,
  onClose,
  title,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = ref.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as any)}
      onClose={() => {
        if (ref.current) ref.current.returnValue = '';
        onClose();
      }}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        // Fallback light dismiss where `closedby` is unsupported (e.g. Safari)
        if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutsideRef.current && isOutside(e)) {
          ref.current?.close();
        }
        pressedOutsideRef.current = false;
      }}
      className={`w-[calc(100%-2rem)] ${maxWidthClass} rounded-3xl border border-white/12 bg-[#0e0f18]/95 p-0 text-zinc-100 shadow-2xl backdrop-blur-2xl`}
    >
      <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
        <h1 id={titleId} className="font-display text-lg font-semibold text-white">
          {title}
        </h1>
        <form method="dialog">
          <button
            type="submit"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      </div>
      <div className="p-6">{children}</div>
    </dialog>
  );
};

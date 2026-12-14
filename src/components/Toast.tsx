import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import type { ToastMessage } from '../types';

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const isError = toast.type === 'error';
  const isSuccess = toast.type === 'success';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed left-1/2 bottom-5 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl max-w-[92vw] sm:max-w-md border text-sm font-medium transition-opacity ${
        isError
          ? 'bg-[#7f1d1d] text-white border-[#991b1b]'
          : isSuccess
            ? 'bg-[#0b3d2e] text-white border-[#12624a]'
            : 'bg-[#14201b] text-white border-[#2a3b33]'
      }`}
    >
      {isError ? (
        <AlertCircle className="w-5 h-5 shrink-0 text-[#fca5a5]" aria-hidden="true" />
      ) : isSuccess ? (
        <CheckCircle2 className="w-5 h-5 shrink-0 text-[#f6e7b8]" aria-hidden="true" />
      ) : (
        <Info className="w-5 h-5 shrink-0 text-[#f6e7b8]" aria-hidden="true" />
      )}
      <span className="flex-1 leading-snug">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss message"
        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-white/15 shrink-0"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

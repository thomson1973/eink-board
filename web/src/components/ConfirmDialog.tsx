import { AlertTriangle, Trash2 } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  description?: ReactNode;
  warning?: ReactNode;
  confirmLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  title,
  subtitle,
  description,
  warning,
  confirmLabel = '確認刪除',
  busyLabel = '刪除中...',
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-[#DFD9CE] bg-[#FAF8F4] p-5 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E5B4AA] bg-[#FDECE8] text-[#B53B24]">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3
              id="confirm-dialog-title"
              className="font-editorial text-sm font-bold text-[#141414]"
            >
              {title}
            </h3>
            {subtitle && (
              <p className="mt-1 truncate text-xs font-medium text-[#423E38]">{subtitle}</p>
            )}
          </div>
        </div>

        {warning && (
          <div className="mt-4 rounded border border-[#E6C596] bg-[#FFF8EC] p-3 text-xs leading-relaxed text-[#7A4B10]">
            {warning}
          </div>
        )}

        {description && (
          <div className="mt-3 rounded border border-[#E5DFD3] bg-white px-3 py-2.5 text-xs leading-relaxed text-[#5E5952]">
            {description}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="cursor-pointer rounded border border-[#D4CEC2] bg-white px-3 py-1.5 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="flex cursor-pointer items-center gap-1.5 rounded bg-[#B53B24] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#962E1B] disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{busy ? busyLabel : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

import React from 'react';
import { X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="fixed inset-0 bg-[#0D2135]/40" onClick={onCancel} />
      <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
        <div className="flex items-start justify-between gap-3">
          <h3 id="confirm-dialog-title" className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="text-[#7D8EA1] hover:text-[#16324F] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[13px] text-[#4A6580] mt-2 leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2 mt-6">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-medium hover:bg-[#EAE7DC] cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2 rounded-[8px] text-[12px] font-semibold text-white cursor-pointer disabled:opacity-60 ${
              destructive
                ? 'bg-[#A64545] hover:bg-[#8E3939]'
                : 'bg-[#16324F] hover:bg-[#0D2135]'
            }`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

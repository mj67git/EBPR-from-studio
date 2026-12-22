import React from 'react';
import { AlertCircle, RotateCcw, X } from 'lucide-react';

/** An error shown inline where it happened, with an optional retry or dismiss */
export function ErrorNotice({
  id,
  children,
  onRetry,
  onDismiss,
  className = '',
}: {
  id?: string;
  children: React.ReactNode;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}) {
  return (
    <div id={id} role="alert" className={`flex items-start gap-2 px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 ${className}`}>
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="ui-error-message flex-1 min-w-0">{children}</div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-sm btn-secondary shrink-0">
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          تلاش مجدد
        </button>
      )}
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="p-0.5 rounded text-red-700 hover:bg-red-100 cursor-pointer shrink-0" aria-label="بستن پیام">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

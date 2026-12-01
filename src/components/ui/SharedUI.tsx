import React, { useEffect, useId } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Wifi, WifiOff, X } from 'lucide-react';
import type { ToastMessage } from '../../types/pos';

export function GlassCard({
  children,
  className = '',
  highlight = false,
}: {
  children: React.ReactNode;
  className?: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border backdrop-blur-md transition-colors ${
        highlight
          ? 'bg-[#151B26]/95 border-[#00FFAA]/35'
          : 'bg-[#151B26]/90 border-white/10'
      } ${className}`}
    >
      {children}
    </div>
  );
}

export type ButtonVariant = 'primary' | 'danger' | 'secondary' | 'ghost';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-semibold rounded-lg whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00FFAA] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer';

  const sizeCls = size === 'sm' ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'min-h-[42px] px-4 py-2 text-sm';

  const variantCls: Record<ButtonVariant, string> = {
    primary: 'bg-[#00FFAA] text-[#051B11] hover:bg-[#1AFFB2] active:scale-[0.99]',
    danger: 'bg-[#FF4D6D] text-[#FFFFFF] hover:bg-[#FF6480] active:scale-[0.99]',
    secondary: 'bg-[#1C2433] text-[#F3F6FC] border border-white/10 hover:bg-[#253044]',
    ghost: 'bg-transparent text-[#9AA5B8] hover:text-[#F3F6FC] hover:bg-white/5',
  };

  return (
    <button type={type} className={`${base} ${sizeCls} ${variantCls[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Input({
  label,
  error,
  hint,
  className = '',
  id,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  hint?: string;
}) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-xs font-medium text-[#9AA5B8]">
        {label}
      </label>
      <input
        id={inputId}
        className={`min-h-[42px] w-full rounded-lg border bg-[#101622] px-3.5 py-2 text-sm text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none disabled:opacity-60 ${
          error ? 'border-[#FF4D6D]' : 'border-white/10'
        } ${className}`}
        {...props}
      />
      {error && <span className="text-xs text-[#FF4D6D]">{error}</span>}
      {!error && hint && <span className="text-xs text-[#647085]">{hint}</span>}
    </div>
  );
}

export function Select({
  label,
  className = '',
  id,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
}) {
  const autoId = useId();
  const selectId = id || autoId;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={selectId} className="text-xs font-medium text-[#9AA5B8]">
        {label}
      </label>
      <select
        id={selectId}
        className={`min-h-[42px] w-full rounded-lg border border-white/10 bg-[#101622] px-3.5 py-2 text-sm text-[#F3F6FC] focus:border-[#00FFAA] focus:outline-none ${className}`}
        {...props}
      >
        {children}
      </select>
    </div>
  );
}

export function Textarea({
  label,
  className = '',
  id,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
}) {
  const autoId = useId();
  const textareaId = id || autoId;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={textareaId} className="text-xs font-medium text-[#9AA5B8]">
        {label}
      </label>
      <textarea
        id={textareaId}
        className={`w-full rounded-lg border border-white/10 bg-[#101622] px-3.5 py-2.5 text-sm text-[#F3F6FC] placeholder:text-[#647085] focus:border-[#00FFAA] focus:outline-none ${className}`}
        {...props}
      />
    </div>
  );
}

export function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
        active
          ? 'bg-[#00FFAA] text-[#051B11] font-semibold'
          : 'bg-[#1C2433] text-[#9AA5B8] border border-white/10 hover:text-[#F3F6FC] hover:bg-[#242F42]'
      }`}
    >
      {children}
    </button>
  );
}

export function StatusText({
  tone,
  children,
}: {
  tone: 'success' | 'danger' | 'warning' | 'info' | 'muted';
  children: React.ReactNode;
}) {
  const colorMap = {
    success: 'text-[#00FFAA]',
    danger: 'text-[#FF4D6D]',
    warning: 'text-[#FFB020]',
    info: 'text-[#38BDF8]',
    muted: 'text-[#9AA5B8]',
  };
  return <span className={`text-xs font-semibold tracking-wide ${colorMap[tone]}`}>{children}</span>;
}

export function ConnectionBadge({
  isOnline,
  pendingCount = 0,
  isDemo = false,
}: {
  isOnline: boolean;
  pendingCount?: number;
  isDemo?: boolean;
}) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
        isOnline
          ? 'border-[#00FFAA]/25 bg-[#00FFAA]/10 text-[#00FFAA]'
          : 'border-[#FFB020]/30 bg-[#FFB020]/10 text-[#FFB020]'
      }`}
    >
      {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
      <span>{isOnline ? (isDemo ? 'Online (Demo)' : 'Online') : 'Offline'}</span>
      {pendingCount > 0 && (
        <span className="font-mono text-[11px] text-[#FFB020]">· {pendingCount} pending</span>
      )}
    </div>
  );
}

const openModalStack: symbol[] = [];

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const modalToken = Symbol(title);
    openModalStack.push(modalToken);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openModalStack[openModalStack.length - 1] === modalToken) {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      const idx = openModalStack.lastIndexOf(modalToken);
      if (idx >= 0) openModalStack.splice(idx, 1);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, title]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-white/10 bg-[#101622] shadow-2xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#F3F6FC] truncate">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#9AA5B8]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Tutup ${title}`}
            className="rounded-lg p-1.5 text-[#9AA5B8] hover:bg-white/10 hover:text-[#F3F6FC] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Konfirmasi',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <p className="text-sm text-[#9AA5B8] leading-relaxed">{message}</p>
      <div className="flex items-center justify-end gap-3 pt-2">
        <Button variant="secondary" onClick={onCancel} disabled={loading}>
          Batal
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={loading}>
          {loading ? 'Memproses...' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function EmptyState({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-[#151B26]/60 px-6 py-12 text-center">
      <h3 className="text-sm font-semibold text-[#F3F6FC]">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs text-[#9AA5B8] leading-relaxed">{subtitle}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-12 w-full animate-pulse rounded-lg border border-white/5 bg-[#151B26]"
        />
      ))}
    </div>
  );
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="no-print fixed bottom-20 md:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)]">
      {toasts.map((t) => {
        const styleMap = {
          INFO: 'border-[#38BDF8]/40 bg-[#101622] text-[#F3F6FC]',
          SUCCESS: 'border-[#00FFAA]/40 bg-[#101622] text-[#F3F6FC]',
          WARNING: 'border-[#FFB020]/40 bg-[#101622] text-[#F3F6FC]',
          ERROR: 'border-[#FF4D6D]/45 bg-[#101622] text-[#F3F6FC]',
        };
        const Icon =
          t.type === 'SUCCESS'
            ? CheckCircle2
            : t.type === 'ERROR'
              ? AlertCircle
              : t.type === 'WARNING'
                ? AlertTriangle
                : Info;
        const iconColor =
          t.type === 'SUCCESS'
            ? 'text-[#00FFAA]'
            : t.type === 'ERROR'
              ? 'text-[#FF4D6D]'
              : t.type === 'WARNING'
                ? 'text-[#FFB020]'
                : 'text-[#38BDF8]';

        return (
          <div
            key={t.id}
            className={`flex items-start gap-3 rounded-xl border px-4 py-3 shadow-xl ${styleMap[t.type]}`}
            role="status"
          >
            <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${iconColor}`} />
            <p className="flex-1 text-xs leading-relaxed">{t.message}</p>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Tutup notifikasi"
              className="text-[#647085] hover:text-[#F3F6FC] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

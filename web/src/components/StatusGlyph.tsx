import { Terminal } from 'lucide-react';
import { useI18n } from '../i18n';
import type { RunStatus } from '../types';

/** Balanced quarter-phase 2x2 orbital dot matrix spinner. */
export function MatrixSpinner({ className = 'h-3 w-3' }: { className?: string }) {
  const { locale } = useI18n();
  return (
    <svg
      viewBox="0 0 12 12"
      fill="currentColor"
      aria-label={locale === 'vi' ? 'Đang chạy' : 'Running'}
      className={`${className} shrink-0 text-[var(--status-working)]`}
    >
      <circle cx="3.1" cy="3.1" r="1.42" className="gh-matrix-dot gh-matrix-dot-1" />
      <circle cx="8.9" cy="3.1" r="1.42" className="gh-matrix-dot gh-matrix-dot-2" />
      <circle cx="8.9" cy="8.9" r="1.42" className="gh-matrix-dot gh-matrix-dot-3" />
      <circle cx="3.1" cy="8.9" r="1.42" className="gh-matrix-dot gh-matrix-dot-4" />
    </svg>
  );
}

export function StatusGlyph({
  status,
  hasBackgroundTasks = false,
  showIdle = false,
}: {
  status: RunStatus;
  hasBackgroundTasks?: boolean;
  showIdle?: boolean;
}) {
  const { locale } = useI18n();
  if (status === 'running' || status === 'cancelling') {
    return <MatrixSpinner />;
  }
  if (status === 'needs_approval') {
    return (
      <span
        role="status"
        aria-label={locale === 'vi' ? 'Chờ duyệt' : 'Approval needed'}
        className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center"
      >
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--status-approval)] opacity-55" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--status-approval)]" />
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span
        role="status"
        aria-label={locale === 'vi' ? 'Lỗi' : 'Error'}
        className="h-2 w-2 shrink-0 rounded-full bg-[var(--status-error)]"
      />
    );
  }
  if (hasBackgroundTasks) {
    return (
      <Terminal
        aria-label={locale === 'vi' ? 'Có tác vụ nền đang chạy' : 'Background tasks running'}
        className="h-3 w-3 shrink-0 text-[var(--ink-secondary)]"
      />
    );
  }
  if (!showIdle) return null;
  return (
    <span
      role="status"
      aria-label={locale === 'vi' ? 'Sẵn sàng' : 'Ready'}
      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ink-muted)] opacity-45"
    />
  );
}

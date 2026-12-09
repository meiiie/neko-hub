import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { getMessages, resolveInitialLocale } from '../i18n';

interface Props {
  children: ReactNode;
  resetKey?: string | null;
  label?: string;
}

interface State {
  hasError: boolean;
  message: string;
}

const STALE_CHUNK_RELOAD_KEY = 'gh-stale-chunk-reload-at';

function isDynamicImportError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('loading chunk')
  );
}

/**
 * Granular React 19 Error Boundary that isolates render failures without crashing GravityHub.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    const m = getMessages(resolveInitialLocale());
    return {
      hasError: true,
      message: error.message || m.errors.unexpectedRender,
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `[GravityHub ErrorBoundary${this.props.label ? `:${this.props.label}` : ''}]`,
      error,
      info.componentStack
    );
    if (isDynamicImportError(error.message || '')) {
      const last = Number(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY) || '0');
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
      }
    }
  }

  override componentDidUpdate(prevProps: Props): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    const m = getMessages(resolveInitialLocale());
    return (
      <div className="mx-auto my-8 max-w-md rounded-2xl border border-[var(--status-error)]/30 bg-[var(--status-error-bg)] p-5 text-[var(--ink-primary)] space-y-3">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--status-error)]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{m.errors.cannotRender(this.props.label || m.errors.thisPanel)}</span>
        </div>
        <p className="font-mono text-[11.5px] text-[var(--ink-secondary)] break-words">
          {this.state.message}
        </p>
        <button
          type="button"
          onClick={() => {
            if (isDynamicImportError(this.state.message)) {
              window.location.reload();
              return;
            }
            this.setState({ hasError: false, message: '' });
          }}
          className="gh-pressable inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{m.errors.tryReload}</span>
        </button>
      </div>
    );
  }
}

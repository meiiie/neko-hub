import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ClipboardPaste,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { api } from '../api';
import type { ThemeMode } from '../hooks/useTheme';
import { useI18n } from '../i18n';
import { BrandMark } from './BrandMark';

const ONBOARDING_DONE_KEY = 'nekohub-onboarding-theme-v1';

type ThemeChoice = 'light' | 'dark' | 'system';

function resolveSystemTheme(): ThemeMode {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

function hasCompletedThemePick(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

function markThemePickDone() {
  try {
    window.localStorage.setItem(ONBOARDING_DONE_KEY, '1');
  } catch {
    // ignore private storage restrictions
  }
}

function extractPairingToken(raw: string): string {
  const trimmed = raw.trim();
  const match = /(?:[?#&]token=)([a-fA-F0-9]{16,})/.exec(trimmed);
  return match ? match[1] : trimmed;
}

/**
 * Calm Devin-inspired signature splash screen (zero spinner clutter, instant <150ms paint).
 */
export function ConnectingScreen() {
  const { m } = useI18n();
  return (
    <div
      className="flex h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
      role="status"
      aria-label={m.pairing.connecting}
    >
      <div className="gh-splash-reveal inline-flex items-center gap-3">
        <BrandMark size={40} pose="tilt" />
        <span className="text-[26px] font-semibold tracking-tight text-[var(--ink-primary)]">
          NekoHub
        </span>
      </div>
    </div>
  );
}

function ThemeMiniPreview({ variant }: { variant: ThemeChoice }) {
  if (variant === 'light') {
    return (
      <div className="h-[68px] w-full overflow-hidden rounded-[8px] border border-black/10 bg-[#ffffff] p-2">
        <div className="flex h-full gap-1.5">
          <div className="w-[28%] space-y-1 rounded-[4px] bg-[#f4f4f6] p-1">
            <div className="h-1.5 w-3/4 rounded-full bg-black/20" />
            <div className="h-1 w-full rounded-full bg-black/10" />
            <div className="h-1 w-2/3 rounded-full bg-black/10" />
          </div>
          <div className="flex-1 space-y-1.5 pt-0.5">
            <div className="h-1.5 w-2/5 rounded-full bg-[#2563eb]/80" />
            <div className="h-1 w-full rounded-full bg-black/15" />
            <div className="h-1 w-4/5 rounded-full bg-black/10" />
            <div className="mt-2 h-2 w-1/2 rounded-[3px] bg-[#141418]/85" />
          </div>
        </div>
      </div>
    );
  }
  if (variant === 'dark') {
    return (
      <div className="h-[68px] w-full overflow-hidden rounded-[8px] border border-white/10 bg-[#141418] p-2">
        <div className="flex h-full gap-1.5">
          <div className="w-[28%] space-y-1 rounded-[4px] bg-[#1c1c23] p-1">
            <div className="h-1.5 w-3/4 rounded-full bg-white/30" />
            <div className="h-1 w-full rounded-full bg-white/15" />
            <div className="h-1 w-2/3 rounded-full bg-white/15" />
          </div>
          <div className="flex-1 space-y-1.5 pt-0.5">
            <div className="h-1.5 w-2/5 rounded-full bg-[#60a5fa]/90" />
            <div className="h-1 w-full rounded-full bg-white/20" />
            <div className="h-1 w-4/5 rounded-full bg-white/12" />
            <div className="mt-2 h-2 w-1/2 rounded-[3px] bg-white/80" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="relative h-[68px] w-full overflow-hidden rounded-[8px] border border-[var(--border-strong)]">
      <div className="absolute inset-0 grid grid-cols-2">
        <div className="bg-[#ffffff] p-2">
          <div className="space-y-1.5 pt-1">
            <div className="h-1.5 w-3/4 rounded-full bg-[#2563eb]/80" />
            <div className="h-1 w-full rounded-full bg-black/15" />
            <div className="h-1 w-2/3 rounded-full bg-black/10" />
          </div>
        </div>
        <div className="bg-[#141418] p-2">
          <div className="space-y-1.5 pt-1">
            <div className="h-1.5 w-3/4 rounded-full bg-[#60a5fa]/90" />
            <div className="h-1 w-full rounded-full bg-white/25" />
            <div className="h-1 w-2/3 rounded-full bg-white/15" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Devin Desktop-inspired Step 1: Customize Theme (3 visual preview cards, 1 primary CTA,
 * collapsed preferences disclosure, quiet footer mark). Used both before pairing and after
 * fresh silent-installer launch (`?welcome=1`).
 */
export function CustomizeThemeStep({
  theme,
  onSelectTheme,
  ctaLabel,
  onContinue,
}: {
  theme: ThemeMode;
  onSelectTheme: (next: ThemeMode) => void;
  ctaLabel?: string;
  onContinue: () => void;
}) {
  const { locale, setLocale, m } = useI18n();
  const [selectedCard, setSelectedCard] = useState<ThemeChoice>(theme);

  const pickChoice = (choice: ThemeChoice) => {
    setSelectedCard(choice);
    const resolved: ThemeMode = choice === 'system' ? resolveSystemTheme() : choice;
    onSelectTheme(resolved);
  };

  const options: { id: ThemeChoice; label: string }[] = [
    { id: 'light', label: m.pairing.themeLight },
    { id: 'dark', label: m.pairing.themeDark },
    { id: 'system', label: m.pairing.themeSystem },
  ];

  return (
    <div
      className="relative flex min-h-dvh flex-col items-center justify-between bg-[var(--bg-canvas)] px-5 py-8 text-[var(--ink-primary)]"
      data-onboarding-customize
    >
      <div className="h-4" aria-hidden="true" />

      <main className="gh-splash-reveal w-full min-w-0 max-w-[392px] space-y-6">
        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--ink-primary)]">
            {m.pairing.customizeTitle}
          </h1>
          <p className="text-[13px] text-[var(--ink-muted)]">{m.pairing.customizeSubtitle}</p>
        </div>

        <div
          role="radiogroup"
          aria-label={m.pairing.customizeSubtitle}
          className="grid grid-cols-3 gap-2.5 sm:gap-3"
        >
          {options.map((opt) => {
            const active = selectedCard === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-theme-card={opt.id}
                onClick={() => pickChoice(opt.id)}
                className="group flex min-w-0 flex-col gap-1.5 text-left outline-none"
              >
                <span
                  className={`text-[12px] font-medium transition-colors ${
                    active ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)] group-hover:text-[var(--ink-secondary)]'
                  }`}
                >
                  {opt.label}
                </span>
                <div
                  className={`rounded-[11px] p-[2px] transition ${
                    active
                      ? 'ring-2 ring-[var(--border-focus)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <ThemeMiniPreview variant={opt.id} />
                </div>
              </button>
            );
          })}
        </div>

        <details className="group text-[12.5px] text-[var(--ink-muted)]">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 select-none font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]">
            <span>{m.pairing.preferencesDisclosure}</span>
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
            <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
              {m.settings.general.languageLabel}
            </span>
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[11.5px]">
              {(['vi', 'en'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={locale === code}
                  onClick={() => setLocale(code)}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    locale === code
                      ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {code === 'vi' ? 'Tiếng Việt' : 'English'}
                </button>
              ))}
            </div>
          </div>
        </details>

        <button
          type="button"
          data-onboarding-next
          onClick={() => {
            markThemePickDone();
            onContinue();
          }}
          className="gh-pressable inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--cta-fill)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--cta-ink)] transition hover:bg-[var(--cta-fill-hover)]"
        >
          <span>{ctaLabel ?? m.pairing.nextStep}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </main>

      <footer className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]/80">
        <BrandMark size={14} variant="mono" />
        <span>{m.pairing.madeWith}</span>
      </footer>
    </div>
  );
}

export function PairingGate({
  theme,
  onSelectTheme,
  onAuthenticated,
}: {
  theme: ThemeMode;
  onSelectTheme: (next: ThemeMode) => void;
  onAuthenticated: () => void;
}) {
  const { m } = useI18n();
  const [step, setStep] = useState<'customize' | 'connect'>(() =>
    hasCompletedThemePick() ? 'connect' : 'customize'
  );
  const [showManual, setShowManual] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const submitToken = async (rawValue: string) => {
    const cleaned = extractPairingToken(rawValue);
    if (!cleaned || submitting) return;
    setAuthError(null);
    setSubmitting(true);
    try {
      await api.pair(cleaned);
      setTokenInput('');
      onAuthenticated();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const friendly =
        !rawMsg || rawMsg === 'UNAUTHORIZED' || /^HTTP 40[13]$/.test(rawMsg)
          ? m.pairing.invalidToken
          : rawMsg;
      setAuthError(friendly);
      setShowManual(true);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitToken(tokenInput);
  };

  const handlePasteFromClipboard = async () => {
    if (submitting) return;
    setAuthError(null);
    try {
      const text = (await navigator.clipboard?.readText()) ?? '';
      const trimmed = text.trim();
      if (!trimmed) {
        setAuthError(m.pairing.clipboardEmpty);
        setShowManual(true);
        window.requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }
      setTokenInput(trimmed);
      await submitToken(trimmed);
    } catch {
      setAuthError(m.pairing.clipboardEmpty);
      setShowManual(true);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  if (step === 'customize') {
    return (
      <CustomizeThemeStep
        theme={theme}
        onSelectTheme={onSelectTheme}
        ctaLabel={m.pairing.nextStep}
        onContinue={() => setStep('connect')}
      />
    );
  }

  return (
    <div
      className="relative flex min-h-dvh flex-col items-center justify-between bg-[var(--bg-canvas)] px-5 py-8 text-[var(--ink-primary)]"
      data-pairing-welcome
    >
      <div className="flex w-full max-w-[400px] items-center justify-start">
        <button
          type="button"
          onClick={() => setStep('customize')}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{m.pairing.backToCustomize}</span>
        </button>
      </div>

      <main className="gh-splash-reveal w-full max-w-[360px] space-y-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <BrandMark size={48} pose="peek" />
          <div className="space-y-1">
            <h1
              id="pairing-heading"
              className="text-[20px] font-semibold tracking-tight text-[var(--ink-primary)]"
            >
              {m.pairing.welcomeTitle}
            </h1>
            <p className="text-[13px] leading-snug text-[var(--ink-muted)]">
              {m.pairing.welcomeSubtitle}
            </p>
          </div>
        </div>

        {/* Devin-style clean primary & secondary full-width CTAs */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handlePasteFromClipboard()}
            className="gh-pressable inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--cta-fill)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--cta-ink)] transition hover:bg-[var(--cta-fill-hover)] disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{submitting ? m.pairing.verifying : m.pairing.autoPasteCta}</span>
          </button>

          <a
            href="https://nekohub.holilihu.online"
            target="_blank"
            rel="noreferrer"
            className="gh-pressable inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-hover)]"
          >
            <span>{m.pairing.openCloudPortal}</span>
            <ExternalLink className="h-3.5 w-3.5 opacity-75" />
          </a>
        </div>

        {authError && !showManual && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--status-error)]/30 bg-[var(--status-error-bg)] px-3 py-2 text-left text-[12px] leading-snug text-[var(--status-error)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{authError}</span>
          </div>
        )}

        {/* Quiet progressive-disclosure manual token entry */}
        <div className="space-y-3">
          <button
            type="button"
            data-toggle-manual-token
            aria-expanded={showManual}
            onClick={() => {
              setShowManual((v) => {
                const next = !v;
                if (next) window.requestAnimationFrame(() => inputRef.current?.focus());
                return next;
              });
            }}
            className="text-[12px] font-medium text-[var(--ink-muted)] underline-offset-4 transition hover:text-[var(--ink-primary)] hover:underline"
          >
            {showManual ? m.pairing.hideManualToken : m.pairing.manualTokenLink}
          </button>

          {showManual && (
            <form
              onSubmit={handleSubmit}
              aria-labelledby="pairing-heading"
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-left space-y-3"
            >
              <label
                htmlFor="pairing-token"
                className="block text-[12px] font-medium text-[var(--ink-secondary)]"
              >
                {m.pairing.tokenLabel}
              </label>

              <div className="relative">
                <input
                  ref={inputRef}
                  id="pairing-token"
                  name="password"
                  type={showToken ? 'text' : 'password'}
                  value={tokenInput}
                  onChange={(e) => {
                    setTokenInput(e.target.value);
                    if (authError) setAuthError(null);
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (/(?:[?#&]token=)([a-fA-F0-9]{16,})/.test(pasted.trim())) {
                      e.preventDefault();
                      setTokenInput(pasted);
                      void submitToken(pasted);
                    }
                  }}
                  placeholder={m.pairing.placeholder}
                  required
                  spellCheck={false}
                  autoCapitalize="none"
                  autoComplete="current-password"
                  enterKeyHint="done"
                  aria-invalid={Boolean(authError) || undefined}
                  aria-describedby={authError ? 'pairing-error' : undefined}
                  className={`w-full min-h-[42px] rounded-xl border bg-[var(--bg-canvas)] px-3 py-2 pr-10 text-[16px] sm:text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none transition ${
                    authError
                      ? 'border-[var(--status-error)] focus:border-[var(--status-error)]'
                      : 'border-[var(--border-strong)] focus:border-[var(--border-focus)]'
                  } ${tokenInput ? 'font-mono' : ''}`}
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowToken((v) => !v);
                    inputRef.current?.focus();
                  }}
                  aria-pressed={showToken}
                  aria-label={showToken ? m.pairing.hideToken : m.pairing.showToken}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {authError && (
                <div
                  id="pairing-error"
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[var(--status-error)]/30 bg-[var(--status-error-bg)] px-3 py-2 text-[12px] leading-snug text-[var(--status-error)]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !tokenInput.trim()}
                className="gh-pressable inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--cta-fill)] py-2 text-[13px] font-semibold text-[var(--cta-ink)] transition hover:bg-[var(--cta-fill-hover)] disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{submitting ? m.pairing.verifying : m.pairing.connect}</span>
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]/80">
        <BrandMark size={14} variant="mono" />
        <span>{m.pairing.madeWith}</span>
      </footer>
    </div>
  );
}

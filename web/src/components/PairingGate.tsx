import { useEffect, useRef, useState } from 'react';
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
import { withBasePath } from '../lib/basePath';
import { BrandMark } from './BrandMark';

const ONBOARDING_DONE_KEY = 'nekohub-onboarding-theme-v1';
const SPLASH_SEEN_KEY = 'nekohub-splash-seen-session-v1';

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

function shouldPlayIntroSplash(): boolean {
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    return window.sessionStorage.getItem(SPLASH_SEEN_KEY) !== '1';
  } catch {
    return false;
  }
}

function markIntroSplashSeen() {
  try {
    window.sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
  } catch {
    // ignore
  }
}

function extractPairingToken(raw: string): string {
  const trimmed = raw.trim();
  const match = /(?:[?#&]token=)([a-fA-F0-9]{16,})/.exec(trimmed);
  return match ? match[1] : trimmed;
}

/**
 * Canonical 3D Neko Peek hero mark (BRAND_SYSTEM.md §5: 3D mascot at >=32px)
 * with graceful fallback to vector BrandMark if offline/missing.
 */
function NekoHeroMark({ size = 48 }: { size?: number }) {
  const [imgFailed, setImgFailed] = useState(false);
  if (imgFailed) {
    return <BrandMark size={size} pose="peek" />;
  }
  return (
    <img
      src={withBasePath('/neko-peek-mark.png')}
      alt="NekoHub"
      width={size}
      height={size}
      draggable={false}
      onError={() => setImgFailed(true)}
      className="shrink-0 select-none object-contain"
    />
  );
}

/**
 * Quiet bottom brand signature matching Devin Desktop's `made by [logo] Cognition` rhythm,
 * anchored consistently across every onboarding step (`made by [Neko Core] Neko Core`).
 */
function NekoCoreFooter({ prefix }: { prefix: string }) {
  return (
    <footer className="inline-flex items-center gap-1.5 text-[11.5px] tracking-[-0.005em] text-[var(--ink-muted)]/75 select-none">
      <span>{prefix}</span>
      <span className="inline-flex items-center gap-1 font-medium text-[var(--ink-secondary)]">
        <BrandMark size={15} variant="mono" />
        <span>Neko Core</span>
      </span>
    </footer>
  );
}

/**
 * Devin-inspired 2-phase signature launch choreography:
 * Phase 0 (0..360ms): single calm center dot
 * Phase 1 (360ms+): blooms smoothly into `[Neko Peek] NekoHub`
 */
export function ConnectingScreen({ onSequenceComplete }: { onSequenceComplete?: () => void } = {}) {
  const { m } = useI18n();
  const [phase, setPhase] = useState<'dot' | 'brand'>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 'brand'
      : 'dot'
  );
  const onCompleteRef = useRef(onSequenceComplete);
  onCompleteRef.current = onSequenceComplete;
  const hasCompletion = Boolean(onSequenceComplete);

  useEffect(() => {
    const t1 = window.setTimeout(() => setPhase('brand'), 360);
    const t2 = hasCompletion
      ? window.setTimeout(() => {
          markIntroSplashSeen();
          onCompleteRef.current?.();
        }, 1220)
      : undefined;
    return () => {
      window.clearTimeout(t1);
      if (t2) window.clearTimeout(t2);
    };
  }, [hasCompletion]);

  return (
    <div
      className="flex h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
      role="status"
      aria-label={m.pairing.connecting}
      data-launch-splash={phase}
    >
      {phase === 'dot' ? (
        <span
          className="gh-splash-dot block h-[7px] w-[7px] rounded-full bg-[var(--ink-primary)]"
          aria-hidden="true"
        />
      ) : (
        <div className="gh-splash-reveal inline-flex items-center gap-2.5">
          <NekoHeroMark size={38} />
          <span className="gh-wordmark-slide text-[25px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
            NekoHub
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Ultra-refined micro-UI theme preview cards (Devin Desktop / Linear visual craft).
 */
function ThemeMiniPreview({ variant }: { variant: ThemeChoice }) {
  if (variant === 'light') {
    return (
      <div className="h-[58px] w-full overflow-hidden rounded-[6px] border border-black/[0.09] bg-[#ffffff] p-1.5">
        <div className="flex h-full gap-1.5">
          <div className="w-[27%] space-y-[3px] rounded-[3px] bg-[#f4f4f6] p-1">
            <div className="flex gap-[2px] pb-[2px]">
              <span className="h-[3px] w-[3px] rounded-full bg-black/20" />
              <span className="h-[3px] w-[3px] rounded-full bg-black/15" />
            </div>
            <div className="h-[2.5px] w-4/5 rounded-full bg-black/20" />
            <div className="h-[2px] w-full rounded-full bg-black/10" />
            <div className="h-[2px] w-2/3 rounded-full bg-black/10" />
          </div>
          <div className="flex-1 space-y-[4px] pt-[3px]">
            <div className="h-[3px] w-[42%] rounded-full bg-[#2563eb]/75" />
            <div className="h-[2px] w-[88%] rounded-full bg-black/15" />
            <div className="h-[2px] w-[66%] rounded-full bg-black/10" />
            <div className="pt-[3px]">
              <div className="h-[5px] w-[44%] rounded-[2px] bg-[#141418]/80" />
            </div>
          </div>
        </div>
      </div>
    );
  }
  if (variant === 'dark') {
    return (
      <div className="h-[58px] w-full overflow-hidden rounded-[6px] border border-white/[0.11] bg-[#131418] p-1.5">
        <div className="flex h-full gap-1.5">
          <div className="w-[27%] space-y-[3px] rounded-[3px] bg-[#1c1d24] p-1">
            <div className="flex gap-[2px] pb-[2px]">
              <span className="h-[3px] w-[3px] rounded-full bg-white/25" />
              <span className="h-[3px] w-[3px] rounded-full bg-white/15" />
            </div>
            <div className="h-[2.5px] w-4/5 rounded-full bg-white/25" />
            <div className="h-[2px] w-full rounded-full bg-white/12" />
            <div className="h-[2px] w-2/3 rounded-full bg-white/12" />
          </div>
          <div className="flex-1 space-y-[4px] pt-[3px]">
            <div className="h-[3px] w-[42%] rounded-full bg-[#60a5fa]/85" />
            <div className="h-[2px] w-[88%] rounded-full bg-white/20" />
            <div className="h-[2px] w-[66%] rounded-full bg-white/12" />
            <div className="pt-[3px]">
              <div className="h-[5px] w-[44%] rounded-[2px] bg-white/75" />
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="relative h-[58px] w-full overflow-hidden rounded-[6px] border border-[var(--border-strong)]">
      <div className="absolute inset-0 grid grid-cols-2">
        <div className="bg-[#ffffff] p-1.5">
          <div className="space-y-[4px] pt-[5px]">
            <div className="h-[3px] w-3/4 rounded-full bg-[#2563eb]/75" />
            <div className="h-[2px] w-full rounded-full bg-black/15" />
            <div className="h-[2px] w-2/3 rounded-full bg-black/10" />
          </div>
        </div>
        <div className="bg-[#131418] p-1.5">
          <div className="space-y-[4px] pt-[5px]">
            <div className="h-[3px] w-3/4 rounded-full bg-[#60a5fa]/85" />
            <div className="h-[2px] w-full rounded-full bg-white/20" />
            <div className="h-[2px] w-2/3 rounded-full bg-white/12" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Devin Desktop-inspired Step 1: Customize Theme.
 * Calm Swiss typography, compact 344px editorial measure, 3 tactile theme cards,
 * quiet collapsed preferences, sleek 38px primary button, anchored `made by Neko Core` footer.
 */
export function CustomizeThemeStep({
  theme,
  onSelectTheme,
  ctaLabel,
  onContinue,
  playSplash = false,
  detectedProviders,
  onConnectPhone,
  onSetupNotifications,
}: {
  theme: ThemeMode;
  onSelectTheme: (next: ThemeMode) => void;
  ctaLabel?: string;
  onContinue: () => void;
  playSplash?: boolean;
  detectedProviders?: string[];
  onConnectPhone?: () => void;
  onSetupNotifications?: () => void;
}) {
  const { locale, setLocale, m } = useI18n();
  const [selectedCard, setSelectedCard] = useState<ThemeChoice>(theme);
  const [splashActive, setSplashActive] = useState(() => playSplash && shouldPlayIntroSplash());
  const [step, setStep] = useState<'theme' | 'ready'>('theme');

  const options: { id: ThemeChoice; label: string }[] = [
    { id: 'light', label: m.pairing.themeLight },
    { id: 'dark', label: m.pairing.themeDark },
    { id: 'system', label: m.pairing.themeSystem },
  ];

  const pickChoice = (choice: ThemeChoice) => {
    setSelectedCard(choice);
    const resolved: ThemeMode = choice === 'system' ? resolveSystemTheme() : choice;
    onSelectTheme(resolved);
  };

  if (splashActive) {
    return <ConnectingScreen onSequenceComplete={() => setSplashActive(false)} />;
  }

  return (
    <div
      className="relative flex min-h-dvh flex-col items-center justify-between bg-[var(--bg-canvas)] px-5 py-7 text-[var(--ink-primary)]"
      data-onboarding-customize
    >
      <div className="h-5" aria-hidden="true" />

      <main className="gh-splash-reveal w-full min-w-0 max-w-[344px] space-y-5">
        <div className="space-y-0.5">
          <h1 className="text-[15.5px] font-medium tracking-[-0.015em] text-[var(--ink-primary)]">
            {m.pairing.customizeTitle}
          </h1>
          <p className="text-[13px] text-[var(--ink-muted)]">{m.pairing.customizeSubtitle}</p>
        </div>

        <div
          role="radiogroup"
          aria-label={m.pairing.customizeSubtitle}
          onKeyDown={(e) => {
            const idx = options.findIndex((o) => o.id === selectedCard);
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              pickChoice(options[(idx + 1) % options.length].id);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              pickChoice(options[(idx - 1 + options.length) % options.length].id);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              markThemePickDone();
              onContinue();
            }
          }}
          className="grid grid-cols-3 gap-2.5"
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
                  className={`truncate text-[11.5px] transition-colors ${
                    active
                      ? 'font-medium text-[var(--ink-primary)]'
                      : 'font-normal text-[var(--ink-muted)] group-hover:text-[var(--ink-secondary)]'
                  }`}
                >
                  {opt.label}
                </span>
                <div
                  className={`rounded-[8px] transition-all duration-150 ${
                    active
                      ? 'ring-[1.5px] ring-[var(--ink-primary)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  <ThemeMiniPreview variant={opt.id} />
                </div>
              </button>
            );
          })}
        </div>

        <details className="group text-[12px] text-[var(--ink-muted)]">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 select-none text-[var(--ink-muted)] transition hover:text-[var(--ink-primary)]">
            <span>{m.pairing.preferencesDisclosure}</span>
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-2.5 flex items-center justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <span className="text-[12px] text-[var(--ink-secondary)]">
              {m.settings.general.languageLabel}
            </span>
            <div className="inline-flex rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
              {(['vi', 'en'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={locale === code}
                  onClick={() => setLocale(code)}
                  className={`rounded-[4px] px-2 py-0.5 font-medium transition ${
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
            if (step === 'theme' && (onConnectPhone || onSetupNotifications)) {
              setStep('ready');
            } else {
              onContinue();
            }
          }}
          className="gh-pressable inline-flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[7px] bg-[var(--cta-fill)] px-4 text-[13px] font-medium text-[var(--cta-ink)] transition hover:bg-[var(--cta-fill-hover)]"
        >
          <span>
            {step === 'theme' && (onConnectPhone || onSetupNotifications)
              ? m.pairing.nextStep
              : (ctaLabel ?? m.pairing.nextStep)}
          </span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>

        {step === 'ready' && (
          <div className="space-y-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-[12px]">
            <div className="flex items-center gap-2 font-medium text-[var(--ink-primary)]">
              <span className="h-2 w-2 rounded-full bg-[var(--status-success)]" />
              <span>
                {locale === 'vi'
                  ? 'NekoHub đã sẵn sàng chạy nền trên máy tính'
                  : 'NekoHub background service is live'}
              </span>
            </div>
            {detectedProviders && detectedProviders.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {detectedProviders.map((name) => (
                  <span
                    key={name}
                    className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                  >
                    {name}
                  </span>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              {onConnectPhone && (
                <button
                  type="button"
                  onClick={() => {
                    onContinue();
                    onConnectPhone();
                  }}
                  className="gh-pressable rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-2 text-[11.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  {locale === 'vi' ? 'Kết nối iPhone (QR)' : 'Connect iPhone'}
                </button>
              )}
              {onSetupNotifications && (
                <button
                  type="button"
                  onClick={() => {
                    onContinue();
                    onSetupNotifications();
                  }}
                  className="gh-pressable rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-2 text-[11.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  {locale === 'vi' ? 'Cài thông báo đẩy' : 'Setup alerts'}
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      <NekoCoreFooter prefix={m.pairing.madeWith} />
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
        playSplash
        onContinue={() => setStep('connect')}
      />
    );
  }

  return (
    <div
      className="relative flex min-h-dvh flex-col items-center justify-between bg-[var(--bg-canvas)] px-5 py-7 text-[var(--ink-primary)]"
      data-pairing-welcome
    >
      <div className="flex w-full max-w-[344px] items-center justify-start">
        <button
          type="button"
          onClick={() => setStep('customize')}
          className="inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{m.pairing.backToCustomize}</span>
        </button>
      </div>

      <main className="gh-splash-reveal w-full min-w-0 max-w-[296px] space-y-5 text-center">
        <div className="flex flex-col items-center gap-2.5">
          <NekoHeroMark size={48} />
          <div className="space-y-1">
            <h1
              id="pairing-heading"
              className="text-[16px] font-medium tracking-[-0.015em] text-[var(--ink-primary)]"
            >
              {m.pairing.welcomeTitle}
            </h1>
            <p className="text-[12.5px] leading-snug text-[var(--ink-muted)]">
              {m.pairing.welcomeSubtitle}
            </p>
          </div>
        </div>

        {/* Sleek Devin-proportioned stacked primary & secondary CTAs */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handlePasteFromClipboard()}
            className="gh-pressable inline-flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[7px] bg-[var(--cta-fill)] px-4 text-[13px] font-medium text-[var(--cta-ink)] transition hover:bg-[var(--cta-fill-hover)] disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{submitting ? m.pairing.verifying : m.pairing.autoPasteCta}</span>
          </button>

          <a
            href="https://nekohub.holilihu.online"
            target="_blank"
            rel="noreferrer"
            className="gh-pressable inline-flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[7px] border border-[var(--border-strong)] bg-transparent px-4 text-[13px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-hover)]"
          >
            <span>{m.pairing.openCloudPortal}</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </a>
        </div>

        {authError && !showManual && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-[var(--status-error)]/30 bg-[var(--status-error-bg)] px-3 py-2 text-left text-[12px] leading-snug text-[var(--status-error)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{authError}</span>
          </div>
        )}

        {/* Quiet progressive-disclosure manual token entry */}
        <div className="space-y-2.5 pt-0.5">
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
            className="text-[11.5px] text-[var(--ink-muted)] underline-offset-4 transition hover:text-[var(--ink-primary)] hover:underline"
          >
            {showManual ? m.pairing.hideManualToken : m.pairing.manualTokenLink}
          </button>

          {showManual && (
            <form
              onSubmit={handleSubmit}
              aria-labelledby="pairing-heading"
              className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-left space-y-2.5"
            >
              <label
                htmlFor="pairing-token"
                className="block text-[11.5px] font-medium text-[var(--ink-secondary)]"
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
                  className={`w-full min-h-[38px] rounded-[7px] border bg-[var(--bg-canvas)] px-3 py-1.5 pr-9 text-[16px] sm:text-[12.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none transition ${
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
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-[5px] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                >
                  {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>

              {authError && (
                <div
                  id="pairing-error"
                  role="alert"
                  className="flex items-start gap-2 rounded-[7px] border border-[var(--status-error)]/30 bg-[var(--status-error-bg)] px-2.5 py-1.5 text-[11.5px] leading-snug text-[var(--status-error)]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !tokenInput.trim()}
                className="gh-pressable inline-flex h-[36px] w-full items-center justify-center gap-1.5 rounded-[7px] bg-[var(--cta-fill)] text-[12.5px] font-medium text-[var(--cta-ink)] transition hover:bg-[var(--cta-fill-hover)] disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{submitting ? m.pairing.verifying : m.pairing.connect}</span>
              </button>
            </form>
          )}
        </div>
      </main>

      <NekoCoreFooter prefix={m.pairing.madeWith} />
    </div>
  );
}

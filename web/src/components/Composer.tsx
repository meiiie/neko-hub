import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, ImagePlus, Loader2, Mic, Plus, Square, X } from 'lucide-react';
import { api } from '../api';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
import { useI18n } from '../i18n';
import type {
  AvailableModelInfo,
  ConfigOption,
  QueuedMessage,
  SavedPrompt,
  SlashCommandInfo,
  WorkspaceFileEntry,
} from '../types';
import {
  ContextRing,
  ModelAndEffortPopover,
  PermissionsPopover,
  type ComposerUsageInfo,
} from './composer/ComposerPopovers';
import { PromptVaultPopover } from './composer/PromptVaultPopover';
import { FileTypeBadge } from './FileTypeBadge';
import { QueuedMessagesBar } from './QueuedMessagesBar';

export interface PendingImage {
  id: string;
  mimeType: string;
  dataBase64: string;
  previewUrl?: string;
  name: string;
  status: 'processing' | 'ready' | 'error';
}

/** Finds an active `@query` mention token directly before the caret. */
function findActiveAtMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(?:^|\s)@([^\s@\[\]]*)$/.exec(before);
  if (!match) return null;
  const atIndex = before.lastIndexOf('@');
  if (atIndex < 0) return null;
  return { start: atIndex, query: match[1] };
}

export const Composer = memo(function Composer({
  prompt,
  onPromptChange,
  promptHistory = [],
  images,
  onAddImages,
  onRemoveImage,
  configOptions,
  availableModels,
  slashCommands,
  savedPrompts = [],
  contextPct,
  usageInfo,
  activeCwd,
  defaultMode,
  enterToSend = true,
  isRunning,
  queuedMessages = [],
  embedded = false,
  autoFocus = false,
  floatingSlot,
  onSend,
  onCancel,
  onSendQueuedNow,
  onUpdateQueued,
  onRemoveQueued,
  onMoveQueued,
  onConfigChange,
  onSelectModelAndEffort,
  onSelectSavedPrompt,
  onOpenPromptVault,
  onOpenUsageInspector,
}: {
  prompt: string;
  onPromptChange: (value: string) => void;
  promptHistory?: string[];
  images: PendingImage[];
  onAddImages: (files: File[]) => void;
  onRemoveImage: (index: number) => void;
  configOptions: ConfigOption[];
  availableModels?: AvailableModelInfo[];
  slashCommands: SlashCommandInfo[];
  savedPrompts?: SavedPrompt[];
  contextPct: number | null;
  usageInfo?: ComposerUsageInfo;
  activeCwd?: string | null;
  defaultMode?: string;
  enterToSend?: boolean;
  isRunning: boolean;
  queuedMessages?: QueuedMessage[];
  embedded?: boolean;
  autoFocus?: boolean;
  floatingSlot?: React.ReactNode;
  onSend: () => void;
  onCancel: () => void;
  onSendQueuedNow?: (id: string) => void;
  onUpdateQueued?: (id: string, text: string) => void;
  onRemoveQueued?: (id: string) => void;
  onMoveQueued?: (id: string, direction: 'up' | 'down') => void;
  onConfigChange: (opt: ConfigOption, value: string) => void;
  onSelectModelAndEffort?: (modelValue: string, effortValue?: string) => void;
  onSelectSavedPrompt?: (prompt: SavedPrompt) => void;
  onOpenPromptVault?: () => void;
  onOpenUsageInspector?: () => void;
}) {
  const { m } = useI18n();
  const composerInputId = useId();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [slashIdx, setSlashIdx] = useState(0);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [mentionFiles, setMentionFiles] = useState<WorkspaceFileEntry[]>([]);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [caretPos, setCaretPos] = useState(0);
  const [historyIdx, setHistoryIdx] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [formFocused, setFormFocused] = useState(false);
  const [openPopovers, setOpenPopovers] = useState({ model: false, mode: false, prompts: false });
  const anyPopoverOpen = openPopovers.model || openPopovers.mode || openPopovers.prompts;
  const anyPopoverOpenRef = useRef(false);
  anyPopoverOpenRef.current = anyPopoverOpen;
  const toolbarPressGuardRef = useRef(0);
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false
  );
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e: MediaQueryListEvent) => setIsCompactViewport(e.matches);
    setIsCompactViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
      if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
    };
  }, []);

  const { hasSpeech, listening, toggleVoice } = useVoiceDictation((spoken) => {
    onPromptChange(prompt ? `${prompt.trimEnd()} ${spoken}` : spoken);
  });

  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus();
  }, [autoFocus]);

  const activeMention = useMemo(() => findActiveAtMention(prompt, caretPos), [prompt, caretPos]);

  useEffect(() => {
    setMentionDismissed(false);
    if (!activeMention || !activeCwd) {
      setMentionFiles([]);
      setMentionLoading(false);
      return;
    }
    setMentionLoading(true);
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .workspaceFiles(activeCwd, activeMention.query, ctrl.signal)
        .then((res) => {
          setMentionFiles(res.files.slice(0, 8));
          setMentionIdx(0);
          setMentionLoading(false);
        })
        .catch(() => {
          setMentionLoading(false);
        });
    }, 65);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [activeMention, activeCwd]);

  const insertMention = (file: WorkspaceFileEntry) => {
    if (!activeMention) return;
    const before = prompt.slice(0, activeMention.start);
    const after = prompt.slice(caretPos);
    const inserted = `@[${file.path}] `;
    const next = `${before}${inserted}${after}`;
    onPromptChange(next);
    setMentionFiles([]);
    const nextCaret = before.length + inserted.length;
    setCaretPos(nextCaret);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const matchingSlash = useMemo(() => {
    if (!prompt.startsWith('/') || prompt.includes(' ') || slashCommands.length === 0) {
      return [];
    }
    const q = prompt.slice(1).toLowerCase();
    return slashCommands.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 8);
  }, [prompt, slashCommands]);

  const modelOption = configOptions.find((o) => o.id === 'model');
  const effortOption = configOptions.find((o) => o.id === 'thought_level');
  const modeOption = configOptions.find((o) => o.id === 'mode');
  const hasProcessingImages = images.some((img) => img.status === 'processing');
  const hasReadyImages = images.some((img) => img.status === 'ready');
  const canSend = (prompt.trim().length > 0 || hasReadyImages) && !hasProcessingImages;
  // Claude-style progressive mobile Composer: sleek single-row pill at rest, expands toolbar on focus/draft/images
  const mobileCollapsed =
    isCompactViewport &&
    !embedded &&
    !formFocused &&
    !anyPopoverOpen &&
    prompt.length === 0 &&
    images.length === 0 &&
    !listening;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    // Skip JS scrollHeight reflow when native CSS `field-sizing: content` is supported (non-collapsed mode)
    if (!mobileCollapsed && typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')) {
      el.style.height = '';
      return;
    }
    if (!prompt) {
      el.style.height = '';
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      el.style.height = 'auto';
      if (el.scrollHeight > 0) {
        el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [prompt, mobileCollapsed]);

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      onAddImages(files);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLFormElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) onAddImages(files);
  };

  const formNode = (
    <div className="relative w-full">
      {activeMention && activeCwd && !mentionDismissed && (
        <div
          role="listbox"
          aria-label={m.composer.mentionHeader}
          className="gh-popover-in absolute inset-x-0 bottom-full mb-2 z-30 rounded-xl bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-popover)]"
        >
          <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            {m.composer.mentionHeader}
          </div>
          {mentionFiles.length > 0 ? (
            mentionFiles.map((file, idx) => (
              <button
                key={file.path}
                type="button"
                role="option"
                aria-selected={idx === mentionIdx}
                onMouseEnter={() => setMentionIdx(idx)}
                onClick={() => insertMention(file)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition ${
                  idx === mentionIdx
                    ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <FileTypeBadge fileName={file.name} isDir={file.isDir} />
                <span className="shrink-0 font-medium text-[var(--ink-primary)]">{file.name}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--ink-muted)]">
                  {file.relativePath}
                </span>
              </button>
            ))
          ) : (
            <div className="px-2.5 py-2 text-[12px] text-[var(--ink-muted)]">
              {mentionLoading ? m.composer.mentionLoading : m.composer.mentionEmpty(activeMention.query)}
            </div>
          )}
        </div>
      )}

      {matchingSlash.length > 0 && !(activeMention && activeCwd && !mentionDismissed) && (
        <div
          role="listbox"
          aria-label={m.composer.commandsHeader}
          className="gh-popover-in absolute inset-x-0 bottom-full mb-2 z-30 rounded-xl bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-popover)]"
        >
          <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            {m.composer.commandsHeader}
          </div>
          {matchingSlash.map((cmd, idx) => (
            <button
              key={cmd.name}
              type="button"
              role="option"
              aria-selected={idx === slashIdx}
              onMouseEnter={() => setSlashIdx(idx)}
              onClick={() => {
                onPromptChange(`/${cmd.name} `);
                textareaRef.current?.focus();
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition ${
                idx === slashIdx
                  ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span className="shrink-0 font-mono font-medium text-[var(--ink-primary)]">
                /{cmd.name}
              </span>
              <span className="min-w-0 truncate text-[11.5px] text-[var(--ink-muted)]">
                {cmd.description}
              </span>
            </button>
          ))}
        </div>
      )}

      {queuedMessages.length > 0 && onSendQueuedNow && onUpdateQueued && onRemoveQueued && (
        <QueuedMessagesBar
          items={queuedMessages}
          onSendNow={onSendQueuedNow}
          onUpdate={onUpdateQueued}
          onRemove={onRemoveQueued}
          onMove={onMoveQueued}
        />
      )}

      <form
        data-composer-collapsed={mobileCollapsed ? 'true' : 'false'}
        onFocus={() => {
          if (blurTimerRef.current !== null) {
            window.clearTimeout(blurTimerRef.current);
            blurTimerRef.current = null;
          }
          setFormFocused(true);
        }}
        onBlur={(e) => {
          const formEl = e.currentTarget;
          const nextTarget = e.relatedTarget as Node | null;
          if (nextTarget && formEl.contains(nextTarget)) return;
          if (anyPopoverOpenRef.current || Date.now() < toolbarPressGuardRef.current) return;
          if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
          blurTimerRef.current = window.setTimeout(() => {
            blurTimerRef.current = null;
            if (anyPopoverOpenRef.current || Date.now() < toolbarPressGuardRef.current) return;
            if (!formEl.contains(document.activeElement)) {
              setFormFocused(false);
            }
          }, isCompactViewport ? 160 : 120);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) onSend();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={handleDrop}
        className={`gh-composer-surface relative ${
          embedded
            ? 'rounded-[20px] sm:rounded-[12px] border border-[var(--border-subtle)] sm:border-[var(--border-strong)]/80 bg-[var(--bg-composer)]'
            : mobileCollapsed
              ? 'rounded-[26px] sm:rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-composer)] shadow-[var(--composer-halo)]'
              : 'rounded-[24px] sm:rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-composer)] shadow-[var(--composer-halo)]'
        } ${dragging ? 'border-[#3b82f6] ring-2 ring-[#3b82f6]/25' : ''}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            const files = e.target.files;
            if (files && files.length > 0) onAddImages(Array.from(files));
            e.target.value = '';
          }}
          className="hidden"
        />

        {dragging && (
          <div className="pointer-events-none absolute inset-1.5 z-20 flex items-center justify-center gap-2 rounded-[10px] border border-dashed border-[#3b82f6]/70 bg-[var(--bg-elevated)]/92 text-[12.5px] font-medium text-[var(--ink-primary)] backdrop-blur-xs">
            <ImagePlus className="h-4 w-4 text-[#3b82f6]" />
            <span>{m.composer.dropImagesHint}</span>
          </div>
        )}

        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3 pb-0.5">
            {images.map((img, i) => {
              const thumbSrc =
                img.previewUrl || (img.dataBase64 ? `data:${img.mimeType};base64,${img.dataBase64}` : '');
              return (
                <div
                  key={img.id || `${img.name}-${i}`}
                  title={img.name}
                  data-img-status={img.status}
                  className="group relative h-[64px] w-[64px] sm:h-12 sm:w-12 overflow-hidden rounded-xl sm:rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xs"
                >
                  {thumbSrc && (
                    <img
                      src={thumbSrc}
                      alt={img.name}
                      className={`h-full w-full object-cover transition-opacity duration-200 ${
                        img.status === 'processing' ? 'opacity-55 scale-[1.02]' : 'opacity-100'
                      }`}
                    />
                  )}
                  {img.status === 'processing' && (
                    <div
                      role="status"
                      aria-label={m.iosInstaller.processing}
                      className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35"
                    >
                      <Loader2 className="h-5 w-5 sm:h-4 sm:w-4 animate-spin text-white" />
                    </div>
                  )}
                  {img.status === 'error' && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-red-950/60">
                      <AlertCircle className="h-5 w-5 sm:h-4 sm:w-4 text-red-300" />
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={m.composer.removeImage}
                    onClick={() => onRemoveImage(i)}
                    className="absolute right-1 top-1 sm:right-0.5 sm:top-0.5 inline-flex h-5 w-5 sm:h-4.5 sm:w-4.5 items-center justify-center rounded-full bg-black/75 text-white opacity-95 transition hover:bg-black sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    <X className="h-3 w-3 sm:h-2.5 sm:w-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Input row: dead-center 50px Claude-style pill when collapsed; expands seamlessly with same textarea mounted */}
        <div
          className={
            mobileCollapsed ? 'flex items-center gap-1.5 px-1.5 py-1.5 sm:block sm:p-0' : 'block'
          }
        >
          {mobileCollapsed && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title={m.composer.attachImageTitle}
              aria-label={m.composer.attachImage}
              className="gh-pressable inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-[var(--bg-hover)]/85 text-[var(--ink-primary)] hover:bg-[var(--bg-active)] sm:hidden"
            >
              <Plus className="h-[19px] w-[19px]" strokeWidth={1.85} />
            </button>
          )}

          <label htmlFor={composerInputId} className="visually-hidden">
            {m.composer.sendMessage}
          </label>
          <textarea
            id={composerInputId}
            ref={textareaRef}
            value={prompt}
            onChange={(e) => {
              onPromptChange(e.target.value);
              setHistoryIdx(null);
              setCaretPos(e.target.selectionStart ?? e.target.value.length);
              setSlashIdx(0);
            }}
            onSelect={(e) => {
              setCaretPos((e.target as HTMLTextAreaElement).selectionStart ?? prompt.length);
            }}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (mentionFiles.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setMentionIdx((i) => (i + 1) % mentionFiles.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setMentionIdx((i) => (i - 1 + mentionFiles.length) % mentionFiles.length);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  insertMention(mentionFiles[mentionIdx]);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setMentionFiles([]);
                  setMentionDismissed(true);
                  return;
                }
              }

              if (matchingSlash.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashIdx((i) => (i + 1) % matchingSlash.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashIdx((i) => (i - 1 + matchingSlash.length) % matchingSlash.length);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  onPromptChange(`/${matchingSlash[slashIdx].name} `);
                  return;
                }
              }

              if (
                promptHistory.length > 0 &&
                !e.shiftKey &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey
              ) {
                if (
                  e.key === 'ArrowUp' &&
                  (prompt.length === 0 || historyIdx !== null) &&
                  (e.currentTarget.selectionStart ?? 0) === 0
                ) {
                  e.preventDefault();
                  const nextIdx =
                    historyIdx === null ? promptHistory.length - 1 : Math.max(0, historyIdx - 1);
                  setHistoryIdx(nextIdx);
                  onPromptChange(promptHistory[nextIdx]);
                  return;
                }
                if (e.key === 'ArrowDown' && historyIdx !== null) {
                  e.preventDefault();
                  if (historyIdx >= promptHistory.length - 1) {
                    setHistoryIdx(null);
                    onPromptChange('');
                  } else {
                    const nextIdx = historyIdx + 1;
                    setHistoryIdx(nextIdx);
                    onPromptChange(promptHistory[nextIdx]);
                  }
                  return;
                }
              }

              const shouldSubmit = enterToSend
                ? e.key === 'Enter' && !e.shiftKey
                : e.key === 'Enter' && (e.ctrlKey || e.metaKey);
              if (shouldSubmit) {
                e.preventDefault();
                if (canSend) {
                  setHistoryIdx(null);
                  onSend();
                }
              }
            }}
            rows={1}
            placeholder={isCompactViewport ? m.composer.placeholderCompact : m.composer.placeholder}
            className={`block w-full resize-none bg-transparent text-[16px] sm:text-[13.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]/85 outline-none ${
              mobileCollapsed
                ? 'h-[38px] min-h-[38px] flex-1 overflow-hidden whitespace-nowrap px-1.5 py-[7px] leading-[24px] sm:h-auto sm:min-h-[44px] sm:whitespace-normal sm:px-3.5 sm:pt-3 sm:pb-1.5 sm:leading-[1.48]'
                : 'gh-composer-autosize min-h-[46px] sm:min-h-[44px] px-4 sm:px-3.5 pt-3 pb-1.5 leading-[1.48]'
            }`}
          />

          {mobileCollapsed && (
            <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
              {hasSpeech && (
                <button
                  type="button"
                  onClick={toggleVoice}
                  title={m.composer.startVoice}
                  aria-label={m.composer.startVoice}
                  className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[var(--bg-hover)]/85 text-[var(--ink-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--ink-primary)]"
                >
                  <Mic className="h-[18px] w-[18px]" strokeWidth={1.85} />
                </button>
              )}
              {isRunning ? (
                <>
                  {canSend && (
                    <button
                      type="submit"
                      title={m.composer.queueMessage}
                      aria-label={m.composer.queueMessage}
                      className="gh-pressable inline-flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#3b82f6] text-white shadow-[0_2px_10px_rgba(59,130,246,0.35)] hover:bg-[#60a5fa]"
                    >
                      <ArrowRight className="h-[18px] w-[18px]" strokeWidth={2.1} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onCancel}
                    title={m.composer.stopTurn}
                    aria-label={m.composer.stopTurn}
                    className="gh-pressable relative inline-flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#dc2626] text-white shadow-xs hover:bg-[#ef4444]"
                  >
                    <span className="absolute inset-0 rounded-full ring-2 ring-[#ef4444]/35 animate-pulse" />
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label={m.composer.sendMessage}
                  className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[var(--bg-composer-idle-btn)] text-[var(--ink-muted)] disabled:opacity-80"
                >
                  <ArrowRight className="h-[18px] w-[18px]" strokeWidth={2.1} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Expanded Action Row: inner padding sits INSIDE the collapsible wrapper so collapsed height is exactly 0px */}
        <div
          className="gh-composer-toolbar-collapse sm:block"
          data-expanded={mobileCollapsed ? 'false' : 'true'}
          onPointerDownCapture={() => {
            // On iOS Safari/WKWebView, tapping a toolbar button blurs <textarea> with relatedTarget=null.
            // Guard against premature collapse so Model / Permissions / Prompts taps always register.
            toolbarPressGuardRef.current = Date.now() + 650;
            if (blurTimerRef.current !== null) {
              window.clearTimeout(blurTimerRef.current);
              blurTimerRef.current = null;
            }
            setFormFocused(true);
          }}
        >
          <div>
            <div className="flex min-w-0 items-center justify-between gap-1.5 px-2.5 pb-2.5 pt-1 sm:px-2 sm:pb-2 sm:pt-0.5">
              <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-0.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title={m.composer.attachImageTitle}
                  aria-label={m.composer.attachImage}
                  className="gh-pressable inline-flex h-[36px] w-[36px] sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full sm:rounded-lg bg-[var(--bg-hover)]/85 sm:bg-transparent text-[var(--ink-primary)] sm:text-[var(--ink-secondary)] transition hover:bg-[var(--bg-active)] sm:hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                >
                  <Plus className="h-[18px] w-[18px] sm:h-4 sm:w-4" strokeWidth={1.85} />
                </button>

              {onSelectSavedPrompt && onOpenPromptVault && (
                <PromptVaultPopover
                  prompts={savedPrompts}
                  onSelect={(item) => {
                    onSelectSavedPrompt(item);
                    window.requestAnimationFrame(() => textareaRef.current?.focus());
                  }}
                  onOpenVault={onOpenPromptVault}
                  onOpenChange={(isOpen) =>
                    setOpenPopovers((prev) => (prev.prompts === isOpen ? prev : { ...prev, prompts: isOpen }))
                  }
                />
              )}

              {modelOption ? (
                <ModelAndEffortPopover
                  modelOption={modelOption}
                  effortOption={effortOption}
                  availableModels={availableModels}
                  usageInfo={usageInfo}
                  onSelectModel={(val) => onConfigChange(modelOption, val)}
                  onSelectEffort={
                    effortOption ? (val) => onConfigChange(effortOption, val) : undefined
                  }
                  onSelectModelAndEffort={onSelectModelAndEffort}
                  onOpenUsageInspector={onOpenUsageInspector}
                  onOpenChange={(isOpen) =>
                    setOpenPopovers((prev) => (prev.model === isOpen ? prev : { ...prev, model: isOpen }))
                  }
                />
              ) : (
                <span className="inline-flex min-h-[32px] sm:min-h-[28px] items-center rounded-full px-2.5 text-[12.5px] sm:text-[12px] text-[var(--ink-muted)] animate-pulse">
                  {m.composer.loadingModels}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1">
              {modeOption && (
                <PermissionsPopover
                  option={modeOption}
                  defaultMode={defaultMode}
                  onSelect={(val) => onConfigChange(modeOption, val)}
                  onOpenChange={(isOpen) =>
                    setOpenPopovers((prev) => (prev.mode === isOpen ? prev : { ...prev, mode: isOpen }))
                  }
                />
              )}

              {contextPct !== null && <ContextRing pct={contextPct} />}

              {hasSpeech && (
                <button
                  type="button"
                  onClick={toggleVoice}
                  title={listening ? m.composer.stopVoice : m.composer.startVoice}
                  aria-label={m.composer.startVoice}
                  className={`inline-flex h-[36px] w-[36px] sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full transition ${
                    listening
                      ? 'bg-[var(--status-error-bg)] text-[var(--status-error)]'
                      : 'bg-[var(--bg-hover)]/85 sm:bg-transparent text-[var(--ink-secondary)] sm:text-[var(--ink-muted)] hover:bg-[var(--bg-active)] sm:hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {listening ? (
                    <svg viewBox="0 0 14 14" className="h-4 w-4 sm:h-3.5 sm:w-3.5" fill="currentColor" aria-hidden="true">
                      <rect x="2" y="3" width="2" height="8" rx="1" className="gh-eq-bar" style={{ animationDelay: '0ms' }} />
                      <rect x="6" y="2" width="2" height="10" rx="1" className="gh-eq-bar" style={{ animationDelay: '180ms' }} />
                      <rect x="10" y="4" width="2" height="7" rx="1" className="gh-eq-bar" style={{ animationDelay: '340ms' }} />
                    </svg>
                  ) : (
                    <Mic className="h-[18px] w-[18px] sm:h-3.5 sm:w-3.5" strokeWidth={1.85} />
                  )}
                </button>
              )}

              {isRunning ? (
                <>
                  {canSend && (
                    <button
                      type="submit"
                      data-composer-queue-send
                      title={m.composer.queueMessage}
                      aria-label={m.composer.queueMessage}
                      className="gh-pressable inline-flex h-[36px] w-[36px] sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full bg-[#3b82f6] text-white shadow-[0_2px_10px_rgba(59,130,246,0.35)] hover:bg-[#60a5fa]"
                    >
                      <ArrowRight className="h-[17px] w-[17px] sm:h-3.5 sm:w-3.5" strokeWidth={2.1} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onCancel}
                    title={m.composer.stopTurn}
                    aria-label={m.composer.stopTurn}
                    className="gh-pressable relative inline-flex h-[36px] w-[36px] sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full bg-[#dc2626] text-white shadow-xs hover:bg-[#ef4444]"
                  >
                    <span className="absolute inset-0 rounded-full ring-2 ring-[#ef4444]/35 animate-pulse" />
                    <Square className="h-3 w-3 sm:h-2.5 sm:w-2.5 fill-current" />
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  data-composer-send
                  title={
                    hasProcessingImages
                      ? m.iosInstaller.processing
                      : enterToSend
                        ? m.composer.sendTitleEnter
                        : m.composer.sendTitleCtrlEnter
                  }
                  aria-label={hasProcessingImages ? m.iosInstaller.processing : m.composer.sendMessage}
                  className={`gh-pressable inline-flex h-[36px] w-[36px] sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full transition-all duration-150 ease-[var(--ease-out-expo)] ${
                    canSend
                      ? 'scale-100 bg-[#3b82f6] text-white shadow-[0_2px_10px_rgba(59,130,246,0.35)] hover:bg-[#60a5fa]'
                      : 'scale-[0.96] bg-[var(--bg-composer-idle-btn)] text-[var(--ink-muted)]'
                  }`}
                >
                  {hasProcessingImages ? (
                    <Loader2 className="h-[17px] w-[17px] sm:h-3.5 sm:w-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="h-[17px] w-[17px] sm:h-3.5 sm:w-3.5" strokeWidth={2.1} />
                  )}
                </button>
              )}
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );

  if (embedded) return formNode;

  return (
    <div className="gh-composer-dock relative shrink-0 bg-[var(--bg-canvas)] px-3.5 sm:px-6 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:rounded-b-[12px]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-7 h-7 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/70 to-transparent"
      />
      {floatingSlot && (
        <div className="pointer-events-none absolute inset-x-3.5 sm:inset-x-6 -top-10 z-20 flex justify-center">
          <div className="flex w-full max-w-[720px] justify-end pr-0.5">{floatingSlot}</div>
        </div>
      )}
      <div className="mx-auto w-full max-w-[720px]">{formNode}</div>
    </div>
  );
});

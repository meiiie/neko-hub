import { memo, useCallback, useMemo } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import {
  createSafeMarkedTokenizer,
  healPartialMarkdown,
  splitStreamingBlocks,
} from '../domain/markdown-stream';
import { getMessages, resolveInitialLocale, type Locale, useI18n } from '../i18n';
import { copyTextUniversal, triggerNativeHaptic } from '../lib/nativeBridge';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('shell', bash);
hljs.registerLanguage('powershell', bash);
hljs.registerLanguage('ps1', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('diff', diff);
hljs.registerLanguage('go', go);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('jsx', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('md', markdown);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('text', plaintext);
hljs.registerLanguage('python', python);
hljs.registerLanguage('py', python);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('rs', rust);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('tsx', typescript);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('svg', xml);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('yml', yaml);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

let activeRenderLocale: Locale = 'vi';

function isLocalFileHref(href: string): boolean {
  const trimmed = href.trim();
  if (/^file:\/\//i.test(trimmed)) return true;
  if (/^[a-zA-Z]:[\\/]/.test(trimmed)) return true;
  if (/^\/(?:Users|home|var|tmp|mnt|Volumes|opt|srv|etc)\//.test(trimmed)) return true;
  return false;
}

const renderer = {
  code({ text, lang }: { text: string; lang?: string }) {
    const rawLang = (lang || '').trim().toLowerCase();
    const safeLang = rawLang.replace(/[^a-z0-9_+#.-]/g, '') || 'text';
    let highlighted: string;
    try {
      if (rawLang && hljs.getLanguage(rawLang)) {
        highlighted = hljs.highlight(text, { language: rawLang }).value;
      } else {
        highlighted = escapeHtml(text);
      }
    } catch {
      highlighted = escapeHtml(text);
    }
    const labels = getMessages(activeRenderLocale).timeline;
    return `<div class="gh-code-wrap"><div class="gh-code-header"><span class="font-mono">${safeLang}</span><div class="gh-code-actions"><button type="button" class="gh-code-btn" data-wrap-code="1" title="${labels.codeWrapTitle}">${labels.codeWrap}</button><button type="button" class="gh-code-copy gh-code-btn" data-copy-code="1">${labels.codeCopy}</button></div></div><pre><code class="hljs">${highlighted}</code></pre></div>`;
  },
  codespan({ text }: { text: string }) {
    const escaped = escapeHtml(text);
    const shortClass = text.length <= 28 && !text.includes(' ') ? ' class="gh-code-short"' : '';
    return `<code${shortClass}>${escaped}</code>`;
  },
  link({ href, title, text }: { href: string; title?: string | null; text: string }) {
    const safeHref = (href || '#').replace(/"/g, '&quot;');
    const titleAttr = title ? ` title="${title.replace(/"/g, '&quot;')}"` : '';
    if (isLocalFileHref(href || '')) {
      return `<a href="#local-file" data-local-file="${safeHref}"${titleAttr}>${text}</a>`;
    }
    const isExternal = /^https?:\/\//i.test(href || '');
    const extra = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${safeHref}"${titleAttr}${extra}>${text}</a>`;
  },
  blockquote(this: { parser: { parse: (tokens: unknown[]) => string } }, token: { tokens: unknown[] }) {
    const body = this.parser.parse(token.tokens);
    const alertMatch = /^\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:<br\s*\/?>|\s)*/i.exec(body);
    if (alertMatch) {
      const kind = alertMatch[1].toUpperCase();
      const cleaned = body.replace(alertMatch[0], '<p>');
      return `<blockquote class="gh-alert gh-alert-${kind.toLowerCase()}"><div class="gh-alert-title">${kind}</div>${cleaned}</blockquote>`;
    }
    return `<blockquote>${body}</blockquote>`;
  },
  table(this: { parser: { parseInline: (tokens: unknown[]) => string } }, token: { header: { tokens: unknown[] }[]; rows: { tokens: unknown[] }[][] }) {
    const headCells = token.header
      .map((cell) => `<th>${this.parser.parseInline(cell.tokens)}</th>`)
      .join('');
    const bodyRows = token.rows
      .map(
        (row) =>
          `<tr>${row.map((cell) => `<td>${this.parser.parseInline(cell.tokens)}</td>`).join('')}</tr>`
      )
      .join('');
    return `<div class="gh-table-wrap gh-scroll-fade-x" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
  },
};

const markedInstance = new Marked({ gfm: true, breaks: true });
markedInstance.use({
  renderer: renderer as never,
  tokenizer: createSafeMarkedTokenizer() as never,
});

// Bounded LRU HTML cache for completed markdown blocks: eliminates redundant
// marked + highlight.js + DOMPurify CPU work during session switches, streaming, and upward reveals.
const MAX_MD_CACHE = 512;
const markdownHtmlCache = new Map<string, string>();

function renderSanitizedMarkdown(input: string, cacheable: boolean, locale: Locale): string {
  const cacheKey = `${locale}\0${input}`;
  if (cacheable) {
    const hit = markdownHtmlCache.get(cacheKey);
    if (hit !== undefined) {
      markdownHtmlCache.delete(cacheKey);
      markdownHtmlCache.set(cacheKey, hit);
      return hit;
    }
  }
  activeRenderLocale = locale;
  const rendered = markedInstance.parse(input) as string;
  const clean = DOMPurify.sanitize(rendered, {
    ADD_ATTR: [
      'target',
      'rel',
      'data-copy-code',
      'data-wrap-code',
      'data-local-file',
      'class',
      'title',
      'tabindex',
      'role',
      'aria-label',
    ],
  });
  if (cacheable) {
    if (markdownHtmlCache.size >= MAX_MD_CACHE) {
      const oldest = markdownHtmlCache.keys().next().value;
      if (oldest !== undefined) markdownHtmlCache.delete(oldest);
    }
    markdownHtmlCache.set(cacheKey, clean);
  }
  return clean;
}

/**
 * Pre-warms completed markdown strings in small browser-idle chunks so upward infinite
 * scroll and instant session switches hit `markdownHtmlCache` in ~0.01 ms with zero jank.
 */
export function prewarmMarkdownBlocks(texts: string[]): () => void {
  const locale = resolveInitialLocale();
  const queue = texts.filter((t) => t && !markdownHtmlCache.has(`${locale}\0${t}`));
  if (queue.length === 0) return () => undefined;

  let cancelled = false;
  let idx = 0;
  let handle: number | null = null;
  const ric = (
    window as unknown as {
      requestIdleCallback?: (cb: (d: { timeRemaining: () => number }) => void) => number;
      cancelIdleCallback?: (id: number) => void;
    }
  ).requestIdleCallback;
  const cic = (
    window as unknown as {
      cancelIdleCallback?: (id: number) => void;
    }
  ).cancelIdleCallback;

  const step = (deadline?: { timeRemaining: () => number }) => {
    if (cancelled) return;
    const start = performance.now();
    while (idx < queue.length) {
      if (deadline ? deadline.timeRemaining() < 6 : performance.now() - start > 8) break;
      renderSanitizedMarkdown(queue[idx], true, locale);
      idx += 1;
    }
    if (!cancelled && idx < queue.length) {
      handle = ric ? ric(step) : window.setTimeout(() => step(), 24);
    }
  };

  handle = ric ? ric(step) : window.setTimeout(() => step(), 60);
  return () => {
    cancelled = true;
    if (handle !== null) {
      if (ric && cic) cic(handle);
      else window.clearTimeout(handle);
    }
  };
}

const MarkdownBlock = memo(function MarkdownBlock({ html }: { html: string }) {
  return <div className="gh-md-block" dangerouslySetInnerHTML={{ __html: html }} />;
});

export const MarkdownView = memo(function MarkdownView({
  text,
  isStreaming = false,
}: {
  text: string;
  isStreaming?: boolean;
}) {
  const { locale, m } = useI18n();
  const staticHtml = useMemo(
    () => (isStreaming ? '' : renderSanitizedMarkdown(text, true, locale)),
    [text, isStreaming, locale]
  );
  const streamBlocks = useMemo(() => {
    if (!isStreaming) return null;
    const { completed, active } = splitStreamingBlocks(text);
    const completedHtml = completed.map((blk) => renderSanitizedMarkdown(blk, true, locale));
    const activeHtml = active
      ? renderSanitizedMarkdown(healPartialMarkdown(active), false, locale)
      : '';
    return { completedHtml, activeHtml };
  }, [text, isStreaming, locale]);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      const localLink = target?.closest('a[data-local-file], a[href^="file:"]') as HTMLAnchorElement | null;
      if (localLink) {
        e.preventDefault();
        const rawHref = localLink.getAttribute('data-local-file') || localLink.getAttribute('href') || '';
        if (rawHref) {
          triggerNativeHaptic('light');
          window.dispatchEvent(new CustomEvent('gh:open-local-file', { detail: { href: rawHref } }));
        }
        return;
      }
      const wrapBtn = target?.closest('button[data-wrap-code]') as HTMLButtonElement | null;
      if (wrapBtn) {
        const wrap = wrapBtn.closest('.gh-code-wrap');
        if (wrap) {
          const nextWrapped = wrap.classList.toggle('gh-code-wrapped');
          wrapBtn.setAttribute('data-active', nextWrapped ? '1' : '0');
        }
        return;
      }
      const btn = target?.closest('button[data-copy-code]') as HTMLButtonElement | null;
      if (!btn) return;
      const wrap = btn.closest('.gh-code-wrap');
      const code = wrap?.querySelector('pre code')?.textContent ?? '';
      if (!code) return;
      void copyTextUniversal(code).then((ok) => {
        if (!ok) return;
        const prev = btn.textContent;
        btn.textContent = `✓ ${m.timeline.codeCopied}`;
        btn.classList.add('gh-code-copied');
        window.setTimeout(() => {
          btn.textContent = prev || m.timeline.codeCopy;
          btn.classList.remove('gh-code-copied');
        }, 1500);
      });
    },
    [m.timeline.codeCopied, m.timeline.codeCopy]
  );

  if (isStreaming && streamBlocks) {
    return (
      <div className="gh-prose gh-prose-streaming" onClick={handleClick}>
        {streamBlocks.completedHtml.map((blkHtml, idx) => (
          <MarkdownBlock key={idx} html={blkHtml} />
        ))}
        {streamBlocks.activeHtml && <MarkdownBlock html={streamBlocks.activeHtml} />}
      </div>
    );
  }

  return (
    <div
      className="gh-prose"
      onClick={handleClick}
      dangerouslySetInnerHTML={{ __html: staticHtml }}
    />
  );
});

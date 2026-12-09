import assert from 'node:assert/strict';
import test from 'node:test';
import { Marked } from 'marked';
import { buildContextualDiffLines, computeLineDiffCounts } from './diff.ts';
import {
  createSafeMarkedTokenizer,
  healPartialMarkdown,
  splitStreamingBlocks,
} from './markdown-stream.ts';
import {
  buildModelMenuEntries,
  formatModelDisplayName,
  formatModelTriggerDisplay,
  modelSupportsThinkingEffort,
} from './model-catalog.ts';
import { formatDuration, formatRelativeTime } from './time.ts';
import { describeToolCall, parseUserMessageParts } from './tool-descriptor.ts';
import {
  estimateVisualLines,
  extractSessionFileChanges,
  extractThoughtHeadline,
  groupTimelineIntoTurns,
  searchSessionTurns,
  stripInternalButlerBrief,
} from './turn-grouping.ts';
import type { AvailableModelInfo, ConfigOption, TimelineItem } from '../types.ts';

test('computeLineDiffCounts trims unchanged outer prefix and suffix', () => {
  const res = computeLineDiffCounts('a\nb\nc\nd', 'a\nx\ny\nz\nd');
  assert.deepEqual(res, { added: 3, removed: 2 });
});

test('buildContextualDiffLines preserves 2 lines of surrounding context and emits ellipsis', () => {
  const oldText = ['1', '2', '3', '4', 'old', '5', '6', '7', '8'].join('\n');
  const newText = ['1', '2', '3', '4', 'new', '5', '6', '7', '8'].join('\n');
  const lines = buildContextualDiffLines(oldText, newText);
  assert.equal(lines[0].kind, 'ellipsis');
  assert.equal(lines.filter((l) => l.kind === 'context').length, 4);
  assert.equal(lines.filter((l) => l.kind === 'del').length, 1);
  assert.equal(lines.filter((l) => l.kind === 'add').length, 1);
  assert.equal(lines[lines.length - 1].kind, 'ellipsis');
});

test('parseUserMessageParts extracts Windows and POSIX @[file] mentions cleanly', () => {
  const parts = parseUserMessageParts('Read @[E:\\Sach\\Test\\app.tsx] and @[src/lib.rs] now');
  assert.deepEqual(parts, [
    { kind: 'text', value: 'Read ' },
    { kind: 'file', path: 'E:\\Sach\\Test\\app.tsx', name: 'app.tsx' },
    { kind: 'text', value: ' and ' },
    { kind: 'file', path: 'src/lib.rs', name: 'lib.rs' },
    { kind: 'text', value: ' now' },
  ]);
});

test('splitStreamingBlocks keeps blank lines inside code fences intact while splitting outer prose', () => {
  const md = [
    'Intro paragraph',
    '',
    '```ts',
    'const a = 1;',
    '',
    'const b = 2;',
    '```',
    '',
    'Trailing streaming line',
  ].join('\n');
  const { completed, active } = splitStreamingBlocks(md);
  assert.equal(completed.length, 2);
  assert.equal(completed[0], 'Intro paragraph');
  assert.ok(completed[1].includes('const a = 1;\n\nconst b = 2;'));
  assert.equal(active, 'Trailing streaming line');
});

test('healPartialMarkdown closes odd triple-backtick code fences safely', () => {
  assert.equal(healPartialMarkdown('```rs\nlet x = 1;'), '```rs\nlet x = 1;\n```');
  assert.equal(healPartialMarkdown('```rs\nlet x = 1;\n```'), '```rs\nlet x = 1;\n```');
});

test('groupTimelineIntoTurns groups activity clusters, caches by WeakMap, and aggregates file changes', () => {
  const items: TimelineItem[] = [
    {
      id: 'u1',
      stepIndex: 0,
      timestamp: '2026-11-26T10:00:00Z',
      payload: { kind: 'user_message', text: 'Fix bug' },
    },
    {
      id: 'tc-focus',
      stepIndex: 1,
      timestamp: '2026-11-26T10:00:01Z',
      payload: {
        kind: 'tool_call',
        tool: { id: 'f1', name: 'update_focus', input: { focus: 'Patching core' } },
      },
    },
    {
      id: 'tc-edit',
      stepIndex: 2,
      timestamp: '2026-11-26T10:00:04Z',
      payload: {
        kind: 'tool_call',
        tool: {
          id: 'e1',
          name: 'edit_file',
          input: { Path: 'src/main.rs', Target: 'old', Replacement: 'new1\nnew2' },
        },
      },
    },
    {
      id: 'asst-1',
      stepIndex: 3,
      timestamp: '2026-11-26T10:00:06Z',
      payload: { kind: 'assistant_message', text: 'All done!', model: 'gemini-4-neon-xhigh' },
    },
  ];

  const turns1 = groupTimelineIntoTurns(items);
  const turns2 = groupTimelineIntoTurns(items);
  assert.strictEqual(turns1, turns2, 'WeakMap cache must return exact same reference');
  assert.equal(turns1.length, 1);
  assert.equal(turns1[0].totalAdded, 2);
  assert.equal(turns1[0].totalRemoved, 1);
  assert.equal(turns1[0].segments[0].kind, 'activity');

  const changes1 = extractSessionFileChanges(turns1);
  const changes2 = extractSessionFileChanges(turns1);
  assert.strictEqual(changes1, changes2);
  assert.equal(changes1.length, 1);
  assert.equal(changes1[0].fileName, 'main.rs');
});

test('describeToolCall respects backend diffStats when write_file Content was compacted', () => {
  const described = describeToolCall({
    id: 'w1',
    name: 'write_file',
    input: { Path: 'crates/app/src/lib.rs', Overwrite: false },
    diffStats: { added: 142, removed: 0, isNewFile: true },
  });
  assert.equal(described.verb, 'Created');
  assert.equal(described.linesAdded, 142);
  assert.equal(described.fileName, 'lib.rs');
});

test('time formatters handle durations and relative timestamps cleanly', () => {
  assert.equal(formatDuration(0), null);
  assert.equal(formatDuration(45), '45s');
  assert.equal(formatDuration(125), '2m 5s');
  assert.equal(formatRelativeTime(new Date().toISOString()), 'now');
});

test('model-catalog derives efforts, defaults, and Orchestrator groups 100% dynamically for any account', () => {
  const sampleModelOpt: ConfigOption = {
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue: 'gemini-5-nova',
    options: [
      { value: 'gemini-5-nova', name: 'Gemini 5 Nova' },
      { value: 'gemini-5-lite', name: 'Gemini 5 Lite' },
      { value: 'custom-orchestrator-nova', name: 'Orchestrator (Nova)' },
      { value: 'custom-orchestrator-lite', name: 'Orchestrator (Lite)' },
      { value: 'claude-sonnet-5', name: 'Claude Sonnet 5 (Thinking)' },
      { value: 'gpt-oss-200b-medium', name: 'GPT-OSS 200B (Medium)' },
    ],
  };
  const sampleEffortOpt: ConfigOption = {
    id: 'thought_level',
    name: 'Thinking Level',
    category: 'thought_level',
    currentValue: 'xhigh',
    options: [
      { value: 'low', name: 'Low' },
      { value: 'medium', name: 'Medium' },
      { value: 'high', name: 'High' },
      { value: 'xhigh', name: 'Extra High' },
    ],
  };
  const sampleAvailable: AvailableModelInfo[] = [
    { modelId: 'gemini-5-nova-high', name: 'Gemini 5 Nova (High)' },
    { modelId: 'gemini-5-nova-low', name: 'Gemini 5 Nova (Low)' },
    { modelId: 'gemini-5-nova-medium', name: 'Gemini 5 Nova (Medium)' },
    { modelId: 'gemini-5-nova-xhigh', name: 'Gemini 5 Nova (XHigh)' },
    { modelId: 'gemini-5-lite-medium', name: 'Gemini 5 Lite (Medium)' },
    { modelId: 'gemini-5-lite-low', name: 'Gemini 5 Lite (Low)' },
    { modelId: 'gemini-5-lite-high', name: 'Gemini 5 Lite (High)' },
    { modelId: 'claude-sonnet-5', name: 'Claude Sonnet 5 (Thinking)' },
    { modelId: 'gpt-oss-200b-medium', name: 'GPT-OSS 200B (Medium)' },
  ];

  const entries = buildModelMenuEntries(sampleModelOpt, sampleAvailable);
  assert.equal(entries.length, 5);
  assert.equal(entries[0].label, 'Gemini 5 Nova');
  assert.equal(entries[0].defaultEffortLabel, 'High');
  assert.deepEqual(entries[0].supportedEfforts, ['low', 'medium', 'high', 'xhigh']);

  const lite = entries.find((e) => e.value === 'gemini-5-lite');
  assert.equal(lite?.defaultEffortLabel, 'Medium');
  assert.deepEqual(lite?.supportedEfforts, ['low', 'medium', 'high']);

  const orch = entries.find((e) => e.label === 'Orchestrator');
  assert.ok(orch);
  assert.equal(orch.orchestratorVariants?.length, 2);
  assert.equal(orch.orchestratorVariants?.[0].label, 'Gemini 5 Nova');
  assert.deepEqual(orch.supportedEfforts, ['low', 'medium', 'high', 'xhigh']);

  assert.equal(modelSupportsThinkingEffort('gemini-5-nova', sampleAvailable, sampleModelOpt), true);
  assert.equal(modelSupportsThinkingEffort('claude-sonnet-5', sampleAvailable, sampleModelOpt), false);
  assert.equal(modelSupportsThinkingEffort('gpt-oss-200b-medium', sampleAvailable, sampleModelOpt), false);

  const novaTrigger = formatModelTriggerDisplay(sampleModelOpt, sampleEffortOpt, sampleAvailable);
  assert.equal(novaTrigger.primary, 'Gemini 5 Nova');
  assert.equal(novaTrigger.secondary, 'Extra High');

  const fixedTrigger = formatModelTriggerDisplay(
    { ...sampleModelOpt, currentValue: 'gpt-oss-200b-medium' },
    sampleEffortOpt,
    sampleAvailable
  );
  assert.equal(fixedTrigger.primary, 'GPT-OSS 200B (Medium)');
  assert.equal(fixedTrigger.secondary, null);
});

test('turn-grouping preserves chronological thought-tool interleaving and extracts clean headlines', () => {
  assert.equal(
    extractThoughtHeadline('**Analyzing `reissue-review.html`**: duplicate buttons found.\nMore detail'),
    'Analyzing reissue-review.html: duplicate buttons found.'
  );
  assert.equal(
    extractThoughtHeadline('### Checking backend logs before patching'),
    'Checking backend logs before patching'
  );

  const items: TimelineItem[] = [
    {
      id: 'u1',
      stepIndex: 0,
      timestamp: '2026-11-26T14:00:00Z',
      payload: { kind: 'user_message', text: 'Fix review page' },
    },
    {
      id: 'th1',
      stepIndex: 1,
      timestamp: '2026-11-26T14:00:04Z',
      payload: { kind: 'thinking', text: 'Inspecting `reissue.html` for duplicate buttons. Then editing.' },
    },
    {
      id: 'tc1',
      stepIndex: 2,
      timestamp: '2026-11-26T14:00:07Z',
      payload: {
        kind: 'tool_call',
        tool: { id: 'e1', name: 'edit_file', input: { Path: 'reissue.html', Target: 'a', Replacement: 'b' } },
      },
    },
    {
      id: 'th2',
      stepIndex: 3,
      timestamp: '2026-11-26T14:00:12Z',
      payload: { kind: 'thinking', text: 'Running unit tests to verify the patch works cleanly.' },
    },
    {
      id: 'a1',
      stepIndex: 4,
      timestamp: '2026-11-26T14:00:15Z',
      payload: { kind: 'assistant_message', text: 'Done!' },
    },
  ];

  const turns = groupTimelineIntoTurns(items);
  const seg = turns[0].segments[0];
  assert.equal(seg.kind, 'activity');
  assert.deepEqual(
    seg.steps.map((s) => s.kind),
    ['thought', 'tool', 'thought']
  );
  assert.equal(seg.thoughtSteps[0].thoughtIndex, 1);
  assert.equal(seg.thoughtSteps[0].durationSec, 4);
  assert.equal(seg.thoughtSteps[0].headline, 'Inspecting reissue.html for duplicate buttons.');
  assert.equal(seg.thoughtSteps[1].thoughtIndex, 2);
  assert.equal(seg.thoughtSteps[1].durationSec, 5);
});

test('estimateVisualLines and searchSessionTurns handle wrapped paragraphs and full-history lookup', () => {
  assert.equal(estimateVisualLines('short line'), 1);
  assert.equal(estimateVisualLines('a'.repeat(700)), 11);
  assert.equal(estimateVisualLines('a'.repeat(850)), 13);

  const items: TimelineItem[] = [
    {
      id: 'u1',
      stepIndex: 0,
      timestamp: '2026-11-27T10:00:00Z',
      payload: { kind: 'user_message', text: 'Check SQLite WAL cache settings' },
    },
    {
      id: 'a1',
      stepIndex: 1,
      timestamp: '2026-11-27T10:00:05Z',
      payload: { kind: 'assistant_message', text: 'Updated SessionJsonCache with pre-compressed gzip.' },
    },
    {
      id: 'u2',
      stepIndex: 2,
      timestamp: '2026-11-27T10:01:00Z',
      payload: { kind: 'user_message', text: 'Now inspect auth token file' },
    },
    {
      id: 'tc2',
      stepIndex: 3,
      timestamp: '2026-11-27T10:01:04Z',
      payload: {
        kind: 'tool_call',
        tool: { id: 't2', name: 'read_file', input: { Path: 'crates/gravity-server/src/auth.rs' } },
      },
    },
    {
      id: 'a2',
      stepIndex: 4,
      timestamp: '2026-11-27T10:01:08Z',
      payload: { kind: 'assistant_message', text: 'Verified bearer token header.' },
    },
  ];
  const turns = groupTimelineIntoTurns(items);
  const gzipHits = searchSessionTurns(turns, 'gzip');
  assert.equal(gzipHits.length, 1);
  assert.equal(gzipHits[0].turnIndex, 1);
  assert.equal(gzipHits[0].source, 'assistant');
  assert.ok(gzipHits[0].snippet.includes('gzip'));

  const fileHits = searchSessionTurns(turns, 'auth.rs');
  assert.equal(fileHits.length, 1);
  assert.equal(fileHits[0].turnIndex, 2);
  assert.equal(fileHits[0].source, 'tool');
});

test('formatModelDisplayName turns raw backend slugs into clean human-readable labels', () => {
  const viEfforts = { low: 'Nhanh', medium: 'Vừa', high: 'Sâu', extraHigh: 'Tối đa' };
  assert.equal(formatModelDisplayName('gemini-4-neon-high', viEfforts), 'Gemini 4 Neon · Sâu');
  assert.equal(formatModelDisplayName('claude-opus-4-6-thinking', viEfforts), 'Claude Opus 4.6');
  assert.equal(formatModelDisplayName('gpt-oss-120b-medium', viEfforts), 'GPT OSS 120B · Vừa');
  assert.equal(formatModelDisplayName('Gemini 4 Neon', viEfforts), 'Gemini 4 Neon');
});

test('groupTimelineIntoTurns preserves structural sharing on completed prefix turns during live appends', () => {
  const initial: TimelineItem[] = [
    {
      id: 'inc-u1',
      stepIndex: 0,
      timestamp: '2026-11-28T01:00:00Z',
      payload: { kind: 'user_message', text: 'First turn' },
    },
    {
      id: 'inc-a1',
      stepIndex: 1,
      timestamp: '2026-11-28T01:00:05Z',
      payload: { kind: 'assistant_message', text: 'First answer' },
    },
    {
      id: 'inc-u2',
      stepIndex: 2,
      timestamp: '2026-11-28T01:01:00Z',
      payload: { kind: 'user_message', text: 'Second turn' },
    },
  ];
  const turnsBefore = groupTimelineIntoTurns(initial);
  assert.equal(turnsBefore.length, 2);

  const appended: TimelineItem[] = [
    ...initial,
    {
      id: 'inc-a2',
      stepIndex: 3,
      timestamp: '2026-11-28T01:01:06Z',
      payload: { kind: 'assistant_message', text: 'Second answer' },
    },
  ];
  const turnsAfter = groupTimelineIntoTurns(appended);
  assert.equal(turnsAfter.length, 2);
  assert.strictEqual(turnsAfter[0], turnsBefore[0]);
  assert.ok(turnsAfter[1] !== turnsBefore[1]);
  assert.equal(turnsAfter[1].segments.length, 1);
});

test('stripInternalButlerBrief hides internal Chief-of-Staff preamble and live snapshot from user bubbles', () => {
  const legacy =
    '[GRAVITYHUB CHIEF-OF-STAFF BRIEF]\nInternal rules...\n[/GRAVITYHUB CHIEF-OF-STAFF BRIEF]\n\nYêu cầu của chủ nhân:\nTóm tắt giúp tôi';
  assert.equal(stripInternalButlerBrief(legacy), 'Tóm tắt giúp tôi');

  const followUp =
    '[LIVE FLEET SNAPSHOT]\n- Máy tính: PC1\n[/LIVE FLEET SNAPSHOT]\n\nTin nhắn của chủ nhân:\nKiểm tra nhánh';
  assert.equal(stripInternalButlerBrief(followUp), 'Kiểm tra nhánh');

  assert.equal(stripInternalButlerBrief('Normal user message'), 'Normal user message');
});

test('healPartialMarkdown heals inline code, bold, partial links, tilde/4-backtick fences, and partial GFM tables', () => {
  assert.equal(healPartialMarkdown('Checking `cargo test'), 'Checking `cargo test`');
  assert.equal(healPartialMarkdown('Status is **running'), 'Status is **running**');
  assert.equal(healPartialMarkdown('Old ~~removed'), 'Old ~~removed~~');
  assert.equal(
    healPartialMarkdown('See [cdp_injector.rs](file:///E:/Sach/Test/GravityHub/crates'),
    'See cdp_injector.rs'
  );
  assert.equal(
    healPartialMarkdown('~~~~markdown\n```ts\nconst x = 1;'),
    '~~~~markdown\n```ts\nconst x = 1;\n~~~~'
  );
  assert.equal(
    healPartialMarkdown('| Harness | Status |'),
    '| Harness | Status |\n| --- | --- |'
  );
  // Already-closed formatting stays untouched
  assert.equal(healPartialMarkdown('Done **ok** and `yes`.'), 'Done **ok** and `yes`.');
});

test('splitStreamingBlocks keeps 4-backtick fences, math blocks, and blockquotes intact', () => {
  const sample = [
    'Intro paragraph',
    '',
    '````markdown',
    '```js',
    '',
    'console.log(1);',
    '```',
    '````',
    '',
    'Tail active line',
  ].join('\n');
  const { completed, active } = splitStreamingBlocks(sample);
  assert.equal(completed.length, 2);
  assert.equal(completed[0], 'Intro paragraph');
  assert.ok(completed[1].startsWith('````markdown'));
  assert.ok(completed[1].endsWith('````'));
  assert.equal(active, 'Tail active line');
});

test('createSafeMarkedTokenizer prevents ~`code` from inverting inline code spans or triggering single-tilde strikethrough', () => {
  const md = new Marked({ gfm: true, breaks: true });
  md.use({ tokenizer: createSafeMarkedTokenizer() as never });

  const audit =
    '`[AUDIT #24 | 20:13 +07]` **Nick 1:** `77.71 CU` (`12.35 CU/h`, ~`6.3h`), `Untitled5` (`G4`, `active=21h 15m` / còn ~`2.7h` tới mốc 24h); **Nick 2:** `1,666.35 CU` (`0.00 CU/h`).';
  const html = md.parse(audit) as string;
  assert.ok(html.includes('~<code>6.3h</code>'), `expected ~<code>6.3h</code> in ${html}`);
  assert.ok(html.includes('~<code>2.7h</code>'), `expected ~<code>2.7h</code> in ${html}`);
  assert.ok(html.includes('<strong>Nick 2:</strong>'), `expected bold Nick 2 in ${html}`);
  assert.ok(!html.includes('~`'), 'must never leak raw tilde-backtick');

  const approxTimes = 'cảnh báo `UPTIME_GE_22H` (~`20:57`) và `UPTIME_GE_23H30` (~`22:27`).';
  const html2 = md.parse(approxTimes) as string;
  assert.ok(!html2.includes('<del>'), `single-tilde approximations must not strikethrough: ${html2}`);
  assert.ok(html2.includes('(~<code>20:57</code>)') && html2.includes('(~<code>22:27</code>)'));

  const realDel = md.parse('Keep ~~deleted~~ and ~approx~.') as string;
  assert.ok(realDel.includes('<del>deleted</del>'));
  assert.ok(realDel.includes('~approx~'));
});

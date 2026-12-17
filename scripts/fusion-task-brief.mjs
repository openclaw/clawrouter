import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

export const TASK_BRIEF_REVISION = 'external-task-brief-v1';
export const FULL_TASK_INPUT_REVISION = 'external-task-full-v1';
const sha256 = text => createHash('sha256').update(text).digest('hex');
const excludedHeading = /^(?:tests?|testing|verification|validation|status|checklist|benchmarks?|benchmarking|screenshots?)(?:\b|$)/i;

function isWholeChangelogBullet(markdown, firstLine, pastLastLine) {
  // Only the local-history helper needs the parser. External task briefs stay standalone.
  const MarkdownIt = createRequire(import.meta.url)('markdown-it');
  const tokens = new MarkdownIt('commonmark').parse(markdown, {});
  const item = tokens.findIndex(token => token.type === 'list_item_open' && token.level === 1
    && token.markup === '-' && token.map[0] === firstLine);
  if (item < 0) return false;
  const paragraph = tokens[item + 1];
  // One paragraph emits paragraph_open, inline, paragraph_close, then the item must end.
  return paragraph.type === 'paragraph_open' && paragraph.map[0] === firstLine
    && paragraph.map[1] === pastLastLine && tokens[item + 4]?.type === 'list_item_close';
}

// Local history has no PR body. Admit one inserted changelog paragraph and
// record its actual origin instead of presenting it as an external task brief.
export function localHistoryTaskBrief({ title, commit, before, after }, { allowRevisedParagraph = false } = {}) {
  if (typeof allowRevisedParagraph !== 'boolean') throw new Error('invalid_local_history_brief_mode');
  if (typeof title !== 'string' || !title.trim() || Buffer.byteLength(title) > 1024
    || typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit)
    || typeof before !== 'string' || typeof after !== 'string'
    || Buffer.byteLength(before) > 1048576 || Buffer.byteLength(after) > 1048576
    || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(title + before + after)) {
    throw new Error('invalid_local_history_brief_input');
  }
  const oldLines = before.split('\n'), newLines = after.split('\n');
  let start = 0, end = 0;
  while (start < oldLines.length && oldLines[start] === newLines[start]) start++;
  while (end < oldLines.length - start
    && oldLines[oldLines.length - 1 - end] === newLines[newLines.length - 1 - end]) end++;
  const oldParagraphs = allowRevisedParagraph ? before.split(/(?=^- )/m) : [];
  const newParagraphs = allowRevisedParagraph ? after.split(/(?=^- )/m) : [];
  if (allowRevisedParagraph && oldParagraphs.length === newParagraphs.length) {
    const changed = oldParagraphs.map((p, i) => p !== newParagraphs[i] ? i : -1).filter(i => i >= 0);
    if (oldParagraphs.length !== newParagraphs.length || changed.length !== 1) throw new Error('ambiguous_revised_history_paragraph');
    const oldBlock = oldParagraphs[changed[0]], newBlock = newParagraphs[changed[0]];
    const previous = oldBlock.split(/\r\n\r\n|\r\r|\n\n/)[0].replace(/[\r\n]+$/, '');
    const revised = newBlock.split(/\r\n\r\n|\r\r|\n\n/)[0].replace(/[\r\n]+$/, '');
    if (oldBlock.slice(previous.length) !== newBlock.slice(revised.length)) throw new Error('ambiguous_revised_history_paragraph');
    for (const paragraph of [previous, revised]) {
      if (!/^- \S/.test(paragraph) || Buffer.byteLength(paragraph) > 8192
        || paragraph.split(/\r\n?|\n/).slice(1).some(line => !/^ {2}\S/.test(line)
          || /^\s*(?:[-*+]\s|\d+[.)]\s|#|`{3}|~{3})/.test(line))) throw new Error('ambiguous_revised_history_paragraph');
    }
    for (const [markdown, blocks, paragraph] of [[before, oldParagraphs, previous], [after, newParagraphs, revised]]) {
      const offset = blocks.slice(0, changed[0]).join('').length;
      const firstLine = markdown.slice(0, offset).split(/\r\n?|\n/).length - 1;
      const pastLastLine = firstLine + paragraph.split(/\r\n?|\n/).length;
      if (!isWholeChangelogBullet(markdown, firstLine, pastLastLine)) throw new Error('ambiguous_revised_history_paragraph');
    }
    const narrative = revised.slice(2).trim(), instruction = title.trim() + '\n\n' + narrative;
    return { instruction, provenance: { revision: 'local-history-revised-paragraph-v1', commit,
      source: 'CHANGELOG.md', paragraphIndex: changed[0], titleSha256: sha256(title),
      beforeSha256: sha256(before), afterSha256: sha256(after), previousNarrativeSha256: sha256(previous.slice(2).trim()),
      narrativeSha256: sha256(narrative), instructionSha256: sha256(instruction) } };
  }
  if (start + end !== oldLines.length) throw new Error('local_history_brief_not_additive');
  const insertion = newLines.slice(start, newLines.length - end).join('\n');
  const added = insertion.trim();
  if (Buffer.byteLength(added) > 8192 || !/^- \S/.test(added)) throw new Error('ambiguous_local_history_narrative');
  // The diff uses exact input lines. CommonMark counts CRLF, CR and LF as line endings.
  const insertionOffset = start ? newLines.slice(0, start).join('\n').length + 1 : 0;
  const firstLine = after.slice(0, insertionOffset + insertion.indexOf(added)).split(/\r\n?|\n/).length - 1;
  const pastLastLine = firstLine + added.split(/\r\n?|\n/).length;
  if (!isWholeChangelogBullet(after, firstLine, pastLastLine)) throw new Error('ambiguous_local_history_narrative');
  const narrative = added.slice(2).trim();
  const instruction = title.trim() + '\n\n' + narrative;
  return { instruction, provenance: { revision: 'local-history-task-brief-v1', commit,
    source: 'CHANGELOG.md', titleSha256: sha256(title), beforeSha256: sha256(before),
    afterSha256: sha256(after), narrativeSha256: sha256(narrative), instructionSha256: sha256(instruction) } };
}

// Freeze public author narrative separately from executable acceptance tests.
// This is Markdown section selection, not semantic proof that a task is complete.
export function externalTaskBrief({ title, body, url }, { maxBytes = 16384, mode = 'narrative' } = {}) {
  if (!['narrative', 'full'].includes(mode)) throw new Error('invalid_task_brief_mode');
  if (typeof title !== 'string' || !title.trim() || Buffer.byteLength(title) > 1024
    || typeof body !== 'string' || Buffer.byteLength(body) > 262144
    || typeof url !== 'string' || !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(?:issues|pull)\/[1-9][0-9]*$/.test(url)
    || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 32768) {
    throw new Error('invalid_task_brief_input');
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(title + body)) throw new Error('invalid_task_brief_text');
  if (mode === 'full') {
    if (!body.trim()) throw new Error('missing_task_brief_narrative');
    const instruction = title.trim() + '\n\n' + body;
    if (Buffer.byteLength(instruction) > maxBytes) throw new Error('task_brief_too_large');
    return {instruction, provenance: {revision: FULL_TASK_INPUT_REVISION, mode,
      url, titleSha256: sha256(title), bodySha256: sha256(body), instructionSha256: sha256(instruction),
      omittedSections: [], fencedBlocksOmitted: 0}};
  }
  const lines = body.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?(?:-->|$)/g, '').split('\n');
  const selected = [], omittedSections = [];
  let excludedLevel = null, fence = null, fencedBlocksOmitted = 0;
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (marker) {
      fence = { char: marker[1][0], length: marker[1].length };
      fencedBlocksOmitted++;
      continue;
    }
    const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length, name = heading[2];
      if (excludedLevel !== null && level <= excludedLevel) excludedLevel = null;
      if (excludedLevel === null && excludedHeading.test(name)) {
        excludedLevel = level;
        omittedSections.push(name);
      }
    }
    if (excludedLevel !== null || /^\s*(?:N\/A|None)\s*$/i.test(line)
      || /^\s*\[[^\]]+\]:\s*\S/.test(line)) continue;
    selected.push(line);
  }
  if (fence) throw new Error('unclosed_task_brief_fence');
  const narrative = selected.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  // Heading-only/template-only bodies cannot silently become title-only tasks.
  const prose = selected.filter(line => line.trim() && !/^\s*#/.test(line)).join('\n').trim();
  if (!prose) throw new Error('missing_task_brief_narrative');
  const instruction = title.trim() + '\n\n' + narrative;
  if (Buffer.byteLength(instruction) > maxBytes) throw new Error('task_brief_too_large');
  return { instruction, provenance: { revision: TASK_BRIEF_REVISION, url,
    titleSha256: sha256(title), bodySha256: sha256(body), instructionSha256: sha256(instruction),
    omittedSections, fencedBlocksOmitted } };
}

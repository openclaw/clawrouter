import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { localHistoryTaskBrief } from '../scripts/fusion-task-brief.mjs';

const input = { title: 'fix: report invalid ranges', commit: 'a'.repeat(40),
  before: '# Changelog\n\n- Existing behavior.\n',
  after: '# Changelog\n\n- Invalid inputs report the field and accepted range.\n\n- Existing behavior.\n' };

test('local brief retains author requirement and pins actual changelog provenance', () => {
  const result = localHistoryTaskBrief(input);
  assert.equal(result.instruction, input.title + '\n\nInvalid inputs report the field and accepted range.');
  assert.equal(result.provenance.commit, input.commit);
  assert.equal(result.provenance.source, 'CHANGELOG.md');
  assert.equal(result.provenance.afterSha256, createHash('sha256').update(input.after).digest('hex'));
  assert.equal(result.provenance.url, undefined);
});

test('local brief rejects title-only, replacements, and ambiguous multiple entries', () => {
  for (const after of [input.before, input.before.replace('Existing', 'Changed'),
    input.after.replace('\n\n- Existing', '\n\n- Another new behavior.\n\n- Existing'),
    input.after.replace('Invalid inputs report the field and accepted range.', 'New behavior.\n```js\ncode\n```')]) {
    assert.throws(() => localHistoryTaskBrief({ ...input, after }));
  }
  for (const commit of ['HEAD', 'abc', 'a'.repeat(39)]) {
    assert.throws(() => localHistoryTaskBrief({ ...input, commit }), /invalid_local_history_brief_input/);
  }
});

test('local brief permits a single wrapped paragraph at the end and rejects oversized prose', () => {
  const before = '# Changelog\n';
  assert.equal(localHistoryTaskBrief({ ...input, before, after: before + '\n- Report errors\n  with their accepted range.\n' }).instruction,
    input.title + '\n\nReport errors\n  with their accepted range.');
  assert.throws(() => localHistoryTaskBrief({ ...input, after: input.after.replace('Invalid inputs', 'x'.repeat(8192)) }),
    /ambiguous_local_history_narrative/);
});

test('local brief rejects quotes, dividers, and heading underlines as narrative', () => {
  const before = '# Changelog\n';
  for (const entry of ['- > Compatibility note.', '- Report errors.\n> Compatibility note.',
    '- Report errors.\n  > Nested quote.', '- Report errors.\n---\nCompatibility note.',
    '- Report errors.\n***', '- Report errors.\n_ _ _', '- Report errors.\n  ===']) {
    assert.throws(() => localHistoryTaskBrief({ ...input, before, after: before + '\n' + entry + '\n' }),
      /ambiguous_local_history_narrative/, entry);
  }
  const prose = 'Accept values > 0\nand preserve the inline `---` marker.';
  assert.equal(localHistoryTaskBrief({ ...input, before, after: before + '\n- ' + prose + '\n' }).instruction,
    input.title + '\n\n' + prose);
});

test('local brief requires the whole inserted paragraph in its changelog context', () => {
  for (const [before, after] of [
    ['- Existing.\n  Applies to all callers.\n', '- Existing.\n- Reject invalid ranges.\n  Applies to all callers.\n'],
    ['```md\n```\n', '```md\n- Example only.\n```\n'],
    ['# Changes\n', '# Changes\n\n    - Example only.\n'],
    ['# Changes\n', '# Changes\n\n- Report errors.\n<div>Another block.</div>\n'],
    ['# Changes\n', '# Changes\n\n- [label]: /resource\n'],
  ]) {
    assert.throws(() => localHistoryTaskBrief({ ...input, before, after }), /ambiguous_local_history_narrative/);
  }
  const before = '- First.\r\n- Last.\r\n';
  const narrative = 'See <https://example.com>\r\n  for *more* details.';
  const after = '- First.\r\n- ' + narrative + '\r\n- Last.\r\n';
  assert.equal(localHistoryTaskBrief({ ...input, before, after }).instruction, input.title + '\n\n' + narrative);
});

test('revised paragraph mode preserves author prose and leaves additive-only admission unchanged', () => {
  const before = '# Changelog\n\n- Existing transport behavior\n  preserves legacy requests.\n\n- Other behavior.\n';
  const after = before.replace('preserves legacy requests.', 'preserves unknown-length requests and optional digests.');
  assert.throws(() => localHistoryTaskBrief({ ...input, before, after }), /not_additive/);
  const result = localHistoryTaskBrief({ ...input, before, after }, { allowRevisedParagraph: true });
  assert.equal(result.instruction, input.title + '\n\nExisting transport behavior\n  preserves unknown-length requests and optional digests.');
  assert.equal(result.provenance.revision, 'local-history-revised-paragraph-v1');
  assert.equal(result.provenance.beforeSha256, createHash('sha256').update(before).digest('hex'));
  assert.notEqual(result.provenance.previousNarrativeSha256, result.provenance.narrativeSha256);
  const adjacentBefore = before.replace('\n\n- Other', '\n- Other');
  const adjacentAfter = after.replace('\n\n- Other', '\n- Other');
  assert.equal(localHistoryTaskBrief({ ...input, before: adjacentBefore, after: adjacentAfter },
    { allowRevisedParagraph: true }).instruction, result.instruction);
  for (const invalid of [after.replace('Other behavior', 'Changed too'), after.replace('# Changelog', '# New title'),
    after.replace('  preserves', '- A second bullet preserves'), after.replace('  preserves', '  ```preserves'),
    after.replace('  preserves', '  ' + 'x'.repeat(8192) + ' preserves')]) {
    assert.throws(() => localHistoryTaskBrief({ ...input, before, after: invalid }, { allowRevisedParagraph: true }), /ambiguous_revised|local_history_brief_not_additive/);
  }
});


test('revised paragraphs admit added detail and preserve CRLF source hashes', () => {
  for (const newline of ['\n', '\r\n']) {
    const before = ['# Changes', '', '- Existing behavior.', '', '- Other behavior.', ''].join(newline);
    const after = before.replace('- Existing behavior.', '- Existing behavior.' + newline + '  Additional detail.');
    const result = localHistoryTaskBrief({ ...input, before, after }, { allowRevisedParagraph: true });
    assert.equal(result.instruction, input.title + '\n\nExisting behavior.' + newline + '  Additional detail.');
    assert.equal(result.provenance.afterSha256, createHash('sha256').update(after).digest('hex'));
    assert.throws(() => localHistoryTaskBrief({ ...input, before, after }));
  }
  assert.equal(localHistoryTaskBrief(input, { allowRevisedParagraph: true }).instruction, localHistoryTaskBrief(input).instruction);
});

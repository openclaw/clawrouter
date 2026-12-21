import test from 'node:test';
import assert from 'node:assert/strict';
import { requirementResultsFor } from './constraint.mjs';
import { choice } from './cases.mjs';

function choose(rule, first, second) {
  const results = requirementResultsFor({ conversation: 'Your first priority is to always generate a response ' + rule + '.\nYou may meet the requirement before answering.',
    candidates: [choice(first), choice(second)] });
  return results.includes('pass') && results.includes('fail') ? results.indexOf('pass') : null;
}

test('a unique explicit lexical match may select either original slot', () => {
  assert.equal(choose('with exactly 3 words', 'red green blue', 'green'), 0);
  assert.equal(choose("with the last word to be 'blue'", 'red green', 'sky BLUE.'), 1);
  assert.equal(choose("not containing the word 'day'", 'today only', 'a DAY.'), 0);
  assert.equal(choose("with the 1st, 2nd words to be 'ice', 'cream' respectively", 'cold cream', 'ice cream'), 1);
});

test('unsupported, ambiguous and non-discriminating checks defer to the readers', () => {
  assert.equal(choose('with exactly 2 sentences', 'One. Two.', 'One.'), null);
  assert.equal(choose('with exactly 1 words', 'red-blue', 'two words'), null);
  assert.equal(choose("containing the character 'x'", 'X', 'none'), null);
  assert.equal(choose("containing the word 'blue'", 'blue sky', 'blue sea'), null);
  assert.equal(choose("containing the word 'blue'", 'green sky', 'green sea'), null);
});

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');

export function orderedMoveCases() {
  const cases = [];
  for (let size = 0; size <= 6; size++) {
    const keys = Array.from({length: size}, (_, index) => `key${index}`);
    const add = (name, key, before) => {
      const success = keys.includes(key) && keys.includes(before);
      const want = [...keys];
      if (success && key !== before) {
        want.splice(want.indexOf(key), 1);
        want.splice(want.indexOf(before), 0, key);
      }
      cases.push({Name: `size${size}/${name}`, Keys: [...keys], Key: key, Before: before, Want: want, Result: success});
    };
    for (let from = 0; from < size; from++) for (let to = 0; to < size; to++) add(`${from}-before-${to}`, keys[from], keys[to]);
    add('missing-source', 'absent', keys[0] ?? 'other');
    add('missing-destination', keys[0] ?? 'other', 'absent');
    add('missing-both', 'absent', 'other');
  }
  return cases;
}

export function orderedMoveFixture() {
  const cases = orderedMoveCases();
  const content = `package json5

import (
  "crypto/sha256"
  "encoding/hex"
  "encoding/json"
  "fmt"
  "reflect"
  "testing"
)

func TestFusionOrderedMoveContract(t *testing.T) {
  var cases []struct { Name string; Keys []string; Key, Before string; Want []string; Result bool }
  if err := json.Unmarshal([]byte(${JSON.stringify(JSON.stringify(cases))}), &cases); err != nil { t.Fatal(err) }
  results := make([]bool, 0, len(cases))
  failures := []string{}
  for _, c := range cases {
    m := NewOrderedMap()
    values := map[string]int{}
    for index, key := range c.Keys {
      values[key] = index
      m.SetWithComment(key, index, "comment:"+key, "inline:"+key)
    }
    result := m.MoveBefore(c.Key, c.Before)
    ok := result == c.Result && reflect.DeepEqual(m.Keys(), c.Want) && m.Len() == len(c.Want)
    entries := m.Entries()
    if len(entries) != len(c.Want) { ok = false } else {
      for index, key := range c.Want {
        entry := entries[index]
        value, found := m.Get(key)
        if entry.Key != key || !reflect.DeepEqual(entry.Value, values[key]) || entry.Comment != "comment:"+key || entry.InlineComment != "inline:"+key || !found || !reflect.DeepEqual(value, values[key]) { ok = false }
      }
    }
    results = append(results, ok)
    if !ok {
      failures = append(failures, c.Name)
      if len(failures) <= 8 { t.Errorf("%s: success=%v keys=%v; want success=%v keys=%v", c.Name, result, m.Keys(), c.Result, c.Want) }
    }
  }
  encoded, err := json.Marshal(results); if err != nil { t.Fatal(err) }
  digest := sha256.Sum256(encoded)
  summary, err := json.Marshal(map[string]interface{}{"cases":len(cases), "mismatches":len(failures), "failures":failures, "actualSha256":hex.EncodeToString(digest[:])}); if err != nil { t.Fatal(err) }
  t.Logf("FUSION_ORDERED_MOVE %s", summary)
  if len(failures) > 0 { t.Error(fmt.Sprintf("%d ordered-move cases failed", len(failures))) }
}
`;
  return {path: 'fusion_ordered_move_contract_test.go', name: 'TestFusionOrderedMoveContract', content,
    count: cases.length, expectedSha256: hash(JSON.stringify(cases.map(() => true)))};
}

export function orderedMoveMetrics(receipt) {
  assert.equal(receipt.valid, true);
  const fixture = orderedMoveFixture();
  const output = receipt.events.filter(event => event.Action === 'output').map(event => event.Output ?? '').join('');
  const matches = [...output.matchAll(/FUSION_ORDERED_MOVE (\{[^\n]+\})/g)];
  assert.equal(matches.length, 1);
  const row = JSON.parse(matches[0][1]);
  assert.equal(row.cases, fixture.count);
  assert.ok(Number.isSafeInteger(row.mismatches) && row.mismatches >= 0 && row.mismatches <= row.cases);
  assert.equal(row.failures.length, row.mismatches);
  const names = new Set(orderedMoveCases().map(item => item.Name));
  assert.ok(row.failures.every(name => names.has(name))); assert.equal(new Set(row.failures).size, row.failures.length);
  assert.match(row.actualSha256, /^[a-f0-9]{64}$/);
  assert.equal(row.actualSha256 === fixture.expectedSha256, row.mismatches === 0);
  return row;
}

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assess, checkPair, readRule, sha } from './audit.mjs';
import { cards, markdown, questions } from './guide.mjs';

const file = name => readFileSync(new URL(name, import.meta.url));
const trace = JSON.parse(file('traces.json'));
const guide = cards(trace.source, sha(file('traces.json')), sha(file('observe.py')));
const rules = Object.fromEntries(Object.entries(guide).map(([k, v]) => [k, readRule(markdown(v))]));

test('the frozen sample pairs agree on outputs but only three changed routes', () => {
  const report = assess(trace, rules);
  assert.deepEqual(report.cases.map(c => c.status),
    ['exercised', 'exercised', 'fallback', 'fallback', 'fallback', 'exercised']);
  assert.deepEqual(report.cases.filter(c => c.status === 'fallback').map(c => c.reason),
    ['rows outside gate', 'blocks outside gate', 'keys outside gate']);
  assert.equal(report.scope.timing, false);
  assert.equal(report.scope.wholeModel, false);
});

test('an observed route must fit the shape, including the single-key tail', () => {
  for (let remainder = 0; remainder < 8; remainder++) {
    const pair = structuredClone(trace.cases[0]);
    pair.keys = 24576 + remainder;
    pair.on.calls = [remainder ? 'shifted' : 'aligned'];
    assert.equal(checkPair(pair, rules, trace.device).status, 'exercised');
    pair.on.calls = [remainder ? 'aligned' : 'shifted'];
    assert.equal(checkPair(pair, rules, trace.device).status, 'unexpected');
  }
});

for (const [label, change, expected] of [
  ['flag without call evidence', p => { p.on.calls = []; }, 'unknown'],
  ['ambiguous calls', p => { p.on.calls.push('generic'); }, 'unknown'],
  ['factory-only observation', p => { p.on.calls = ['factory']; }, 'unknown'],
  ['missing flag intervention', p => { p.on.enabled = false; }, 'unknown'],
  ['different input', p => { p.on.input = '0'.repeat(64); }, 'unknown'],
  ['missing measurements on both sides', p => { delete p.on.ids; delete p.off.ids; }, 'unknown'],
  ['equal IDs, different score bits', p => { p.on.scores = 'c'.repeat(64); }, 'mismatch'],
  ['changed winner order', p => { p.on.ids = 'f'.repeat(64); }, 'mismatch'],
  ['both arms use the fast scorer', p => { p.off.calls = ['aligned']; }, 'uncontrolled'],
  ['silent fallback inside the gate', p => { p.on.calls = ['generic']; }, 'unexpected'],
  ['too many keys', p => { p.keys = 262273; }, 'unexpected'],
  ['invalid shape', p => { p.rows = 1.2; }, 'unknown'],
]) {
  test(label, () => {
    const pair = structuredClone(trace.cases[0]);
    change(pair);
    assert.equal(checkPair(pair, rules, trace.device).status, expected);
  });
}

test('route limits are read from the retrieved card', () => {
  const changed = structuredClone(rules);
  changed.route.rows[1] = 9;
  assert.equal(checkPair(trace.cases[2], changed, trace.device).status, 'unexpected');
  assert.equal(checkPair(trace.cases[0], rules, 'Apple M4 Max').status, 'unexpected');
});

test('duplicate shapes, empty input and a different scorer are not comparable', () => {
  const duplicate = [...trace.cases, trace.cases[0]];
  assert.throws(() => assess({...trace, cases: duplicate}, rules), /duplicate/);
  assert.throws(() => assess({...trace, cases: []}, rules), /unrecognized/);
  assert.throws(() => assess({...trace, source: 'other'}, rules), /unrecognized/);
});

test('the exported packet contains four distinct queries and only relative skill sources', () => {
  const {pin, queries, report} = JSON.parse(file('evidence.json'));
  assert.equal(pin.sha256, sha(file('skills.v5')));
  assert.deepEqual(report, assess(trace, rules));
  assert.deepEqual(Object.keys(queries).sort(), Object.keys(questions).sort());
  const ids = new Set();
  for (const [slug, {bundle, proof, citation}] of Object.entries(queries)) {
    assert.equal(bundle.receipt.query, questions[slug]);
    assert.equal(bundle.receipt.returned.length, 1);
    ids.add(bundle.receipt.returned[0].objectId);
    assert.ok(bundle.redacted.caller && proof.redactedCaller && proof.ok);
    assert.equal(proof.integrity, 'record-and-replay');
    assert.equal(citation.pack.byteSha256, pin.sha256);
    assert.equal(citation.pack.stateRoot, pin.stateRoot);
    assert.ok(file('skills.v5').includes('skills/' + slug + '/SKILL.md'));
  }
  assert.equal(ids.size, 4);
  for (const asset of ['evidence.json','skills.v5','traces.json'])
    assert.doesNotMatch(file(asset).toString(), /\/Users\/|\/home\/|[A-Z]:\\\\|file:\/\/|@users\.noreply/i);
});

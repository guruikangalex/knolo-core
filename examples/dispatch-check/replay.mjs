// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { buildBox, exportBox, boxPolicy } from '@knolo/box';
import { cards, markdown, questions } from './guide.mjs';
import { assess, readRule, sha } from './audit.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const cli = fileURLToPath(import.meta.resolve('@knolo/cli/bin/knolo.mjs'));
const server = fileURLToPath(new URL('../bin/knolo-mcp.mjs', import.meta.resolve('@knolo/mcp')));
const json = value => JSON.stringify(value, null, 2) + '\n';
const save = (name, data) => writeFile(name, data, {flag: 'wx', mode: 0o600});
const load = name => readFile(join(root, name));
const fresh = await mkdtemp(join(tmpdir(), 'knolo-dispatch-'));
const env = { HOME: fresh, USERPROFILE: fresh, TMPDIR: fresh, PATH: dirname(process.execPath) };
const raw = await load('traces.json');
const trace = JSON.parse(raw);
const expected = cards(trace.source, sha(raw), sha(await load('observe.py')));
const setting = process.argv.slice(2);
const build = setting.length === 2 && setting[0] === '--build';
const html = setting.length === 2 && setting[0] === '--html';
const userTrace = setting.length === 2 && setting[0] === '--trace';
if (setting.length && !build && !userTrace && !html) throw new Error('usage: node replay.mjs [--build FRESH_DIRECTORY | --trace FILE | --html NEW_FILE]');
const spare = build ? resolve(setting[1]) : null;
if (build) await mkdir(spare);

async function makeImage() {
  const skills = join(fresh, 'skills');
  for (const [slug, card] of Object.entries(expected)) {
    const path = join(skills, slug);
    await mkdir(path, {recursive: true});
    await save(join(path, 'SKILL.md'), markdown(card));
  }
  // Explicit roots only. Do not discover agent memories, transcripts or local skills.
  const config = {
    output: join(fresh, 'build'), grokHome: fresh, agents: ['reviewer'], autoRebuild: false,
    scopes: {skills: {roots: [skills]}, files: {roots: []}, memory: {roots: []}, transcripts: {roots: []}}
  };
  const {scopes, skipped} = await buildBox(config);
  assert.deepEqual(Object.keys(scopes), ['skills']);
  assert.equal(skipped.length, 0);
  const dir = join(fresh, 'public');
  const report = await exportBox({config, out: dir, scopes: ['skills'], license: 'Apache-2.0'});
  assert.equal(report.ok, true);
  assert.deepEqual(report.findings, []);
  assert.equal(report.images[0].chunks, Object.keys(questions).length);
  const file = join(dir, 'skills.v5');
  const bytes = await readFile(file);
  assert.equal(sha(bytes), scopes.skills.sha256);
  if (!build) assert.ok(bytes.equals(await load('skills.v5')), 'published and rebuilt image differ');
  return {file, bytes, pin: {sha256: sha(bytes), stateRoot: scopes.skills.stateRoot}};
}

function receipt(...args) {
  return JSON.parse(execFileSync(process.execPath, [cli, 'receipt', ...args],
    {cwd: fresh, env, timeout: 15000, encoding: 'utf8'}));
}

function inspect(bundle, name, pack, pin) {
  const proof = receipt('verify', name, '--pack', pack);
  assert.ok(proof.ok && proof.redactedCaller);
  assert.equal(proof.integrity, 'record-and-replay');
  assert.equal(proof.decision, 'allow');
  assert.equal(proof.stateRoot, pin.stateRoot);
  assert.equal(proof.byteSha256, pin.sha256);
  const citation = receipt('cite', name, '--pack', pack);
  assert.equal(citation.bundleSha256, 'sha256-' + sha(json(bundle)));
  assert.equal(citation.pack.stateRoot, pin.stateRoot);
  assert.equal(citation.pack.byteSha256, pin.sha256);
  return {proof, citation};
}

// A single outstanding request makes stdio notifications safe to skip.
async function withReader(config, run) {
  const child = spawn(process.execPath, [server, '--config', config],
                      {cwd: fresh, env, stdio: ['pipe', 'pipe', 'inherit']});
  const closed = once(child, 'close');
  const lines = createInterface({input: child.stdout});
  const it = lines[Symbol.asyncIterator]();
  const timer = setTimeout(() => child.kill(), 45000);
  const send = item => child.stdin.write(JSON.stringify({jsonrpc:'2.0', ...item}) + '\n');
  let id = 0;
  async function request(method, params) {
    send({id: ++id, method, params});
    for (;;) {
      const {done, value} = await it.next();
      assert.ok(!done, 'MCP server ended before responding');
      const response = JSON.parse(value);
      if (response.id === undefined) continue;
      assert.equal(response.id, id);
      if (response.error || response.result?.isError) throw new Error('MCP failed: ' + method);
      return response.result;
    }
  }
  try {
    await request('initialize', {protocolVersion:'2025-11-25', capabilities:{},
                                 clientInfo:{name:'dispatch-review', version:'1.0.0'}});
    send({method:'notifications/initialized'});
    const call = async (name, args) =>
      (await request('tools/call', {name, arguments:args})).structuredContent;
    return await run(call);
  } finally {
    child.stdin.end();
    const [code] = await closed;
    clearTimeout(timer);
    assert.equal(code, 0, 'MCP did not stop cleanly');
  }
}

const {file, bytes, pin} = await makeImage();
const frozen = build ? null : JSON.parse(await load('evidence.json'));
if (frozen) {
  assert.deepEqual(frozen.pin, pin);
  assert.deepEqual(Object.keys(frozen.queries).sort(), Object.keys(questions).sort());
}
const config = join(fresh, 'reader.json');
const policy = join(fresh, 'policy.json');
await save(policy, json(boxPolicy()));
await save(config, json({
  agentId:'reviewer', auditDir:join(fresh,'audit'), maxHits:4, maxExcerptBytes:4096,
  mounts:[{id:'dispatch', path:file, ...pin, policyPath:policy,
           agents:['reviewer'], principal:'box:reader'}]
}));
const queries = {};
const rules = {};
await withReader(config, async call => {
  for (const [slug, query] of Object.entries(questions)) {
    const {hits} = await call('knolo_search', {query, imageIds:['dispatch'], limit:2});
    assert.equal(hits.length, 1, 'query must resolve uniquely: ' + query);
    const {imageId, objectId, stateRoot, receiptId} = hits[0];
    assert.equal(stateRoot, pin.stateRoot);
    const got = await call('knolo_get', {imageId, objectId, stateRoot});
    assert.equal(got.objectId, objectId);
    assert.ok(got.content.includes('source: skills/' + slug + '/SKILL.md'));
    assert.ok(got.content.endsWith(markdown(expected[slug]).trimEnd()));
    // Consume data from the authorized read. Never evaluate code from a card.
    rules[slug] = readRule(got.content);
    const unpacked = join(fresh, slug + '.receipt.json');
    assert.ok(receipt('export', receiptId, '--config', config, '--out', unpacked, '--redact').ok);
    const bundle = JSON.parse(await readFile(unpacked));
    const verification = inspect(bundle, unpacked, file, pin);
    for (const item of frozen ? [bundle, frozen.queries[slug].bundle] : [bundle]) {
      assert.equal(item.receipt.query, query);
      assert.deepEqual(item.receipt.returned.map(h => h.objectId), [objectId]);
      assert.equal(item.receipt.queryResult.resultRoot, hits[0].resultRoot);
    }
    if (frozen) {
      const old = frozen.queries[slug];
      const saved = join(fresh, slug + '.frozen.json');
      await save(saved, json(old.bundle));
      const checked = inspect(old.bundle, saved, file, pin);
      assert.deepEqual(checked, {proof:old.proof, citation:old.citation});
    }
    queries[slug] = {bundle, ...verification};
    console.log(slug, objectId, verification.proof.integrity);
  }
});
assert.equal(sha(raw), rules.pairing.capture);
assert.equal(sha(await load('observe.py')), rules.pairing.producer);
const report = assess(trace, rules);
if (frozen) assert.deepEqual(report, frozen.report);
if (build) {
  await save(join(spare, 'skills.v5'), bytes);
  await save(join(spare, 'evidence.json'), json({pin, queries, report}));
}
console.log('image', pin.sha256, pin.stateRoot);
for (const c of report.cases) console.log(c.shape, c.status, c.reason, '[' + c.card + ']');
if (html) {
  const {viewer} = await import('./viewer.mjs');
  await save(resolve(setting[1]), viewer(trace, rules, frozen));
}
if (userTrace) {
  const data = await readFile(resolve(setting[1]));
  console.log(sha(data) === rules.pairing.capture ? 'Capture matches the pinned fixture.' :
    'Independent input. Its bytes are outside the published fixture.');
  const additional = assess(JSON.parse(data), rules);
  for (const c of additional.cases) console.log(c.shape, c.status, c.reason, '[' + c.card + ']');
}
console.log('Component coverage only. Timing and provenance require independent evidence.');

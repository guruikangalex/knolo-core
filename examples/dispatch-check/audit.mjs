// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

export const sha = data => createHash('sha256').update(data).digest('hex');
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const within = (value, [lo, hi]) => value >= lo && value <= hi;

export function readRule(text) {
  const lines = text.split('\n').filter(line => line.startsWith('Rule '));
  if (lines.length !== 1) throw new Error('expected exactly one retrieved rule');
  return JSON.parse(lines[0].slice(5));
}

export function checkPair(pair, rules, device) {
  const { pairing, route, output } = rules;
  const { off, on, rows, keys, blocks } = pair ?? {};
  const explain = (status, reason, card) => ({ status, reason, card });
  if (![rows, keys, blocks].every(n => Number.isSafeInteger(n) && n > 0))
    return explain('unknown', 'invalid shape', 'pairing');
  if (off?.enabled !== pairing.control || on?.enabled !== pairing.trial)
    return explain('unknown', 'missing or reversed intervention', 'pairing');
  if (!digest(off[pairing.inputs]) || off[pairing.inputs] !== on[pairing.inputs])
    return explain('unknown', 'inputs missing or different', 'pairing');
  for (const name of output.required) {
    if (!digest(off[name]) || !digest(on[name])) return explain('unknown', name + ' missing', 'output');
    if (off[name] !== on[name]) return explain('mismatch', name + ' changed', 'output');
  }
  const known = [route.fallback, route.full, route.tail];
  if (![off, on].every(arm => Array.isArray(arm.calls) && arm.calls.length === 1 && known.includes(arm.calls[0])))
    return explain('unknown', 'missing, ambiguous or unknown call', 'route');
  if (off.calls[0] !== route.fallback)
    return explain('uncontrolled', 'control already accelerated', 'pairing');

  const excluded = [
    [device !== route.device, 'device'], [!within(rows, route.rows), 'rows'],
    [!within(keys, route.keys), 'keys'], [blocks !== route.blocks, 'blocks'],
  ].find(([outside]) => outside);
  const expected = excluded ? route.fallback : keys % route.blockSize ? route.tail : route.full;
  if (on.calls[0] !== expected)
    return explain('unexpected', 'expected ' + expected + ', saw ' + on.calls[0], 'route');
  return excluded ? explain('fallback', excluded[1] + ' outside gate', 'route')
                  : explain('exercised', expected + ' call with equal outputs', 'output');
}

export function assess(trace, rules) {
  if (trace?.schema !== 1 || trace.source !== rules.pairing.source ||
      typeof trace.device !== 'string' || !trace.device.trim() ||
      !Array.isArray(trace.cases) || !trace.cases.length)
    throw new Error('unrecognized capture, device or scorer source');
  const seen = new Set();
  const cases = trace.cases.map(row => {
    if (!row || typeof row !== 'object') throw new Error('expected a pair');
    const shape = [row.rows, row.keys, row.blocks].join('/');
    if (seen.has(shape)) throw new Error('duplicate shape: ' + shape);
    seen.add(shape);
    return { shape, ...checkPair(row, rules, trace.device) };
  });
  return { scope: rules.scope, cases };
}

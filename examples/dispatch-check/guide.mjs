// SPDX-License-Identifier: Apache-2.0
// Keep the operating limits with the review instructions, outside the classifier.
export const questions = {
  pairing: 'paired inputs intervention',
  route: 'observed kernel dispatch',
  output: 'ordered winner parity',
  scope: 'timing attribution limits',
};

export function cards(source, capture, producer) {
  return {
    pairing: {
      title: 'Paired inputs and the intervention',
      advice: 'Hold the workload fixed. Compare the exact arrays, including shape and dtype. A valid pair has one flag-off arm and one flag-on arm. A different number of rows, a different candidate list, or hashes of two different outputs cannot establish a controlled comparison. The capture digest below binds this worked example, not a device identity.',
      rule: { capture, producer, source, inputs: 'input', control: false, trial: true }
    },
    route: {
      title: 'Observed kernel dispatch',
      advice: 'Instrument the callable returned by the factory, then materialize the result. Counting a cache lookup, setting the flag or timing the call is insufficient. For this scorer the final block may have fewer than eight keys. Dispatch one shifted load only when that happens. Excluded shapes must stay on the generic scorer. The limits below apply to the fixed contiguous BF16 fixture and the named source revision.',
      rule: { device: 'Apple M4', rows: [1, 8], keys: [20481, 262272], blocks: 2048,
              blockSize: 8, fallback: 'generic', full: 'aligned', tail: 'shifted' }
    },
    output: {
      title: 'Ordered winner parity',
      advice: 'Compare both the raw BF16 score bits and the ordered Top-512 indices. A changed score can leave the winners untouched. Set equality can hide a different tie order. Preserve padding positions and reject absent measurements. Correct output from two fallback calls is a useful control, but it provides no coverage of the optimized kernel.',
      rule: { required: ['scores', 'ids'] }
    },
    scope: {
      title: 'Timing attribution limits',
      advice: 'The observer retains intermediate scores and forces evaluation. Do timing in a different process, without the tracing wrapper. A matched trace can support a path-coverage statement for the observed shape. Even a perfect replay says nothing about end-to-end tokens per second, production traffic, energy use or hardware authenticity.',
      rule: { quantity: 'component coverage', timing: false, wholeModel: false }
    }
  };
}

export function markdown({title, advice, rule}) {
  return '# ' + title + '\n\n' + advice + '\n\nRule ' + JSON.stringify(rule) + '\n';
}

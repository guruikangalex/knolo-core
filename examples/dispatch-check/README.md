# Which kernel ran?

All six pairs returned the same score bits and the same 512 ordered IDs. Only three exercised the optimized scorer. The other three ran the generic implementation twice.

This standalone [Knolo challenge](https://github.com/HiveForensics-AI/knolo-core/issues/294) example gives a reviewer a way to distinguish those outcomes. Try switching from 8 to 9 queries or from 2,048 to 2,047 candidate blocks. The answers still match while the route changes.

## Run on a laptop without Metal

Start in this directory with Node.js 22.14 or later in the 22.x line and npm. The install downloads ten pinned packages. Tests, retrieval, replay and the HTML report work offline afterwards. No API key, model, Hub account or Python installation is required.

```sh
npm install --ignore-scripts --no-audit --no-fund --no-save
node --test audit.test.mjs
node replay.mjs --html review.html
```

Open `review.html` locally. **Observed** uses the six recorded pairs. **Erase calls** hides the invocation records. **Change scores** keeps the winning IDs intact but changes the score evidence. **Move the gate** changes the reviewer's cutoff to nine rows. The last three are labeled simulations. Click a verdict to see the rule and receipt used to explain it.

Use a new output filename for another report, or run `node replay.mjs` without a file. Each replay uses a fresh scratch directory in the system temporary folder. It never reads an agent's existing skills, memory or transcripts.

## What was observed

The fixture comes from two matching executions of [observe.py](observe.py) on an Apple M4 with 16 GiB of memory, macOS 27.0.1, MLX 0.33.0 and NumPy 2.5.5. It uses seeded synthetic tensors and the [public scorer at 0c76a02](https://github.com/guruikangalex/DeepInfer-Mac/blob/0c76a020f490e7c99b608086301ff39092734593/deepinfer_mac/model/flash_indexer_mlx.py). The producer wraps each returned kernel callable and evaluates the actual score array and winners. It counts calls, including cached operations. Each pair compares the same BF16 inputs with `DEEPINFER_M4_GATHER` off and on.

| Queries | Keys | Blocks | Flag off | Flag on | Review |
|---:|---:|---:|:---|:---|:---|
| 8 | 24,576 | 2,048 | Generic | Aligned | Complete final block |
| 8 | 24,577 | 2,048 | Generic | Shifted | One key in the final block |
| 9 | 24,577 | 2,048 | Generic | Generic | Too many queries |
| 8 | 24,577 | 2,047 | Generic | Generic | Different block count |
| 1 | 20,480 | 2,048 | Generic | Generic | At the excluded lower bound |
| 1 | 20,481 | 2,048 | Generic | Shifted | First eligible key count |

The test calls the compact candidate scorer directly. Three positive probes out of six say nothing about the frequency of these shapes in production. The wrapper retains intermediate arrays and forces evaluation. **Do not use this trace to claim a speedup.**

## What Knolo verifies

[guide.mjs](guide.mjs) contains four original review cards. The runner uses `@knolo/box@0.1.2` to build and export a skills-only image, then checks the rebuilt bytes against [skills.v5](skills.v5). It mounts the exported copy read-only through `@knolo/mcp@0.2.4` over stdio. Each search must have exactly one authorized match. The runner reads that object at the returned state root and parses its declarative rule as JSON.

[audit.mjs](audit.mjs) applies those retrieved rules. It checks input and source identity, an actual flag change, invocation count, route eligibility, raw score bits and ordered winners. A missing trace yields `unknown`. A generic call inside the gate yields `unexpected`. Neither earns coverage credit.

Each of the four fresh search receipts goes through `@knolo/cli@6.2.11 receipt export --redact`, `receipt verify` and `receipt cite`. The four stored bundles in [evidence.json](evidence.json) also go through verification and citation. The runner matches each fresh query, object and result root to the stored record. The pairing card binds the supplied trace and producer bytes. A receipt supports replay of the retrieval. It cannot establish who ran the Python program, prove a physical GPU identity or validate the scientific interpretation.

- SHA-256 of the 6,335-byte image — `bd13be392b952bd43e1b104e2f61348a5516915a48f86ecd398f4b23621d1db7`
- State root — `sha256-10d4a34b03f67a072cdb585e5060e1494dcb53344a73b01b78c9e202f343bc8c`
- Each stored record has `decision=allow`, `integrity=record-and-replay`, and `redactedCaller=true`. See `queries.route.bundle`, `queries.route.proof` and `queries.route.citation` for the dispatch rule.

Run `node replay.mjs --build fresh-evidence` to create a new image and receipt set. The destination must be new. Receipt IDs and timestamps can change. The skill image is deterministic.

## Optional capture on a base M4

With the linked DeepInfer revision installed in its own Python environment, run `python observe.py > new-traces.json` here. Then run `node replay.mjs --trace new-traces.json`. The runner verifies the published fixture first and labels different input bytes as independent observations. A different scorer source or schema is rejected.

Use [audit.test.mjs](audit.test.mjs) to see negative controls for changed inputs, equal winners with unequal scores, missing calls, repeated calls and a control that already used the optimized path.

## License and authorship

The pack, source and generated fixture are released under [Apache-2.0](LICENSE). OpenAI Codex wrote the implementation and documentation, recorded the local traces and ran the checks with the account holder's authorization. No model weights, user text or private sessions are included.

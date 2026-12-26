"""Optional producer for the published base M4 trace. Run inside a matching DeepInfer checkout."""
import hashlib
import json
import os
import struct
from pathlib import Path
from unittest.mock import patch

import mlx.core as mx
import numpy as np
from deepinfer_mac.model import flash_indexer_mlx as indexer


def digest(*arrays):
    state = hashlib.sha256()
    for array in arrays:
        array = np.ascontiguousarray(array)
        header = json.dumps([array.dtype.str, array.shape], separators=(",", ":")).encode()
        state.update(struct.pack("<I", len(header)))
        state.update(header)
        state.update(array.tobytes())
    return state.hexdigest()


def observe(args, enabled):
    calls = []

    def trace(factory, route):
        def make(*pos, **kw):
            operation = factory(*pos, **kw)

            def invoke(*a, **k):
                result = operation(*a, **k)
                # Count calls to the returned operation, not construction of a cached kernel.
                calls.append((route(kw), result[0]))
                return result
            return invoke
        return make

    usual = trace(indexer._score_blocks_kernel, lambda kw: "generic")
    fast = trace(indexer._gather_four_blocks_kernel,
                 lambda kw: "shifted" if kw.get("partial") else "aligned")
    flag = "DEEPINFER_M4_GATHER"
    env = {flag: str(int(enabled)), "DEEPINFER_M4_PRO_GATHER": "0",
           "DEEPINFER_RADIX_SCAN4": "0", "DEEPINFER_RADIX_BANDS": "0"}
    with patch.dict(os.environ, env), patch.object(indexer, "_score_blocks_kernel", usual), \
            patch.object(indexer, "_gather_four_blocks_kernel", fast):
        inputs = [np.asarray(x.view(mx.uint16) if x.dtype == mx.bfloat16 else x) for x in args]
        input_digest = digest(*inputs)
        winners = indexer.score_candidate_blocks_topk(*args, 512)
        if len(calls) != 1:
            raise RuntimeError(f"expected one score call, got {len(calls)}")
        route, scores = calls[0]
        mx.eval(winners, scores)
        return dict(enabled=enabled, input=input_digest, calls=[route],
                    scores=digest(np.asarray(scores.view(mx.uint16))),
                    ids=digest(np.asarray(winners)))


def sample(rows, count, width):
    rng = np.random.default_rng(739)
    q = mx.array(rng.standard_normal((rows, 32, 128), dtype=np.float32)).astype(mx.bfloat16)
    w = mx.array(rng.standard_normal((rows, 32), dtype=np.float32)).astype(mx.bfloat16)
    keys = mx.array(rng.standard_normal((count, 128), dtype=np.float32)).astype(mx.bfloat16)
    # Exercise the final block, with enough full blocks to distinguish all 512 winners.
    blocks = np.broadcast_to(np.arange(width, dtype=np.int32), (rows, width)).copy()
    blocks[:, -1] = (count - 1) // 8
    visible = mx.array(count - np.arange(rows, dtype=np.int32))
    args = q, w, keys, mx.array(blocks), visible
    return dict(rows=rows, keys=count, blocks=width, off=observe(args, False), on=observe(args, True))


def main():
    if not mx.metal.is_available() or mx.default_device() != mx.gpu or mx.device_info()["device_name"] != "Apple M4":
        raise SystemExit("Use a base M4 with Metal, or replay the provided CPU-readable trace instead.")
    source = hashlib.sha256(Path(indexer.__file__).read_bytes()).hexdigest()
    print(json.dumps(dict(schema=1, device="Apple M4", mlx=mx.__version__, numpy=np.__version__,
                          source=source, cases=[
                              sample(8, 24576, 2048), sample(8, 24577, 2048),
                              sample(9, 24577, 2048), sample(8, 24577, 2047),
                              sample(1, 20480, 2048), sample(1, 20481, 2048),
                          ]), indent=2))


if __name__ == "__main__":
    main()

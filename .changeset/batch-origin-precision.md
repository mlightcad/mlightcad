---
'@mlightcad/three-renderer': patch
---

Keep float32 vertex precision when a batch shares its buffer with extreme-coordinate geometry.

A batch origin is set from the first geometry appended to it. An XLINE / RAY draws as a ±1,000,000-unit segment, so its bounding-box center became the origin for every entity sharing that material — including small arcs, ellipses and splines, which then quantized to a 0.03125-unit grid and rendered as coarse stair-stepped polylines (`makeall-plus.dwg` handles D0/D2/D6).

`resolveBatchOriginMergeOffset` now bounds the allowed origin-to-geometry offset by the incoming geometry's own extent: at most `BATCH_ORIGIN_MERGE_OFFSET_EXTENT_RATIO` (8192) times the extent, floored at `BATCH_ORIGIN_MIN_MERGE_OFFSET` (1024) and capped at `RTE_REBASE_THRESHOLD`. That keeps the float32 quantization step near 1/1000 of the entity's own size, so a small curve next to a far-away outlier gets its own batch instead of losing precision. Large geometry still merges, so batch counts stay flat on normal drawings.

Infinite construction geometry is also kept apart from finite geometry: a batch that contains an XLINE / RAY spans millions of units, so it can never be frustum-culled — and neither could anything packed beside it. Such batches now stay in their own container, while still sharing one batch with each other.

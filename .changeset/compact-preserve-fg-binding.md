---
'@mlightcad/three-renderer': patch
---

Preserve foreground vertex-color bindings when compacting shared fills.

Group compact merges *D dimension arrow SOLIDs onto the shared `vc_explicit` material and previously dropped geometry `vertexColorBinding`. With “show no-plot layers” on, Defpoints points make the block multi-layer so same-layer remap no longer rescues the arrows, and ACI-7 fills stayed absolute white on white paper. Compact now keys buckets by binding and restores it on the merged geometry so ACI-7 / explicit RGB siblings that share `vc_explicit` stay separate.

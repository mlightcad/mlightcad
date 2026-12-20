---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-html-plugin': patch
---

Restore paper-viewport stencil state on shared batch materials.

Clipped layout viewports temporarily enable EqualStencilFunc on model-space materials. Shared-geometry batches hang the same material on a parent and child, so the second snapshot captured the clipped state and restore wrote it back. Returning to Model then hid those batched lines until a reload. Each material is now snapshotted once.

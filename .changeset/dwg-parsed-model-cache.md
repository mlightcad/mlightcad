---
'@mlightcad/cad-simple-viewer': minor
---

Add a host-owned parsed-model cache provider API and explicit cached-parse
opening support. Hosts provide their own storage, codec, authorization, and
cache-management UI; cache hits skip parsing only, not conversion or rendering.

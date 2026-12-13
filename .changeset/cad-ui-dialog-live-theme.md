---
'@mlightcad/cad-simple-viewer': patch
---

Re-apply the UI theme tokens on an open `AcUiDialog` backdrop when the host
switches theme live, and unsubscribe on dispose. Dialogs use inline custom
properties, so they previously kept the theme they were opened with.

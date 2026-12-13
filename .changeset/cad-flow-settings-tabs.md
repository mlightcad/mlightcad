---
'@mlightcad/cad-llm-plugin': minor
---

Allow host apps to add tabs to the AI model settings dialog. `AcUiLlmSettingsDialog.open` now accepts `tabs` (host-owned `AcUiLlmSettingsTab` pages), `llmTabLabel`, `initialTabId` and a custom `title`; the LLM editor's footer only appears on its own tab. Labels accept `AcUiLlmSettingsLabel` (`string` or getter) and tab content accepts a factory, so an open page re-localizes when `AcApI18n` changes locale; `initialTabId: 'llm'` selects the built-in tab. Callers that do not pass tabs keep the existing single-page dialog unchanged.

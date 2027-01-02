---
title: 'Product Profiles'
---

# Product Profiles

A **profile** is a named bundle of viewer configuration. Hosts pick `viewer`,
`gis`, or `editor`, then override any field they dislike. Omitting `profile`
keeps today's package defaults, so existing integrations stay unchanged.

This is a product-level preset covering construction options, open defaults,
settings defaults, simple UI chrome, the command set, and canvas backgrounds.
It is **not** the CLI `--open-profile export|viewer` flag, which only packs
open-time performance and export switches.

## Built-in profiles

| | `viewer` | `gis` | `editor` |
| --- | --- | --- | --- |
| Open mode | `Read` | `Read` | `Write` |
| Text / progressive | background text, progressive on | same as viewer | background text |
| Commands | view / measure / layer / find / export | same as viewer | all commands |
| Command line / ribbon defaults | hidden | hidden | shown |
| Model / paper background | both black (`0x000000`) | light reference (`0xffffff`) | AutoCAD: model black, paper white |
| Clear alpha | `1` (opaque) | `0` (transparent overlay) | `1` |
| Paper sheet | hidden (`displayPaperBackground: false`) | hidden (`displayPaperBackground: false`) | shown |
| simple-viewer chrome | reduced toolbar | dock open, layer-focused toolbar | today's simple UI |

`viewer` and `gis` do not register draw / modify / `QNEW` commands. `OPEN`,
`ZOOM`, measure, and layer commands stay available.

Both also set `displayPaperBackground: false`, so paper space uses the same
full-canvas background as model space. The gray exterior and paper sheet are
not drawn. Hosts can turn the AutoCAD sheet back on with
`settings: { displayPaperBackground: true }`.

`gis` is meant for overlaying CAD linework on a map. The RGB values are the
ACI-7 reference colours (light reference draws white entities as black). Clear
alpha `0` keeps the WebGL canvas transparent after open and layout switches.
The profile does not add projection or georeferencing.

`cad-editor` always keeps the Vue shell (`simpleUi: false`). Choosing
`profile="viewer"` or `profile="gis"` still changes open mode, settings,
commands, and backgrounds.

`cad-editor-demo` starts from the `editor` profile and passes
`profile="editor"` to `MlCadViewer`. `cad-simple-viewer-demo` starts from the
`viewer` profile and passes `profile: 'viewer'` to
`AcApDocManager.createInstance`. Both still override host-specific chrome,
workers, and landing open options.

## cad-simple-viewer

```typescript
import {
  AcApDocManager,
  acapGetProfile,
  acapMergeProfile
} from '@mlightcad/cad-simple-viewer'

AcApDocManager.createInstance({
  profile: 'viewer',
  container,
  autoResize: true,
  disableExport: true,
  simpleUi: { toolbar: { placement: 'left' } },
  settings: { isShowCommandLine: true }
})
```

Host fields win over the profile. Nested objects such as `simpleUi` merge;
`simpleUi: false` replaces profile chrome entirely. `toolbar.items` arrays
replace rather than concatenate.

Derive a custom profile from a built-in one:

```typescript
profile: acapMergeProfile(acapGetProfile('gis'), {
  background: { alpha: 1 },
  settings: { isShowEntityInfo: true }
})
```

`AcApDocManager.instance.profile` is the resolved bundle.
`profileCommandSet` is `'all'` when no profile was selected.

Deployment fields (`container`, size, workers, `baseUrl`, plugins) stay on the
host call and are not part of a built-in profile.

## cad-editor

```vue
<MlCadViewer profile="viewer" :url="drawingUrl" />
```

Explicit props still win. `<MlCadViewer profile="viewer" :mode="AcEdOpenMode.Write" />`
opens with write access, but the command set still follows the profile unless
the host overrides `commands`. Omitting `profile` keeps today's editor defaults
(`Write`, main-thread draw, background text loading, white paper).

## Settings layers

Later layers win:

1. Built-in defaults
2. Profile `settings`
3. Host `AcApSettingManager.configure({ defaults })`
4. Host `createInstance({ settings })`
5. User `localStorage`
6. Session overrides (`persist: false`)

A saved user preference can still hide or show the command line after a
profile is applied. Demos should keep their own `storageKey`.

## Headless and CLI

Do **not** default CLI, MCP, or headless exporters to the `viewer` profile.
Those paths keep today's open and export defaults unless the host asks for a
profile explicitly.

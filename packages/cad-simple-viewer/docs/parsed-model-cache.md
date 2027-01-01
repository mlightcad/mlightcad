# Parsed-model cache

The parsed-model cache stores a parser's result, not the original DWG and not
rendered geometry. A cache hit skips the parser stage; the usual conversion
into `AcDbDatabase` and viewer rendering still run.

## Scope and trade-offs

This is an opt-in parser-result reuse API for hosts that own their cache
provider. It is not a renderer-ready display list, a compact 1:N distribution
format, or a guarantee that the full drawing open will be faster.

The local structured-clone codec preserves typed arrays without JSON
serialization, but it does not compact the parsed object graph. The JSON codec
for remote providers serializes typed arrays as numeric arrays. HTTP
compression can reduce bytes in transit; after decoding, the expanded model
still has to be read, converted into `AcDbDatabase`, and rendered. Hosts should
evaluate payload size and full-open time for their own drawings before
persisting or distributing parsed models.

Caching is opt-in. The core viewer does not register a DWG parser or upload
drawings. Hosts choose the parser, provider, parser revision, and parse-options
key, and can supply a remote provider backed by their own authenticated API.
The cad-editor-demo keeps caching disabled until the user enables **Local
parsed-model cache** in the landing-page Options. On a miss, the demo persists
the result only if parsing took at least 8 seconds on that browser. This is
measured per open, so a small but unusually expensive drawing can be cached,
while a large but quick parse need not occupy storage. Existing cache hits are
still used regardless of the admission threshold. The demo's Playwright server
sets the threshold to `0` so small synthetic fixtures can exercise cache
storage and direct-open behavior independently of parse timing.

## Local IndexedDB cache

`AcApIndexedDbParsedModelCacheProvider` stores opaque codec payloads in the
browser. Its defaults cap the cache at 100 entries and 512 MiB, evicting the
least recently accessed entries first. The local demo uses the
`AcApStructuredCloneParsedModelCacheCodec`: IndexedDB preserves typed arrays,
BigInt, `NaN`, and signed zero without expanding typed arrays into JSON number
arrays. Cache writes are scheduled outside the open path; open does not wait
for an IndexedDB write. `payloadBytes` is an estimate used for eviction.
Entries record `sourceBytes` when known so hosts can inspect cache expansion
relative to the original drawing; older entries may omit it.

Pass the same provider to the converter wrapper and the viewer/manager. Supply
its `currentContext` so `listEntries()` and the next cache lookup purge records
from older parser, parser-library, format, or parse-option versions. Derive
`parserVersion` from the installed package versions at build time; the demo
includes both `@mlightcad/libredwg-converter` and its transitive
`@mlightcad/libredwg-web` version in the identity.

The built-in store currently uses the IndexedDB database name
`mlightcad-parsed-model-cache-v1` and IndexedDB schema version `2`. Upgrading
from schema version 1 clears old entries because their payloads used a
different representation. The schema version is separate from the codec's
format version. Parsed cache data is disposable.

```typescript
import {
  AcApDocManager,
  AcApIndexedDbParsedModelCacheProvider,
  AcApStructuredCloneParsedModelCacheCodec,
  acapWithParsedModelCache
} from '@mlightcad/cad-simple-viewer'
import {
  type AcDbDatabaseConverter,
  AcDbDatabaseConverterManager,
  AcDbFileType
} from '@mlightcad/data-model'
import { AcDbLibreDwgConverter } from '@mlightcad/libredwg-converter'

type LibreDwgModel =
  InstanceType<typeof AcDbLibreDwgConverter> extends AcDbDatabaseConverter<
    infer TModel
  >
    ? TModel
    : never

const isDwgDatabase = (value: unknown): value is LibreDwgModel => {
  if (!isRecord(value)) return false
  const tables = value['tables']
  if (
    !isRecord(tables) ||
    !isRecord(value['objects']) ||
    !isRecord(value['header']) ||
    !Array.isArray(value['entities']) ||
    !Array.isArray(value['classes'])
  ) {
    return false
  }
  return [
    'APPID',
    'BLOCK_RECORD',
    'DIMSTYLE',
    'LAYER',
    'LTYPE',
    'STYLE',
    'VPORT'
  ].every(name => {
    const table = tables[name]
    return isRecord(table) && Array.isArray(table['entries'])
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

declare const LIBREDWG_CONVERTER_VERSION: string
declare const LIBREDWG_WEB_VERSION: string

const parserId = '@mlightcad/libredwg-converter'
// Inject both values from the installed package manifests at build time.
const parserVersion =
  `libredwg-converter@${LIBREDWG_CONVERTER_VERSION};` +
  `libredwg-web@${LIBREDWG_WEB_VERSION}`
const converterConfig = {
  convertByEntityType: false,
  useWorker: true,
  parserWorkerUrl: '/assets/libredwg-parser-worker.js'
}
const optionsKey = JSON.stringify({
  convertByEntityType: converterConfig.convertByEntityType
})
const cacheIdentity = {
  parserId,
  parserVersion,
  namespaceKey: '',
  formatVersion: 2,
  optionsKey
}
const cacheProvider = new AcApIndexedDbParsedModelCacheProvider({
  currentContext: cacheIdentity
})
let parsedModelCacheEnabled = false
const CachedLibreDwgConverter = acapWithParsedModelCache(
  AcDbLibreDwgConverter,
  {
    provider: cacheProvider,
    codec: new AcApStructuredCloneParsedModelCacheCodec<LibreDwgModel>({
      isModel: isDwgDatabase
    }),
    parserId,
    parserVersion,
    optionsKey,
    minimumSourceBytes: 0,
    minimumParseDurationMs: 8_000,
    isEnabled: () => parsedModelCacheEnabled
  }
)

AcDbDatabaseConverterManager.instance.register(
  AcDbFileType.DWG,
  new CachedLibreDwgConverter(converterConfig)
)
AcApDocManager.createInstance({ parsedModelCacheProvider: cacheProvider })
```

The demo sets `parsedModelCacheEnabled` from the user's saved opt-in before
opening each drawing. A disabled cache wrapper calls the original parser
directly without hashing or accessing IndexedDB. A host should pass the same
provider instance to both the converter wrapper and its `AcApDocManager` or
`MlCadViewer`; passing it to only one side leaves cache lookup or cache
management unwired.

The converter records the source drawing's basename for display when available.
Opening identical content under another name updates that label; it does not
affect the content-based cache key. Full paths and URL query strings are not
stored in the built-in provider. Custom providers also receive this basename;
omit it before sending requests if drawing names are sensitive.

`parserVersion` must change when parser output may change. Include both the
converter package and its parsing-library version; don't maintain a hand-written
version string. `optionsKey` must identify every parse-affecting option.
`currentContext` removes entries with an old parser/format/options identity
instead of merely leaving them unused. Set `namespaceKey` to a non-secret,
stable tenant or user partition when cached drawings must not be reused across
those scopes.

The JSON codec remains available for providers that need a byte payload for a
remote backend. It writes a versioned UTF-8 envelope and preserves `BigInt`,
numeric typed arrays, non-finite floating-point values, and signed zero. Its
model guard validates decoded parser data before conversion. `getSource()` is
lazy: local IndexedDB storage never copies the source file; a remote provider
calls it only when its backend needs the original bytes.

## Host-owned shared backend

A remote provider implements `AcApParsedModelCacheProvider.resolve`. It
receives the source hash, parser/format versions, options key, and a lazy
`getSource()` callback. It can ask the host backend to return a shared cached
model or, on a miss, request a source copy for server-side parsing. If local
parsing is the fallback, call the supplied `create()` callback. The callback's
result and a server-produced result must use the same codec format. The built-in
IndexedDB provider never calls `getSource()`.

Providers can also implement `get(context)` to retrieve an existing payload
without source bytes. The demo landing page's **Cached drawings** list uses
`listEntries()` and `get()` to open a cached model directly. This supports a
host that lists authorized drawing entries and fetches parsed payloads by
cache context, without downloading the original DWG again.

`AcApCachedDatabaseConverterOptions.minimumParseDurationMs` controls whether a
new local parse is worth retaining. The converter supplies a `shouldStore()`
callback with each miss request; providers must honor it after `create()`
resolves. When it returns `false`, the provider returns the freshly parsed
payload for the current open but does not persist it. The default is `0`, so
hosts that do not need admission filtering keep every valid parse result.

To open a selected entry, prepare an explicit cache-read option and pass it
through the normal document-open path. Cache state is not encoded in an empty
`ArrayBuffer` identity token, so ordinary buffer copies do not invalidate it.
The converter decodes the cached parse result, then performs the usual database
conversion:

```typescript
import {
  AcApDocManager,
  AcEdOpenMode,
  acapIsParsedModelCacheReadConverter,
  type AcApParsedModelCacheEntry
} from '@mlightcad/cad-simple-viewer'
import {
  AcDbDatabaseConverterManager,
  AcDbFileType
} from '@mlightcad/data-model'

async function openCachedEntry(entry: AcApParsedModelCacheEntry) {
  const converter = AcDbDatabaseConverterManager.instance.get(AcDbFileType.DWG)
  if (!acapIsParsedModelCacheReadConverter(converter)) {
    throw new Error('The DWG converter cannot open cached entries.')
  }

  const fileName = entry.displayName ?? 'cached-drawing.dwg'
  const parsedModelCacheRead = await converter.prepareCachedReadEntry(entry)
  await AcApDocManager.instance.openDocument(fileName, new ArrayBuffer(0), {
    fileName,
    mode: AcEdOpenMode.Read,
    parsedModelCacheRead
  })
}
```

The browser-side API does not prescribe an HTTP route or backend database.
Applications should authenticate and authorize every request; a matching
content hash is not permission to access another user's drawing. Wrap only
recoverable cache-service failures in `AcApParsedModelCacheProviderError`; the
converter will then fall back to local parsing. Propagate fatal errors such as
authorization failures without wrapping them, so they are not treated as a
cache miss. Providers may implement `listEntries`, `delete`, and `clear` to
enable the corresponding cache-management actions. `displayName` and
`applicationVersion` are display metadata and do not affect the cache key.

The JSON codec is also available from the lightweight
`@mlightcad/cad-simple-viewer/parsed-model-cache` entry point for server-side
serialization. It returns UTF-8 JSON bytes, which a backend may compress with
Brotli for storage and transport. Return the decoded JSON codec payload to
`resolve` (or use HTTP `Content-Encoding: br`, which browsers decode before the
provider receives the response body). The local IndexedDB provider instead
stores the structured-clone object directly.

## User controls

When the provider supports listing or clearing, the editor adds **Drawing
Cache** to the File menu. Users can inspect cached parser/version, size, and
date, remove individual entries, or clear all entries. These actions remove
parsed cache data only; they do not delete the original drawing or alter the
currently open document.

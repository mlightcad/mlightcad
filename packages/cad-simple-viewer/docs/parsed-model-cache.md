# Parsed-model cache

The parsed-model cache stores a parser's result, not the original DWG and not
rendered geometry. A cache hit skips the parser stage; the usual conversion
into `AcDbDatabase` and viewer rendering still run.

Caching is opt-in. The core viewer does not register a DWG parser or upload
drawings. Hosts choose the parser, provider, parser revision, and parse-options
key, and can supply a remote provider backed by their own authenticated API.

## Local IndexedDB cache

`AcApIndexedDbParsedModelCacheProvider` stores opaque codec payloads in the
browser. Its defaults cap the cache at 100 entries and 512 MiB, evicting older
entries first. Pass the same provider to the converter wrapper and the Vue
viewer to enable the File menu's cache-management dialog:

The built-in store currently uses the IndexedDB database name
`mlightcad-parsed-model-cache-v1` and IndexedDB schema version `1`. The schema
version is separate from the serialized cache format version. Previous
development stores are not migrated; parsed cache data is disposable.

```typescript
import {
  AcApDocManager,
  AcApIndexedDbParsedModelCacheProvider,
  AcApJsonParsedModelCacheCodec,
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

const cacheProvider = new AcApIndexedDbParsedModelCacheProvider()
const converterOptions = {
  convertByEntityType: false,
  useWorker: true,
  parserWorkerUrl: '/assets/libredwg-parser-worker.js'
}
const CachedLibreDwgConverter = acapWithParsedModelCache(
  AcDbLibreDwgConverter,
  {
    provider: cacheProvider,
    codec: new AcApJsonParsedModelCacheCodec<LibreDwgModel>({
      isModel: isDwgDatabase
    }),
    parserId: '@mlightcad/libredwg-converter',
    parserVersion: '3.16.30',
    optionsKey: 'convertByEntityType=false'
  }
)

AcDbDatabaseConverterManager.instance.register(
  AcDbFileType.DWG,
  new CachedLibreDwgConverter(converterOptions)
)
AcApDocManager.createInstance({ parsedModelCacheProvider: cacheProvider })
```

The converter records the source drawing's basename for display when available.
Opening identical content under another name updates that label; it does not
affect the content-based cache key. Full paths and URL query strings are not
stored in the built-in provider. Custom providers also receive this basename;
omit it before sending requests if drawing names are sensitive.

`parserVersion` must change when parser output may change. `optionsKey` must
identify every parse-affecting option. Set `namespaceKey` to a non-secret,
stable tenant or user partition when cached drawings must not be reused across
those scopes. `AcApJsonParsedModelCacheCodec` writes a versioned UTF-8 JSON
envelope and preserves `BigInt`, numeric typed arrays (including mesh and
point-cloud arrays), and non-finite floating-point values. Its model guard
validates the decoded parser model before conversion.

## Host-owned shared backend

A remote provider implements `AcApParsedModelCacheProvider.resolve`. It
receives the source hash, parser/format versions, options key, and original
source bytes. It can ask the host backend to return a shared cached model or,
on a miss, upload the source for server-side parsing. If local parsing is the
fallback, call the supplied `create()` callback. The callback's result and a
server-produced result must use the same codec format.

Providers can also implement `get(context)` to retrieve an existing payload
without source bytes. The demo landing page's **Cached drawings** list uses
`listEntries()` and `get()` to open a cached model directly. This supports a
host that lists authorized drawing entries and fetches parsed payloads by
cache context, without downloading the original DWG again.

To open a selected entry, obtain its payload token from the registered
cache-wrapped converter and pass that token through the normal document-open
path. The converter decodes the cached parse result, then performs the usual
database conversion:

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
  const data = await converter.prepareCachedReadData(entry)
  await AcApDocManager.instance.openDocument(fileName, data, {
    fileName,
    mode: AcEdOpenMode.Read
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

The codec is also available from the lightweight
`@mlightcad/cad-simple-viewer/parsed-model-cache` entry point for server-side
serialization. The codec returns UTF-8 JSON bytes. A backend may compress those
bytes with Brotli for storage and transport; return the decoded codec payload
to `resolve` (or use HTTP `Content-Encoding: br`, which browsers decode before
the provider receives the response body). The built-in IndexedDB provider
stores payload bytes as-is.

## User controls

When the provider supports listing or clearing, the editor adds **Drawing
Cache** to the File menu. Users can inspect cached parser/version, size, and
date, remove individual entries, or clear all entries. These actions remove
parsed cache data only; they do not delete the original drawing or alter the
currently open document.

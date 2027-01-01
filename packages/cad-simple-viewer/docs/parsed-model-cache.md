# Host-owned parsed-model cache API

The cache API lets a host reuse a parser result. It does not provide storage, a
payload format, cache-management UI, or a built-in cache. The host owns the
provider, codec, authorization, retention policy, and any listing or deletion
controls.

A cache hit skips the parser stage only. The parsed model is still converted
into `AcDbDatabase`, and viewer geometry is still generated and rendered on
each open. This API is not a compact display list or a guarantee of faster
full-open time.

## Wrap a registered parser

Implement `AcApParsedModelCacheProvider.resolve` using host-owned storage and
implement a codec for the payload format the host chooses. Include source hash,
parser/library versions, parse options, format version, and any required
tenant/user namespace in the cache identity.

```typescript
import {
  type AcApParsedModelCacheCodec,
  type AcApParsedModelCacheContext,
  type AcApParsedModelCacheProvider,
  AcApParsedModelCacheFormatError,
  acapWithParsedModelCache
} from '@mlightcad/cad-simple-viewer'
import {
  type AcDbDatabaseConverter,
  type AcDbParsingTaskResult,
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

const parserId = '@mlightcad/libredwg-converter'
const parserVersion = 'libredwg-converter@<version>;libredwg-web@<version>'
const optionsKey = JSON.stringify({ convertByEntityType: false })
declare const yourBackend: {
  get(context: AcApParsedModelCacheContext): Promise<unknown | undefined>
  put(context: AcApParsedModelCacheContext, payload: unknown): Promise<void>
}
declare function yourEncode(
  result: AcDbParsingTaskResult<LibreDwgModel>,
  context: AcApParsedModelCacheContext
): Promise<unknown>
declare function yourDecodeAndValidate(
  payload: unknown,
  context: AcApParsedModelCacheContext
): Promise<AcDbParsingTaskResult<LibreDwgModel>>

const codec: AcApParsedModelCacheCodec<LibreDwgModel> = {
  formatVersion: 1,
  async encode(result, context) {
    // Encode and validate using a format owned by your application.
    return yourEncode(result, context)
  },
  async decode(payload, context) {
    try {
      return await yourDecodeAndValidate(payload, context)
    } catch (error) {
      throw new AcApParsedModelCacheFormatError(
        'The cached parse payload is invalid.',
        error
      )
    }
  }
}

const provider = {
  async resolve(request) {
    const cached = await yourBackend.get(request.context)
    if (cached !== undefined) return cached

    // The local parser is used if the backend does not parse the source.
    const payload = await request.create()
    if (request.shouldStore?.() ?? true) {
      await yourBackend.put(request.context, payload)
    }
    return payload
  },
  async get(context) {
    return yourBackend.get(context)
  }
} satisfies AcApParsedModelCacheProvider

const CachedLibreDwgConverter = acapWithParsedModelCache(
  AcDbLibreDwgConverter,
  {
    provider,
    codec,
    parserId,
    parserVersion,
    optionsKey,
    namespaceKey: 'host-defined-non-secret-scope',
    minimumParseDurationMs: 8_000
  }
)

AcDbDatabaseConverterManager.instance.register(
  AcDbFileType.DWG,
  new CachedLibreDwgConverter({
    convertByEntityType: false,
    useWorker: true,
    parserWorkerUrl: '/assets/libredwg-parser-worker.js'
  })
)
```

The example's `yourEncode`, `yourDecodeAndValidate`, and `yourBackend` are
host implementations, not library exports. A remote provider may call
`request.getSource()` when it needs the original drawing bytes. The local
provider callback `request.create()` parses the drawing on this client.
Providers must honor `request.shouldStore()` for locally-created results while
still returning that result for the current open.

Wrap the parser only when the host wants caching enabled. Without the wrapper,
the registered converter parses normally. Cache keys are derived from drawing
bytes and parser identity; change parser version, format version, namespace,
or `optionsKey` whenever those inputs change the parsed result.

## Opening a host-cached payload directly

For a host entry selected without the original DWG, fetch its cache context
and payload through the host provider, then pass the prepared read through the
normal document-open flow:

```typescript
import {
  AcApDocManager,
  acapIsParsedModelCacheReadConverter,
  AcEdOpenMode
} from '@mlightcad/cad-simple-viewer'
import type { AcApParsedModelCacheContext } from '@mlightcad/cad-simple-viewer'
import {
  AcDbDatabaseConverterManager,
  AcDbFileType
} from '@mlightcad/data-model'

declare const cacheContext: AcApParsedModelCacheContext
declare const drawingName: string

const converter = AcDbDatabaseConverterManager.instance.get(AcDbFileType.DWG)
if (!acapIsParsedModelCacheReadConverter(converter)) {
  throw new Error('The registered converter does not support cached reads.')
}

const parsedModelCacheRead = await converter.prepareCachedRead(cacheContext)
await AcApDocManager.instance.openDocument(
  drawingName,
  new ArrayBuffer(0),
  {
    fileName: drawingName,
    mode: AcEdOpenMode.Read,
    parsedModelCacheRead
  }
)
```

`prepareCachedRead` validates the parser identity and retrieves the payload
through the provider's `get(context)` method. The converter decodes it and
then performs the normal database conversion.

## Payload and performance limits

The library intentionally defines no interoperable or compact payload format.
Parsed CAD models can be substantially larger than their source DWGs; hosts
should measure their own encoded payload sizes, full-open times, and memory
costs before retaining or distributing them. Compression may reduce bytes in
transit, but does not reduce the decoded model graph or skip database
conversion and rendering.

Wrap provider service failures that should fall back to local parsing in
`AcApParsedModelCacheProviderError`. Do not wrap authorization failures or
other fatal errors: those must propagate rather than silently fall back.
Authorize every backend request independently; a matching content hash is not
permission to access another user's drawing.

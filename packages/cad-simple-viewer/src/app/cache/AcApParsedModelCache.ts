import type { AcDbParsingTaskResult } from '@mlightcad/data-model'

/** Parser and source identity for one parsed-model cache payload. */
export interface AcApParsedModelCacheContext {
  /** Stable key derived from the source hash and parser identity. */
  key: string
  /** SHA-256 hash of the source drawing bytes. */
  sourceSha256: string
  /** Identifier for the parser implementation, such as `libredwg`. */
  parserId: string
  /** Parser build or revision used to produce the result. */
  parserVersion: string
  /** Optional non-secret host/user/tenant partition key. */
  namespaceKey: string
  /** Version of the host-defined payload format. */
  formatVersion: number
  /** Caller-provided identifier for options that affect parsing. */
  optionsKey: string
}

/** Request passed to a host-owned parsed-model cache provider. */
export interface AcApParsedModelCacheRequest {
  context: AcApParsedModelCacheContext
  /** Source size, available without copying the drawing bytes. */
  sourceBytes: number
  /**
   * Lazily creates a copy of the original source bytes. Providers should call
   * this only when their backend needs the source drawing.
   */
  getSource: () => ArrayBuffer
  /** Builds a payload from a locally parsed result on a cache miss. */
  create: () => Promise<unknown>
  /**
   * Indicates whether a locally-created payload should be retained. Providers
   * must still return a non-admitted payload for the current open.
   */
  shouldStore?: () => boolean
}

/**
 * Host-owned storage and resolution API for parsed drawing models.
 *
 * The host supplies storage, payload encoding, authorization, and any cache
 * management UI. This API does not define a persistent payload format.
 */
export interface AcApParsedModelCacheProvider {
  /**
   * Returns a cached payload or creates/resolves one on a miss.
   * Recoverable cache-service failures should be wrapped in
   * {@link AcApParsedModelCacheProviderError}; the converter wrapper then
   * falls back to the original parser. Propagate fatal errors, such as access
   * denial, without wrapping them.
   */
  resolve(request: AcApParsedModelCacheRequest): Promise<unknown>
  /** Reads a cached payload by its complete context without source bytes. */
  get?(
    context: AcApParsedModelCacheContext
  ): Promise<unknown | undefined>
  /** Removes a payload that failed codec validation. */
  invalidate?(context: AcApParsedModelCacheContext): Promise<void>
}

/** Host-supplied encoder and validator for parser results. */
export interface AcApParsedModelCacheCodec<TModel> {
  /** Host-defined format version included in each cache context. */
  readonly formatVersion: number
  encode(
    result: AcDbParsingTaskResult<TModel>,
    context: AcApParsedModelCacheContext
  ): Promise<unknown>
  decode(
    payload: unknown,
    context: AcApParsedModelCacheContext
  ): Promise<AcDbParsingTaskResult<TModel>>
}

/** Error type for recoverable host-provider failures. */
export class AcApParsedModelCacheProviderError extends Error {
  constructor(
    message: string,
    readonly originalError?: unknown
  ) {
    super(message)
    this.name = 'AcApParsedModelCacheProviderError'
  }
}

/** Error type for an invalid, corrupt, or incompatible host payload. */
export class AcApParsedModelCacheFormatError extends Error {
  constructor(
    message: string,
    readonly originalError?: unknown
  ) {
    super(message)
    this.name = 'AcApParsedModelCacheFormatError'
  }
}

/** Creates the stable context used to resolve one parser result. */
export async function acapCreateParsedModelCacheContext(
  source: ArrayBuffer,
  identity: {
    parserId: string
    parserVersion: string
    namespaceKey?: string
    formatVersion: number
    optionsKey?: string
  }
): Promise<AcApParsedModelCacheContext> {
  if (!identity.parserId.trim()) {
    throw new TypeError('parserId must not be empty.')
  }
  if (!identity.parserVersion.trim()) {
    throw new TypeError('parserVersion must not be empty.')
  }
  if (
    !Number.isSafeInteger(identity.formatVersion) ||
    identity.formatVersion < 1
  ) {
    throw new RangeError('formatVersion must be a positive safe integer.')
  }

  const cryptoApi = globalThis.crypto?.subtle
  if (!cryptoApi) {
    throw new AcApParsedModelCacheProviderError(
      'Web Crypto is unavailable; parsed-model caching is disabled.'
    )
  }

  let digest: ArrayBuffer
  try {
    digest = await cryptoApi.digest('SHA-256', source)
  } catch (error) {
    throw new AcApParsedModelCacheProviderError(
      'Could not hash the source drawing for the parsed-model cache.',
      error
    )
  }
  const sourceSha256 = Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
  const optionsKey = identity.optionsKey ?? ''
  const namespaceKey = identity.namespaceKey ?? ''

  return {
    key: JSON.stringify([
      'mlightcad.parsed-model-cache',
      identity.formatVersion,
      identity.parserId,
      identity.parserVersion,
      namespaceKey,
      optionsKey,
      sourceSha256
    ]),
    sourceSha256,
    parserId: identity.parserId,
    parserVersion: identity.parserVersion,
    namespaceKey,
    formatVersion: identity.formatVersion,
    optionsKey
  }
}

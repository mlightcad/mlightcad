import type { AcDbParsingTaskResult } from '@mlightcad/data-model'

/** Metadata that identifies a parsed-model cache entry. */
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
  /** Version of the serialized cache format. */
  formatVersion: number
  /** Caller-provided identifier for options that affect parsing. */
  optionsKey: string
}

/** Summary of a stored parsed-model cache entry, without its payload. */
export interface AcApParsedModelCacheEntry {
  context: AcApParsedModelCacheContext
  /** Basename of one drawing file that produced this content-addressed entry. */
  displayName?: string
  /** Application version that created the cached parser result. */
  applicationVersion?: string
  createdAt: number
  payloadBytes: number
}

/** Request passed to a parsed-model cache provider. */
export interface AcApParsedModelCacheRequest {
  context: AcApParsedModelCacheContext
  /** Optional drawing basename for cache-management UI; not part of the key. */
  displayName?: string
  /** Version of the host application creating the payload, for display only. */
  applicationVersion?: string
  /** Original source bytes; remote providers may send these to their backend. */
  source: ArrayBuffer
  /**
   * Builds a serialized parser result locally.
   *
   * A remote provider can ignore this callback when its backend parses the
   * source drawing and returns the same serialized cache format.
   */
  create: () => Promise<Uint8Array>
}

/**
 * Storage and resolution API for parsed drawing models.
 *
 * A provider can be local (for example IndexedDB) or supplied by the host
 * application to resolve entries through its own authenticated backend.
 */
export interface AcApParsedModelCacheProvider {
  /**
   * Returns a cached payload or creates/resolves one on a miss.
   *
   * Recoverable cache-service failures should be wrapped in
   * {@link AcApParsedModelCacheProviderError}; the converter wrapper will then
   * fall back to the original parser. Propagate fatal errors, such as access
   * denial, without wrapping them.
   */
  resolve(request: AcApParsedModelCacheRequest): Promise<Uint8Array>
  /** Reads a cached payload by its complete context without source bytes. */
  get?(context: AcApParsedModelCacheContext): Promise<Uint8Array | undefined>
  /** Lists entries when the provider supports cache management. */
  listEntries?(): Promise<AcApParsedModelCacheEntry[]>
  /** Deletes one cache entry when supported. */
  delete?(key: string): Promise<void>
  /** Deletes all cache entries when supported. */
  clear?(): Promise<void>
}

/** Codec for serializing and validating parser results before caching. */
export interface AcApParsedModelCacheCodec<TModel> {
  /** Stable format version included in every cache key and payload. */
  readonly formatVersion: number
  encode(
    result: AcDbParsingTaskResult<TModel>,
    context: AcApParsedModelCacheContext
  ): Promise<Uint8Array>
  decode(
    payload: Uint8Array,
    context: AcApParsedModelCacheContext
  ): Promise<AcDbParsingTaskResult<TModel>>
}

/** Error type for recoverable cache-provider failures. */
export class AcApParsedModelCacheProviderError extends Error {
  constructor(
    message: string,
    readonly originalError?: unknown
  ) {
    super(message)
    this.name = 'AcApParsedModelCacheProviderError'
  }
}

/** Error type for an invalid, corrupt, or incompatible serialized payload. */
export class AcApParsedModelCacheFormatError extends Error {
  constructor(
    message: string,
    readonly originalError?: unknown
  ) {
    super(message)
    this.name = 'AcApParsedModelCacheFormatError'
  }
}

/** Options for constructing a JSON cache codec. */
export interface AcApJsonParsedModelCacheCodecOptions<TModel> {
  /** Type guard that rejects cache payloads for a different parser model. */
  isModel(value: unknown): value is TModel
  /** Increment when the JSON representation changes. Defaults to `1`. */
  formatVersion?: number
}

/**
 * JSON codec for parser results containing plain objects, BigInt, and standard
 * numeric typed arrays.
 *
 * @param options - Model validator and optional format version
 */
export class AcApJsonParsedModelCacheCodec<
  TModel
> implements AcApParsedModelCacheCodec<TModel> {
  readonly formatVersion: number
  private readonly _isModel: (value: unknown) => value is TModel

  constructor(options: AcApJsonParsedModelCacheCodecOptions<TModel>) {
    this.formatVersion = options.formatVersion ?? 1
    if (!Number.isSafeInteger(this.formatVersion) || this.formatVersion < 1) {
      throw new RangeError('formatVersion must be a positive safe integer.')
    }
    this._isModel = options.isModel
  }

  async encode(
    result: AcDbParsingTaskResult<TModel>,
    context: AcApParsedModelCacheContext
  ): Promise<Uint8Array> {
    if (context.formatVersion !== this.formatVersion) {
      throw new AcApParsedModelCacheFormatError(
        'The cache context format version does not match the codec.'
      )
    }
    if (result.model == null || !this._isModel(result.model)) {
      throw new AcApParsedModelCacheFormatError(
        'The parser did not return a valid model to cache.'
      )
    }
    if (
      !Number.isSafeInteger(result.data?.unknownEntityCount) ||
      result.data.unknownEntityCount < 0
    ) {
      throw new AcApParsedModelCacheFormatError(
        'The parser returned invalid parse statistics.'
      )
    }

    try {
      const json = JSON.stringify(
        {
          format: 'mlightcad.parsed-model-cache',
          formatVersion: this.formatVersion,
          parserId: context.parserId,
          parserVersion: context.parserVersion,
          namespaceKey: context.namespaceKey,
          sourceSha256: context.sourceSha256,
          optionsKey: context.optionsKey,
          result
        },
        encodeSpecialValues
      )
      if (json == null) {
        throw new Error('The parser result could not be serialized.')
      }
      return new TextEncoder().encode(json)
    } catch (error) {
      if (error instanceof AcApParsedModelCacheFormatError) throw error
      throw new AcApParsedModelCacheFormatError(
        'The parser result could not be serialized as JSON.',
        error
      )
    }
  }

  async decode(
    payload: Uint8Array,
    context: AcApParsedModelCacheContext
  ): Promise<AcDbParsingTaskResult<TModel>> {
    let envelope: unknown
    try {
      envelope = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(payload),
        decodeSpecialValues
      )
    } catch (error) {
      throw new AcApParsedModelCacheFormatError(
        'The cached parser payload is not valid JSON.',
        error
      )
    }

    if (
      !isRecord(envelope) ||
      envelope['format'] !== 'mlightcad.parsed-model-cache' ||
      envelope['formatVersion'] !== this.formatVersion ||
      context.formatVersion !== this.formatVersion ||
      envelope['parserId'] !== context.parserId ||
      envelope['parserVersion'] !== context.parserVersion ||
      envelope['namespaceKey'] !== context.namespaceKey ||
      envelope['sourceSha256'] !== context.sourceSha256 ||
      envelope['optionsKey'] !== context.optionsKey
    ) {
      throw new AcApParsedModelCacheFormatError(
        'The cached parser payload does not match the requested drawing or parser version.'
      )
    }

    const result = envelope['result']
    const resultData = isRecord(result) ? result['data'] : undefined
    const unknownEntityCount = isRecord(resultData)
      ? resultData['unknownEntityCount']
      : undefined
    if (
      !isRecord(result) ||
      !this._isModel(result['model']) ||
      !isRecord(resultData) ||
      typeof unknownEntityCount !== 'number' ||
      !Number.isSafeInteger(unknownEntityCount) ||
      unknownEntityCount < 0
    ) {
      throw new AcApParsedModelCacheFormatError(
        'The cached parser payload does not contain a valid parser result.'
      )
    }

    return {
      model: result['model'],
      data: { unknownEntityCount }
    }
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

function encodeSpecialValues(_key: string, value: unknown): unknown {
  const typedArray = getTypedArrayValues(value)
  if (typedArray) {
    return {
      __mlightcadParsedModelCacheValue: 'typedarray',
      constructor: typedArray.constructor,
      values: typedArray.values
    }
  }
  if (typeof value === 'bigint') {
    return {
      __mlightcadParsedModelCacheValue: 'bigint',
      value: value.toString()
    }
  }
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || Object.is(value, -0))
  ) {
    return {
      __mlightcadParsedModelCacheValue: 'number',
      value: Object.is(value, -0)
        ? '-0'
        : Number.isNaN(value)
          ? 'NaN'
          : value > 0
            ? 'Infinity'
            : '-Infinity'
    }
  }
  return value
}

function decodeSpecialValues(_key: string, value: unknown): unknown {
  if (!isRecord(value)) return value
  const specialValueType = value['__mlightcadParsedModelCacheValue']
  if (specialValueType === 'typedarray') {
    if (
      typeof value['constructor'] !== 'string' ||
      !Array.isArray(value['values'])
    ) {
      throw new AcApParsedModelCacheFormatError(
        'The cached typed-array payload is malformed.'
      )
    }
    return restoreTypedArray(value['constructor'], value['values'])
  }
  if (specialValueType === 'bigint') {
    if (typeof value['value'] !== 'string') {
      throw new AcApParsedModelCacheFormatError(
        'The cached BigInt payload is malformed.'
      )
    }
    try {
      return BigInt(value['value'])
    } catch (error) {
      throw new AcApParsedModelCacheFormatError(
        'The cached BigInt payload is invalid.',
        error
      )
    }
  }
  if (specialValueType === 'number') {
    switch (value['value']) {
      case '-0':
        return -0
      case 'NaN':
        return Number.NaN
      case 'Infinity':
        return Number.POSITIVE_INFINITY
      case '-Infinity':
        return Number.NEGATIVE_INFINITY
      default:
        throw new AcApParsedModelCacheFormatError(
          'The cached non-finite number payload is invalid.'
        )
    }
  }
  return value
}

function getTypedArrayValues(
  value: unknown
): { constructor: string; values: Array<number | bigint> } | undefined {
  if (value instanceof Int8Array) {
    return { constructor: 'Int8Array', values: Array.from(value) }
  }
  if (value instanceof Uint8Array) {
    return { constructor: 'Uint8Array', values: Array.from(value) }
  }
  if (value instanceof Uint8ClampedArray) {
    return { constructor: 'Uint8ClampedArray', values: Array.from(value) }
  }
  if (value instanceof Int16Array) {
    return { constructor: 'Int16Array', values: Array.from(value) }
  }
  if (value instanceof Uint16Array) {
    return { constructor: 'Uint16Array', values: Array.from(value) }
  }
  if (value instanceof Int32Array) {
    return { constructor: 'Int32Array', values: Array.from(value) }
  }
  if (value instanceof Uint32Array) {
    return { constructor: 'Uint32Array', values: Array.from(value) }
  }
  if (value instanceof Float32Array) {
    return { constructor: 'Float32Array', values: Array.from(value) }
  }
  if (value instanceof Float64Array) {
    return { constructor: 'Float64Array', values: Array.from(value) }
  }
  if (typeof BigInt64Array !== 'undefined' && value instanceof BigInt64Array) {
    return { constructor: 'BigInt64Array', values: Array.from(value) }
  }
  if (
    typeof BigUint64Array !== 'undefined' &&
    value instanceof BigUint64Array
  ) {
    return { constructor: 'BigUint64Array', values: Array.from(value) }
  }
  return undefined
}

function restoreTypedArray(
  constructor: string,
  values: unknown[]
): ArrayBufferView {
  switch (constructor) {
    case 'Int8Array':
      validateIntegerValues(values, -128, 127)
      return Int8Array.from(values as number[])
    case 'Uint8Array':
      validateIntegerValues(values, 0, 255)
      return Uint8Array.from(values as number[])
    case 'Uint8ClampedArray':
      validateIntegerValues(values, 0, 255)
      return Uint8ClampedArray.from(values as number[])
    case 'Int16Array':
      validateIntegerValues(values, -32768, 32767)
      return Int16Array.from(values as number[])
    case 'Uint16Array':
      validateIntegerValues(values, 0, 65535)
      return Uint16Array.from(values as number[])
    case 'Int32Array':
      validateIntegerValues(values, -2147483648, 2147483647)
      return Int32Array.from(values as number[])
    case 'Uint32Array':
      validateIntegerValues(values, 0, 4294967295)
      return Uint32Array.from(values as number[])
    case 'Float32Array':
      validateNumberValues(values)
      return Float32Array.from(values as number[])
    case 'Float64Array':
      validateNumberValues(values)
      return Float64Array.from(values as number[])
    case 'BigInt64Array':
      validateBigIntValues(
        values,
        BigInt('-9223372036854775808'),
        BigInt('9223372036854775807')
      )
      return BigInt64Array.from(values as bigint[])
    case 'BigUint64Array':
      validateBigIntValues(values, BigInt('0'), BigInt('18446744073709551615'))
      return BigUint64Array.from(values as bigint[])
    default:
      throw new AcApParsedModelCacheFormatError(
        `Unsupported typed-array constructor '${constructor}' in the cached parser model.`
      )
  }
}

function validateNumberValues(values: unknown[]): asserts values is number[] {
  if (!values.every(value => typeof value === 'number')) {
    throw new AcApParsedModelCacheFormatError(
      'The cached typed-array payload contains a non-number value.'
    )
  }
}

function validateIntegerValues(
  values: unknown[],
  min: number,
  max: number
): asserts values is number[] {
  validateNumberValues(values)
  if (
    !values.every(
      value => Number.isSafeInteger(value) && value >= min && value <= max
    )
  ) {
    throw new AcApParsedModelCacheFormatError(
      'The cached integer typed-array payload contains an out-of-range value.'
    )
  }
}

function validateBigIntValues(
  values: unknown[],
  min: bigint,
  max: bigint
): asserts values is bigint[] {
  if (
    !values.every(
      value => typeof value === 'bigint' && value >= min && value <= max
    )
  ) {
    throw new AcApParsedModelCacheFormatError(
      'The cached BigInt typed-array payload contains an out-of-range value.'
    )
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

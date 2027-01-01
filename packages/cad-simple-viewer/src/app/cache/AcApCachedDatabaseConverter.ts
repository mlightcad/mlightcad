import type {
  AcDbDatabase,
  AcDbDatabaseConverter,
  AcDbDatabaseConverterReadOptions,
  AcDbParsingTaskResult
} from '@mlightcad/data-model'

import {
  acapCreateParsedModelCacheContext,
  type AcApParsedModelCacheCodec,
  type AcApParsedModelCacheContext,
  AcApParsedModelCacheFormatError,
  type AcApParsedModelCacheProvider,
  AcApParsedModelCacheProviderError
} from './AcApParsedModelCache.js'

export interface AcApParsedModelCacheRead {
  context: AcApParsedModelCacheContext
  payload: unknown
}

/** Constructor type accepted by {@link acapWithParsedModelCache}. */
export type AcApDatabaseConverterConstructor<
  TModel,
  TArgs extends unknown[]
> = new (...args: TArgs) => AcDbDatabaseConverter<TModel>

/** Extra operation exposed by converters returned from the cache wrapper. */
export interface AcApParsedModelCacheReadConverter {
  /** Retrieves a payload for explicit use in document-open options. */
  prepareCachedRead(
    context: AcApParsedModelCacheContext
  ): Promise<AcApParsedModelCacheRead>
}

/** Constructor returned by {@link acapWithParsedModelCache}. */
export type AcApParsedModelCacheConverterConstructor<
  TModel,
  TArgs extends unknown[]
> = new (
  ...args: TArgs
) => AcDbDatabaseConverter<TModel> & AcApParsedModelCacheReadConverter

/** Checks whether a registered converter can open parsed cache entries directly. */
export function acapIsParsedModelCacheReadConverter(
  value: unknown
): value is AcDbDatabaseConverter<unknown> & AcApParsedModelCacheReadConverter {
  return (
    typeof value === 'object' &&
    value !== null &&
    'prepareCachedRead' in value &&
    typeof value.prepareCachedRead === 'function'
  )
}

const cacheReadsByDatabase = new WeakMap<
  AcDbDatabase,
  AcApParsedModelCacheRead
>()

/**
 * Makes an explicit cached read available to the registered converter during
 * one database read, without encoding cache state in an ArrayBuffer identity.
 */
export function acapWithParsedModelCacheRead<T>(
  database: AcDbDatabase,
  cachedRead: AcApParsedModelCacheRead | undefined,
  read: () => Promise<T>
): Promise<T> {
  if (!cachedRead) return read()
  const previous = cacheReadsByDatabase.get(database)
  cacheReadsByDatabase.set(database, cachedRead)
  cachedRead = undefined

  const restore = () => {
    if (previous) {
      cacheReadsByDatabase.set(database, previous)
    } else {
      cacheReadsByDatabase.delete(database)
    }
  }
  let reading: Promise<T>
  try {
    reading = read()
  } catch (error) {
    restore()
    throw error
  }
  return reading.finally(restore)
}

function acapTakeParsedModelCacheRead(
  database: AcDbDatabase
): AcApParsedModelCacheRead | undefined {
  const cachedRead = cacheReadsByDatabase.get(database)
  cacheReadsByDatabase.delete(database)
  return cachedRead
}

/** Options for adding parsed-model caching to a database converter. */
export interface AcApCachedDatabaseConverterOptions<TModel> {
  provider: AcApParsedModelCacheProvider
  codec: AcApParsedModelCacheCodec<TModel>
  parserId: string
  parserVersion: string
  /** Optional non-secret host/user/tenant partition key. */
  namespaceKey?: string
  /** Stable identifier for parser options that affect its result. */
  optionsKey?: string
  /** Whether this particular open is opted in to cache lookup and storage. */
  isEnabled?: () => boolean
  /** Skip parsed-model caching for smaller source files; defaults to `0`. */
  minimumSourceBytes?: number
  /**
   * Persist a miss only when local parsing takes at least this long.
   * Defaults to `0`, which admits every valid parse result.
   */
  minimumParseDurationMs?: number
  /** Called when cache access or cached payload validation fails. */
  onCacheError?: (error: unknown) => void
}

/**
 * Returns a converter subclass that caches the result of its protected
 * `parse` stage while leaving the subsequent database conversion unchanged.
 *
 * The provider receives the original drawing bytes and a local-build callback.
 * A host backend may resolve a miss by parsing server-side and returning the
 * codec's serialized payload instead of invoking that callback.
 *
 * @param Converter - Existing data-model converter constructor
 * @param options - Parser identity, codec, and storage provider
 */
export function acapWithParsedModelCache<TModel, TArgs extends unknown[]>(
  Converter: AcApDatabaseConverterConstructor<TModel, TArgs>,
  options: AcApCachedDatabaseConverterOptions<TModel>
): AcApParsedModelCacheConverterConstructor<TModel, TArgs> {
  const minimumSourceBytes = options.minimumSourceBytes ?? 0
  const minimumParseDurationMs = options.minimumParseDurationMs ?? 0
  if (!Number.isSafeInteger(minimumSourceBytes) || minimumSourceBytes < 0) {
    throw new RangeError(
      'minimumSourceBytes must be a non-negative safe integer.'
    )
  }
  if (!Number.isFinite(minimumParseDurationMs) || minimumParseDurationMs < 0) {
    throw new RangeError(
      'minimumParseDurationMs must be a non-negative finite number.'
    )
  }

  const activeReads = new WeakSet<ArrayBuffer>()
  const cachedReadsByData = new WeakMap<ArrayBuffer, AcApParsedModelCacheRead>()
  const reportCacheError =
    options.onCacheError ??
    ((error: unknown) => {
      console.warn(
        '[cad-simple-viewer] Parsed-model cache unavailable; parsing locally.',
        error
      )
    })

  return class AcApCachedDatabaseConverter extends Converter {
    async prepareCachedRead(
      context: AcApParsedModelCacheContext
    ): Promise<AcApParsedModelCacheRead> {
      if (!options.provider.get) {
        throw new AcApParsedModelCacheProviderError(
          'This cache provider cannot open entries without the original drawing bytes.'
        )
      }
      if (
        context.parserId !== options.parserId ||
        context.parserVersion !== options.parserVersion ||
        context.namespaceKey !== (options.namespaceKey ?? '') ||
        context.formatVersion !== options.codec.formatVersion ||
        context.optionsKey !== (options.optionsKey ?? '')
      ) {
        throw new AcApParsedModelCacheFormatError(
          'The cached payload was created by a different parser configuration.'
        )
      }
      const payload = await options.provider.get(context)
      if (payload === undefined) {
        throw new AcApParsedModelCacheProviderError(
          'The host cache payload is no longer available.'
        )
      }
      return { payload, context }
    }

    override async read(
      data: ArrayBuffer,
      database: AcDbDatabase,
      readOptions: AcDbDatabaseConverterReadOptions = {}
    ) {
      const source = activeReads.has(data) ? data.slice(0) : data
      activeReads.add(source)
      const cachedRead = acapTakeParsedModelCacheRead(database)
      if (cachedRead) cachedReadsByData.set(source, cachedRead)

      try {
        return await super.read(source, database, readOptions)
      } finally {
        activeReads.delete(source)
        cachedReadsByData.delete(source)
      }
    }

    protected override async parse(
      data: ArrayBuffer,
      timeout?: number
    ): Promise<AcDbParsingTaskResult<TModel>> {
      const cachedRead = cachedReadsByData.get(data)
      if (cachedRead) {
        const result = await options.codec.decode(
          cachedRead.payload,
          cachedRead.context
        )
        cachedReadsByData.delete(data)
        return result
      }
      if (
        options.isEnabled?.() === false ||
        data.byteLength < minimumSourceBytes
      ) {
        return super.parse(data, timeout)
      }

      let context
      try {
        context = await acapCreateParsedModelCacheContext(data, {
          parserId: options.parserId,
          parserVersion: options.parserVersion,
          namespaceKey: options.namespaceKey,
          formatVersion: options.codec.formatVersion,
          optionsKey: options.optionsKey
        })
      } catch (error) {
        reportCacheError(error)
        return super.parse(data, timeout)
      }

      let localParseResult: AcDbParsingTaskResult<TModel> | undefined
      let locallyCreatedPayload: unknown
      let localParseDurationMs = 0
      const request = {
        context,
        sourceBytes: data.byteLength,
        getSource: () => data.slice(0),
        create: async () => {
          const parseStartedAt = performance.now()
          localParseResult = await super.parse(data, timeout)
          localParseDurationMs = performance.now() - parseStartedAt
          locallyCreatedPayload = await options.codec.encode(
            localParseResult,
            context
          )
          return locallyCreatedPayload
        },
        shouldStore: () => localParseDurationMs >= minimumParseDurationMs
      }

      let payload: unknown
      try {
        payload = await options.provider.resolve(request)
      } catch (error) {
        if (
          !(error instanceof AcApParsedModelCacheProviderError) &&
          !(error instanceof AcApParsedModelCacheFormatError)
        ) {
          throw error
        }
        reportCacheError(error)
        return localParseResult ?? super.parse(data, timeout)
      }

      if (localParseResult != null && payload === locallyCreatedPayload) {
        return localParseResult
      }

      try {
        return await options.codec.decode(payload, context)
      } catch (error) {
        if (!(error instanceof AcApParsedModelCacheFormatError)) throw error
        reportCacheError(error)
        if (options.provider.invalidate) {
          let refreshedPayload: unknown
          try {
            await options.provider.invalidate(context)
            if (localParseResult == null) {
              refreshedPayload = await options.provider.resolve(request)
            }
          } catch (providerError) {
            if (
              !(providerError instanceof AcApParsedModelCacheProviderError) &&
              !(providerError instanceof AcApParsedModelCacheFormatError)
            ) {
              throw providerError
            }
            reportCacheError(providerError)
          }
          if (refreshedPayload !== undefined) {
            try {
              return await options.codec.decode(refreshedPayload, context)
            } catch (refreshError) {
              if (!(refreshError instanceof AcApParsedModelCacheFormatError)) {
                throw refreshError
              }
              reportCacheError(refreshError)
            }
          }
        }
        return localParseResult ?? super.parse(data, timeout)
      }
    }
  }
}

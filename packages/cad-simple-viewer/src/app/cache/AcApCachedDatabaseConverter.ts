import type {
  AcDbDatabase,
  AcDbDatabaseConverter,
  AcDbDatabaseConverterReadOptions,
  AcDbParsingTaskResult
} from '@mlightcad/data-model'

import {
  acapCreateParsedModelCacheContext,
  type AcApParsedModelCacheCodec,
  type AcApParsedModelCacheEntry,
  AcApParsedModelCacheFormatError,
  type AcApParsedModelCacheProvider,
  AcApParsedModelCacheProviderError
} from './AcApParsedModelCache.js'

/** Constructor type accepted by {@link acapWithParsedModelCache}. */
export type AcApDatabaseConverterConstructor<
  TModel,
  TArgs extends unknown[]
> = new (...args: TArgs) => AcDbDatabaseConverter<TModel>

/** Extra operation exposed by converters returned from the cache wrapper. */
export interface AcApParsedModelCacheReadConverter {
  /** Prepares an opaque input token for opening a cached parser result. */
  prepareCachedReadData(entry: AcApParsedModelCacheEntry): Promise<ArrayBuffer>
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
    'prepareCachedReadData' in value &&
    typeof value.prepareCachedReadData === 'function'
  )
}

/** Options for adding parsed-model caching to a database converter. */
export interface AcApCachedDatabaseConverterOptions<TModel> {
  provider: AcApParsedModelCacheProvider
  codec: AcApParsedModelCacheCodec<TModel>
  parserId: string
  parserVersion: string
  /** Host application version to attach to newly created cache metadata. */
  applicationVersion?: string
  /** Optional non-secret host/user/tenant partition key. */
  namespaceKey?: string
  /** Stable identifier for parser options that affect its result. */
  optionsKey?: string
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
  const displayNamesByData = new WeakMap<ArrayBuffer, string | undefined>()
  const cacheHitByData = new WeakMap<ArrayBuffer, { value: boolean }>()
  const cachedReadsByData = new WeakMap<
    ArrayBuffer,
    { payload: Uint8Array; context: AcApParsedModelCacheEntry['context'] }
  >()
  const reportCacheError =
    options.onCacheError ??
    ((error: unknown) => {
      console.warn(
        '[cad-simple-viewer] Parsed-model cache unavailable; parsing locally.',
        error
      )
    })

  return class AcApCachedDatabaseConverter extends Converter {
    async prepareCachedReadData(
      entry: AcApParsedModelCacheEntry
    ): Promise<ArrayBuffer> {
      if (!options.provider.get) {
        throw new AcApParsedModelCacheProviderError(
          'This cache provider cannot open entries without the original drawing bytes.'
        )
      }
      if (
        entry.context.parserId !== options.parserId ||
        entry.context.parserVersion !== options.parserVersion ||
        entry.context.namespaceKey !== (options.namespaceKey ?? '') ||
        entry.context.formatVersion !== options.codec.formatVersion ||
        entry.context.optionsKey !== (options.optionsKey ?? '')
      ) {
        throw new AcApParsedModelCacheFormatError(
          'The cached entry was created by a different parser configuration.'
        )
      }
      const payload = await options.provider.get(entry.context)
      if (!payload) {
        throw new AcApParsedModelCacheProviderError(
          'The cached parser payload is no longer available.'
        )
      }

      const source = new ArrayBuffer(0)
      cachedReadsByData.set(source, { payload, context: entry.context })
      return source
    }

    override async read(
      data: ArrayBuffer,
      database: AcDbDatabase,
      readOptions: AcDbDatabaseConverterReadOptions = {}
    ) {
      // Reusing the same ArrayBuffer in overlapping opens needs distinct keys
      // so each parse can retain its own display name.
      const source = displayNamesByData.has(data) ? data.slice(0) : data
      const displayName = acapResolveCacheDisplayName(database.dwgname)
      const cacheHitState = { value: cachedReadsByData.has(data) }
      displayNamesByData.set(source, displayName)
      cacheHitByData.set(source, cacheHitState)
      const progress = readOptions.progress
      const progressWithCacheHit:
        | NonNullable<AcDbDatabaseConverterReadOptions['progress']>
        | undefined =
        progress == null
          ? undefined
          : async (percentage, stage, status, progressData, error) =>
              progress(
                percentage,
                stage,
                status,
                stage === 'PARSE' && cacheHitState.value
                  ? acapWithCacheHitMarker(progressData)
                  : progressData,
                error
              )
      const optionsWithCacheProgress =
        progressWithCacheHit == null
          ? readOptions
          : { ...readOptions, progress: progressWithCacheHit }

      try {
        return await super.read(source, database, optionsWithCacheProgress)
      } finally {
        displayNamesByData.delete(source)
        cacheHitByData.delete(source)
        cachedReadsByData.delete(source)
      }
    }

    protected override async parse(
      data: ArrayBuffer,
      timeout?: number
    ): Promise<AcDbParsingTaskResult<TModel>> {
      const cachedRead = cachedReadsByData.get(data)
      if (cachedRead) {
        const cacheHitState = cacheHitByData.get(data)
        if (cacheHitState) cacheHitState.value = true
        return options.codec.decode(cachedRead.payload, cachedRead.context)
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
      let locallyCreatedPayload: Uint8Array | undefined
      const displayName = displayNamesByData.get(data)
      const request = {
        context,
        ...(displayName ? { displayName } : {}),
        ...(options.applicationVersion
          ? { applicationVersion: options.applicationVersion }
          : {}),
        source: data.slice(0),
        create: async () => {
          localParseResult = await super.parse(data, timeout)
          locallyCreatedPayload = await options.codec.encode(
            localParseResult,
            context
          )
          return locallyCreatedPayload
        }
      }

      let payload: Uint8Array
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

      const cacheHitState = cacheHitByData.get(data)
      if (cacheHitState) cacheHitState.value = true

      try {
        return await options.codec.decode(payload, context)
      } catch (error) {
        if (!(error instanceof AcApParsedModelCacheFormatError)) throw error
        if (cacheHitState) cacheHitState.value = false
        reportCacheError(error)
        if (options.provider.delete) {
          let refreshedPayload: Uint8Array | undefined
          try {
            await options.provider.delete(context.key)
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
          if (refreshedPayload) {
            try {
              return await options.codec.decode(refreshedPayload, context)
            } catch (refreshError) {
              if (!(refreshError instanceof AcApParsedModelCacheFormatError)) {
                throw refreshError
              }
              if (cacheHitState) cacheHitState.value = false
              reportCacheError(refreshError)
            }
          }
        }
        return localParseResult ?? super.parse(data, timeout)
      }
    }
  }
}

function acapResolveCacheDisplayName(drawingName: string): string | undefined {
  const basename = drawingName.trim().split(/[?#]/, 1)[0].split(/[\\/]/).pop()
  if (!basename || /^Drawing\d+\.dwg$/i.test(basename)) return undefined
  return basename
}

function acapWithCacheHitMarker(data: unknown): Record<string, unknown> {
  return {
    ...(typeof data === 'object' && data !== null && !Array.isArray(data)
      ? data
      : data === undefined
        ? {}
        : { parserData: data }),
    cacheHit: true
  }
}

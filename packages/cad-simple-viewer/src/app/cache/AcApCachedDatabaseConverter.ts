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
  type AcApParsedModelCacheEntry,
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
  /** Retrieves a cache payload for explicit use in document-open options. */
  prepareCachedReadEntry(
    entry: AcApParsedModelCacheEntry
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
    'prepareCachedReadEntry' in value &&
    typeof value.prepareCachedReadEntry === 'function'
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
  /** Host application version to attach to newly created cache metadata. */
  applicationVersion?: string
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

  const displayNamesByData = new WeakMap<ArrayBuffer, string | undefined>()
  const cacheHitByData = new WeakMap<ArrayBuffer, { value: boolean }>()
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
    async prepareCachedReadEntry(
      entry: AcApParsedModelCacheEntry
    ): Promise<AcApParsedModelCacheRead> {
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
      if (payload === undefined) {
        throw new AcApParsedModelCacheProviderError(
          'The cached parser payload is no longer available.'
        )
      }
      return { payload, context: entry.context }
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
      const cachedRead = acapTakeParsedModelCacheRead(database)
      const cacheHitState = { value: cachedRead != null }
      if (cachedRead) cachedReadsByData.set(source, cachedRead)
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
      const displayName = displayNamesByData.get(data)
      const request = {
        context,
        sourceBytes: data.byteLength,
        ...(displayName ? { displayName } : {}),
        ...(options.applicationVersion
          ? { applicationVersion: options.applicationVersion }
          : {}),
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

      const cacheHitState = cacheHitByData.get(data)
      if (cacheHitState) cacheHitState.value = true

      try {
        return await options.codec.decode(payload, context)
      } catch (error) {
        if (!(error instanceof AcApParsedModelCacheFormatError)) throw error
        if (cacheHitState) cacheHitState.value = false
        reportCacheError(error)
        if (options.provider.delete) {
          let refreshedPayload: unknown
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
          if (refreshedPayload !== undefined) {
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

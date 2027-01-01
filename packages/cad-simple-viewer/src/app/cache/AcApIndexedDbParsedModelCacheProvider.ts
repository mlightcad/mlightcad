import {
  acapEstimateParsedModelCachePayloadBytes,
  type AcApParsedModelCacheContext,
  type AcApParsedModelCacheEntry,
  type AcApParsedModelCacheIdentity,
  type AcApParsedModelCacheProvider,
  AcApParsedModelCacheProviderError,
  type AcApParsedModelCacheRequest
} from './AcApParsedModelCache.js'

const DEFAULT_DATABASE_NAME = 'mlightcad-parsed-model-cache-v1'
const STORE_NAME = 'entries'
const PAYLOAD_STORE_NAME = 'payloads'
const DATABASE_VERSION = 2
const DEFAULT_MAX_ENTRIES = 100
const DEFAULT_MAX_BYTES = 512 * 1024 * 1024

interface AcApStoredParsedModelMetadata {
  key: string
  context: AcApParsedModelCacheContext
  displayName?: string
  applicationVersion?: string
  sourceBytes?: number
  createdAt: number
  lastAccessedAt: number
  payloadBytes: number
}

interface AcApStoredParsedModelPayload {
  key: string
  payload: unknown
}

interface AcApPendingParsedModelPayload {
  context: AcApParsedModelCacheContext
  payload: unknown
}

/** Options for {@link AcApIndexedDbParsedModelCacheProvider}. */
export interface AcApIndexedDbParsedModelCacheProviderOptions {
  databaseName?: string
  maxEntries?: number
  maxBytes?: number
  /** Parser configuration whose incompatible entries should be purged. */
  currentContext?: AcApParsedModelCacheIdentity
  /** Called when a valid parse result cannot be persisted. */
  onStorageError?: (error: unknown) => void
}

/**
 * Browser-local parsed-model cache backed by IndexedDB.
 *
 * Payloads are stored as opaque bytes. The parser codec owns serialization;
 * host backends can use the same provider contract without IndexedDB.
 */
export class AcApIndexedDbParsedModelCacheProvider implements AcApParsedModelCacheProvider {
  private readonly _databaseName: string
  private readonly _maxEntries: number
  private readonly _maxBytes: number
  private readonly _currentContext?: AcApParsedModelCacheIdentity
  private readonly _onStorageError: (error: unknown) => void
  private _databasePromise?: Promise<IDBDatabase>
  private _staleCleanup?: Promise<void>
  private readonly _inFlight = new Map<string, Promise<unknown>>()
  private readonly _pendingPayloads = new Map<
    string,
    AcApPendingParsedModelPayload
  >()
  private readonly _pendingWrites = new Map<string, Promise<void>>()
  private readonly _pendingTouches = new Map<string, Promise<void>>()

  constructor(options: AcApIndexedDbParsedModelCacheProviderOptions = {}) {
    this._databaseName = options.databaseName ?? DEFAULT_DATABASE_NAME
    this._maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
    this._maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
    this._currentContext = options.currentContext
    this._onStorageError =
      options.onStorageError ??
      ((error: unknown) => {
        console.warn(
          '[cad-simple-viewer] Could not persist parsed-model cache entry.',
          error
        )
      })

    if (!Number.isInteger(this._maxEntries) || this._maxEntries < 1) {
      throw new RangeError('maxEntries must be a positive integer.')
    }
    if (!Number.isFinite(this._maxBytes) || this._maxBytes < 1) {
      throw new RangeError('maxBytes must be a positive number.')
    }
  }

  async resolve(request: AcApParsedModelCacheRequest): Promise<unknown> {
    const pending = this._inFlight.get(request.context.key)
    if (pending) return pending

    const resolution = this.resolveOnce(request)
    this._inFlight.set(request.context.key, resolution)
    try {
      return await resolution
    } finally {
      this._inFlight.delete(request.context.key)
    }
  }

  async listEntries(): Promise<AcApParsedModelCacheEntry[]> {
    await this.waitForPendingWrites()
    await this.waitForPendingTouches()
    if (this._currentContext) await this.purgeStaleEntries()
    const database = await this.openDatabase()
    const transaction = database.transaction(STORE_NAME, 'readonly')
    try {
      const records: unknown[] = await requestResult(
        transaction.objectStore(STORE_NAME).getAll()
      )
      return records
        .filter(isStoredParsedModelMetadata)
        .map(
          ({
            context,
            displayName,
            applicationVersion,
            sourceBytes,
            createdAt,
            lastAccessedAt,
            payloadBytes
          }) => ({
            context,
            ...(displayName ? { displayName } : {}),
            ...(applicationVersion ? { applicationVersion } : {}),
            ...(sourceBytes != null ? { sourceBytes } : {}),
            createdAt,
            lastAccessedAt,
            payloadBytes
          })
        )
        .sort((left, right) => right.lastAccessedAt - left.lastAccessedAt)
    } catch (error) {
      throw new AcApParsedModelCacheProviderError(
        'Could not list IndexedDB parsed-model cache entries.',
        error
      )
    }
  }

  async get(
    context: AcApParsedModelCacheContext,
    displayName?: string
  ): Promise<unknown | undefined> {
    await this.ensureCurrentEntriesPurged()
    const pendingPayload = this._pendingPayloads.get(context.key)
    if (pendingPayload && sameContext(pendingPayload.context, context)) {
      return pendingPayload.payload
    }
    const database = await this.openDatabase()
    const transaction = database.transaction(
      [STORE_NAME, PAYLOAD_STORE_NAME],
      'readonly'
    )
    let storedMetadata: unknown
    let storedPayload: unknown
    try {
      ;[storedMetadata, storedPayload] = await Promise.all([
        requestResult(transaction.objectStore(STORE_NAME).get(context.key)),
        requestResult(
          transaction.objectStore(PAYLOAD_STORE_NAME).get(context.key)
        )
      ])
    } catch (error) {
      throw new AcApParsedModelCacheProviderError(
        'Could not read the IndexedDB parsed-model cache entry.',
        error
      )
    }

    if (
      isStoredParsedModelMetadata(storedMetadata) &&
      isStoredParsedModelPayload(storedPayload) &&
      sameContext(storedMetadata.context, context)
    ) {
      this.touchEntry(storedMetadata, displayName)
      return storedPayload.payload
    }
    if (storedMetadata || storedPayload) await this.delete(context.key)
    return undefined
  }

  async delete(key: string): Promise<void> {
    await Promise.all(
      [this._pendingWrites.get(key), this._pendingTouches.get(key)].filter(
        (pending): pending is Promise<void> => pending != null
      )
    )
    const database = await this.openDatabase()
    const transaction = database.transaction(
      [STORE_NAME, PAYLOAD_STORE_NAME],
      'readwrite'
    )
    try {
      transaction.objectStore(STORE_NAME).delete(key)
      transaction.objectStore(PAYLOAD_STORE_NAME).delete(key)
      await transactionComplete(transaction)
    } catch (error) {
      throw new AcApParsedModelCacheProviderError(
        'Could not delete the IndexedDB parsed-model cache entry.',
        error
      )
    }
  }

  async clear(): Promise<void> {
    await this.waitForPendingWrites()
    await this.waitForPendingTouches()
    const database = await this.openDatabase()
    const transaction = database.transaction(
      [STORE_NAME, PAYLOAD_STORE_NAME],
      'readwrite'
    )
    try {
      transaction.objectStore(STORE_NAME).clear()
      transaction.objectStore(PAYLOAD_STORE_NAME).clear()
      await transactionComplete(transaction)
    } catch (error) {
      throw new AcApParsedModelCacheProviderError(
        'Could not clear the IndexedDB parsed-model cache.',
        error
      )
    }
  }

  private async resolveOnce(
    request: AcApParsedModelCacheRequest
  ): Promise<unknown> {
    await this.ensureCurrentEntriesPurged()
    const pendingPayload = this._pendingPayloads.get(request.context.key)
    if (
      pendingPayload &&
      sameContext(pendingPayload.context, request.context)
    ) {
      return pendingPayload.payload
    }

    const cachedPayload = await this.get(request.context, request.displayName)
    if (cachedPayload !== undefined) {
      return cachedPayload
    }

    const payload = await request.create()
    if (request.shouldStore && !request.shouldStore()) return payload

    this._pendingPayloads.set(request.context.key, {
      context: request.context,
      payload
    })
    const write = this.scheduleStore(
      request.context,
      payload,
      request.displayName,
      request.applicationVersion,
      request.sourceBytes
    ).catch(error => {
      this._onStorageError(error)
    })
    this._pendingWrites.set(request.context.key, write)
    const cleanup = () => {
      if (this._pendingPayloads.get(request.context.key)?.payload === payload) {
        this._pendingPayloads.delete(request.context.key)
      }
      if (this._pendingWrites.get(request.context.key) === write) {
        this._pendingWrites.delete(request.context.key)
      }
    }
    void write.then(cleanup, cleanup)
    return payload
  }

  private scheduleStore(
    context: AcApParsedModelCacheContext,
    payload: unknown,
    displayName?: string,
    applicationVersion?: string,
    sourceBytes?: number
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const start = () => {
        void this.store(
          context,
          payload,
          displayName,
          applicationVersion,
          sourceBytes
        ).then(resolve, reject)
      }
      const requestIdleCallback = (
        globalThis as typeof globalThis & {
          requestIdleCallback?: (
            callback: () => void,
            options?: { timeout: number }
          ) => number
        }
      ).requestIdleCallback
      if (requestIdleCallback) {
        requestIdleCallback(start, { timeout: 1500 })
      } else {
        setTimeout(start, 0)
      }
    })
  }

  private async waitForPendingWrites(): Promise<void> {
    await Promise.all([...this._pendingWrites.values()])
  }

  private async waitForPendingTouches(): Promise<void> {
    await Promise.all([...this._pendingTouches.values()])
  }

  private async store(
    context: AcApParsedModelCacheContext,
    payload: unknown,
    displayName?: string,
    applicationVersion?: string,
    sourceBytes?: number
  ): Promise<void> {
    const payloadBytes = await acapEstimateParsedModelCachePayloadBytes(payload)
    if (payloadBytes > this._maxBytes) {
      this._onStorageError(
        new Error(
          'Parsed-model cache payload exceeds the configured size limit.'
        )
      )
      return
    }

    await this.waitForPendingTouches()
    const database = await this.openDatabase()
    const transaction = database.transaction(
      [STORE_NAME, PAYLOAD_STORE_NAME],
      'readwrite'
    )
    const metadataStore = transaction.objectStore(STORE_NAME)
    const payloadStore = transaction.objectStore(PAYLOAD_STORE_NAME)
    const request = metadataStore.getAll()
    request.onsuccess = () => {
      const previousRecords: unknown[] = request.result
      const previous = previousRecords.filter(isStoredParsedModelMetadata)
      const retained = previous.filter(item => item.key !== context.key)
      const now = Date.now()
      const newRecord: AcApStoredParsedModelMetadata = {
        key: context.key,
        context,
        ...(displayName ? { displayName } : {}),
        ...(applicationVersion ? { applicationVersion } : {}),
        ...(sourceBytes != null &&
        Number.isSafeInteger(sourceBytes) &&
        sourceBytes >= 0
          ? { sourceBytes }
          : {}),
        createdAt: now,
        lastAccessedAt: now,
        payloadBytes
      }
      retained.push(newRecord)
      retained.sort((left, right) => left.lastAccessedAt - right.lastAccessedAt)

      let totalBytes = retained.reduce(
        (total, item) => total + item.payloadBytes,
        0
      )
      while (
        retained.length > this._maxEntries ||
        totalBytes > this._maxBytes
      ) {
        const oldest = retained.shift()
        if (!oldest) break
        totalBytes -= oldest.payloadBytes
        metadataStore.delete(oldest.key)
        payloadStore.delete(oldest.key)
      }
      metadataStore.put(newRecord)
      payloadStore.put({
        key: context.key,
        payload
      } satisfies AcApStoredParsedModelPayload)
    }
    await transactionComplete(transaction)
  }

  private touchEntry(
    metadata: AcApStoredParsedModelMetadata,
    displayName?: string
  ) {
    const touchPromise = this.writeTouchedMetadata(metadata, displayName).catch(
      error => {
        this._onStorageError(error)
      }
    )
    this._pendingTouches.set(metadata.key, touchPromise)
    void touchPromise.then(() => {
      if (this._pendingTouches.get(metadata.key) === touchPromise) {
        this._pendingTouches.delete(metadata.key)
      }
    })
  }

  private async writeTouchedMetadata(
    metadata: AcApStoredParsedModelMetadata,
    displayName?: string
  ): Promise<void> {
    const database = await this.openDatabase()
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(metadata.key)
    request.onsuccess = () => {
      const current = request.result
      if (
        !isStoredParsedModelMetadata(current) ||
        !sameContext(current.context, metadata.context)
      ) {
        return
      }
      store.put({
        ...current,
        ...(displayName ? { displayName } : {}),
        lastAccessedAt: Date.now()
      } satisfies AcApStoredParsedModelMetadata)
    }
    await transactionComplete(transaction)
  }

  private ensureCurrentEntriesPurged(): Promise<void> {
    if (!this._currentContext) return Promise.resolve()
    if (!this._staleCleanup) {
      const cleanup = this.purgeStaleEntries()
      this._staleCleanup = cleanup
      void cleanup.catch(() => {
        if (this._staleCleanup === cleanup) this._staleCleanup = undefined
      })
    }
    return this._staleCleanup
  }

  private async purgeStaleEntries(): Promise<void> {
    const database = await this.openDatabase()
    const transaction = database.transaction(
      [STORE_NAME, PAYLOAD_STORE_NAME],
      'readwrite'
    )
    const metadataStore = transaction.objectStore(STORE_NAME)
    const payloadStore = transaction.objectStore(PAYLOAD_STORE_NAME)
    const request = metadataStore.getAll()
    request.onsuccess = () => {
      for (const value of request.result as unknown[]) {
        if (
          !isStoredParsedModelMetadata(value) ||
          !sameCacheIdentity(value.context, this._currentContext!)
        ) {
          const key =
            typeof value === 'object' && value !== null
              ? (value as Record<string, unknown>)['key']
              : undefined
          if (typeof key === 'string') {
            metadataStore.delete(key)
            payloadStore.delete(key)
          }
        }
      }
    }
    try {
      await transactionComplete(transaction)
    } catch (error) {
      throw new AcApParsedModelCacheProviderError(
        'Could not purge stale IndexedDB parsed-model cache entries.',
        error
      )
    }
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this._databasePromise) return this._databasePromise
    if (typeof globalThis.indexedDB === 'undefined') {
      return Promise.reject(
        new AcApParsedModelCacheProviderError(
          'IndexedDB is unavailable in this environment.'
        )
      )
    }

    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest
      try {
        request = globalThis.indexedDB.open(
          this._databaseName,
          DATABASE_VERSION
        )
      } catch (error) {
        reject(
          new AcApParsedModelCacheProviderError(
            'Could not open the IndexedDB parsed-model cache.',
            error
          )
        )
        return
      }

      let upgradeWasBlocked = false
      request.onupgradeneeded = event => {
        const database = request.result
        const transaction = request.transaction
        if (!transaction) {
          reject(
            new AcApParsedModelCacheProviderError(
              'Could not access the IndexedDB schema upgrade transaction.'
            )
          )
          return
        }
        const metadataStore = database.objectStoreNames.contains(STORE_NAME)
          ? transaction.objectStore(STORE_NAME)
          : database.createObjectStore(STORE_NAME, { keyPath: 'key' })
        const payloadStore = database.objectStoreNames.contains(
          PAYLOAD_STORE_NAME
        )
          ? transaction.objectStore(PAYLOAD_STORE_NAME)
          : database.createObjectStore(PAYLOAD_STORE_NAME, { keyPath: 'key' })

        if (event.oldVersion > 0) {
          // Cache entries are disposable; don't carry records across schemas.
          metadataStore.clear()
          payloadStore.clear()
        }
      }
      request.onsuccess = () => {
        const database = request.result
        if (upgradeWasBlocked) {
          database.close()
          return
        }
        database.onversionchange = () => {
          database.close()
          this._databasePromise = undefined
        }
        resolve(database)
      }
      request.onerror = () => {
        reject(
          new AcApParsedModelCacheProviderError(
            'Could not open the IndexedDB parsed-model cache.',
            request.error
          )
        )
      }
      request.onblocked = () => {
        upgradeWasBlocked = true
        reject(
          new AcApParsedModelCacheProviderError(
            'Opening the IndexedDB parsed-model cache was blocked.'
          )
        )
      }
    })

    this._databasePromise = promise
    void promise.catch(() => {
      if (this._databasePromise === promise) {
        this._databasePromise = undefined
      }
    })
    return promise
  }
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

function isStoredParsedModelMetadata(
  value: unknown
): value is AcApStoredParsedModelMetadata {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record['key'] === 'string' &&
    isCacheContext(record['context']) &&
    (record['displayName'] == null ||
      typeof record['displayName'] === 'string') &&
    (record['applicationVersion'] == null ||
      typeof record['applicationVersion'] === 'string') &&
    (record['sourceBytes'] == null ||
      (typeof record['sourceBytes'] === 'number' &&
        Number.isSafeInteger(record['sourceBytes']) &&
        record['sourceBytes'] >= 0)) &&
    typeof record['createdAt'] === 'number' &&
    Number.isFinite(record['createdAt']) &&
    typeof record['lastAccessedAt'] === 'number' &&
    Number.isFinite(record['lastAccessedAt']) &&
    typeof record['payloadBytes'] === 'number' &&
    Number.isSafeInteger(record['payloadBytes']) &&
    record['payloadBytes'] >= 0
  )
}

function isStoredParsedModelPayload(
  value: unknown
): value is AcApStoredParsedModelPayload {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record['key'] === 'string' && 'payload' in record
}

function isCacheContext(value: unknown): value is AcApParsedModelCacheContext {
  if (typeof value !== 'object' || value === null) return false
  const context = value as Record<string, unknown>
  return (
    typeof context['key'] === 'string' &&
    typeof context['sourceSha256'] === 'string' &&
    typeof context['parserId'] === 'string' &&
    typeof context['parserVersion'] === 'string' &&
    typeof context['namespaceKey'] === 'string' &&
    typeof context['formatVersion'] === 'number' &&
    typeof context['optionsKey'] === 'string'
  )
}

function sameContext(
  left: AcApParsedModelCacheContext,
  right: AcApParsedModelCacheContext
): boolean {
  return (
    left.key === right.key &&
    left.sourceSha256 === right.sourceSha256 &&
    left.parserId === right.parserId &&
    left.parserVersion === right.parserVersion &&
    left.namespaceKey === right.namespaceKey &&
    left.formatVersion === right.formatVersion &&
    left.optionsKey === right.optionsKey
  )
}

function sameCacheIdentity(
  context: AcApParsedModelCacheContext,
  identity: AcApParsedModelCacheIdentity
): boolean {
  return (
    context.parserId === identity.parserId &&
    context.parserVersion === identity.parserVersion &&
    context.namespaceKey === identity.namespaceKey &&
    context.formatVersion === identity.formatVersion &&
    context.optionsKey === identity.optionsKey
  )
}

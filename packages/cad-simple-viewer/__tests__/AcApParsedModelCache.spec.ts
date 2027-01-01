import {
  AcDbDatabase,
  AcDbDatabaseConverter,
  type AcDbDatabaseConverterReadOptions,
  type AcDbParsingTaskResult
} from '@mlightcad/data-model'

import {
  acapWithParsedModelCache,
  acapWithParsedModelCacheRead
} from '../src/app/cache/AcApCachedDatabaseConverter.js'
import {
  acapCreateParsedModelCacheContext,
  acapEstimateParsedModelCachePayloadBytes,
  AcApJsonParsedModelCacheCodec,
  type AcApParsedModelCacheContext,
  type AcApParsedModelCacheEntry,
  AcApParsedModelCacheFormatError,
  type AcApParsedModelCacheProvider,
  AcApParsedModelCacheProviderError,
  type AcApParsedModelCacheRequest,
  AcApStructuredCloneParsedModelCacheCodec
} from '../src/app/cache/AcApParsedModelCache.js'

interface TestModel {
  id: bigint
  bytes: Uint8Array
  meshVertices: Float64Array
  meshFaces: Uint32Array
  pointCloudFaces: Int32Array
}

const isTestModel = (value: unknown): value is TestModel => {
  if (typeof value !== 'object' || value === null) return false
  const model = value as Record<string, unknown>
  return (
    typeof model['id'] === 'bigint' &&
    model['bytes'] instanceof Uint8Array &&
    model['meshVertices'] instanceof Float64Array &&
    model['meshFaces'] instanceof Uint32Array &&
    model['pointCloudFaces'] instanceof Int32Array
  )
}

const context: AcApParsedModelCacheContext = {
  key: 'test-cache-key',
  sourceSha256: 'a'.repeat(64),
  parserId: 'test-parser',
  parserVersion: '1.0',
  namespaceKey: '',
  formatVersion: 1,
  optionsKey: ''
}

class MemoryCacheProvider implements AcApParsedModelCacheProvider {
  private readonly _payloads = new Map<string, unknown>()
  lastDisplayName?: string
  lastSourceBytes?: number

  async resolve(request: AcApParsedModelCacheRequest) {
    this.lastDisplayName = request.displayName
    this.lastSourceBytes = request.sourceBytes
    const stored = this._payloads.get(request.context.key)
    if (stored !== undefined) return stored
    const payload = await request.create()
    if (request.shouldStore?.() ?? true) {
      this._payloads.set(request.context.key, payload)
    }
    return payload
  }

  async get(context: AcApParsedModelCacheContext) {
    return this._payloads.get(context.key)
  }

  async delete(key: string) {
    this._payloads.delete(key)
  }
}

class TestConverter extends AcDbDatabaseConverter<TestModel> {
  static latest?: TestConverter

  parseCount = 0
  parseDelayMs = 0

  constructor() {
    super()
    TestConverter.latest = this
  }

  async parseForTest(data: ArrayBuffer) {
    return this.parse(data)
  }

  override async read(
    data: ArrayBuffer,
    _database: AcDbDatabase,
    options: AcDbDatabaseConverterReadOptions = {}
  ): Promise<void> {
    await options.progress?.(0, 'PARSE', 'START')
    const result = await this.parseForTest(data)
    await options.progress?.(100, 'PARSE', 'END', result.data)
  }

  protected override async parse(
    data: ArrayBuffer
  ): Promise<AcDbParsingTaskResult<TestModel>> {
    this.parseCount++
    if (this.parseDelayMs > 0) {
      await new Promise<void>(resolve => setTimeout(resolve, this.parseDelayMs))
    }
    return {
      model: {
        id: BigInt(data.byteLength),
        bytes: new Uint8Array(data),
        meshVertices: new Float64Array([1.25, Number.NaN, Infinity, -0]),
        meshFaces: new Uint32Array([0, 4294967295]),
        pointCloudFaces: new Int32Array([-1, 2147483647])
      },
      data: { unknownEntityCount: 0 }
    }
  }
}

describe('parsed-model cache', () => {
  it('round-trips BigInt and parser typed-array values', async () => {
    const codec = new AcApJsonParsedModelCacheCodec({
      isModel: isTestModel
    })
    expect(codec.formatVersion).toBe(1)
    const encoded = await codec.encode(
      {
        model: {
          id: 987654321012345678n,
          bytes: new Uint8Array([0, 5, 255]),
          meshVertices: new Float64Array([
            1.25,
            Number.NaN,
            Infinity,
            -Infinity,
            -0
          ]),
          meshFaces: new Uint32Array([0, 4294967295]),
          pointCloudFaces: new Int32Array([-1, 2147483647])
        },
        data: { unknownEntityCount: 2 }
      },
      context
    )

    const decoded = await codec.decode(encoded, context)
    expect(decoded).toEqual({
      model: {
        id: 987654321012345678n,
        bytes: new Uint8Array([0, 5, 255]),
        meshVertices: new Float64Array([
          1.25,
          Number.NaN,
          Infinity,
          -Infinity,
          -0
        ]),
        meshFaces: new Uint32Array([0, 4294967295]),
        pointCloudFaces: new Int32Array([-1, 2147483647])
      },
      data: { unknownEntityCount: 2 }
    })
    expect(Object.is(decoded.model?.meshVertices[4], -0)).toBe(true)
  })

  it('uses native structured-clone values for local cache payloads', async () => {
    const codec = new AcApStructuredCloneParsedModelCacheCodec({
      isModel: isTestModel
    })
    const localContext = {
      ...context,
      formatVersion: codec.formatVersion
    }
    const result: AcDbParsingTaskResult<TestModel> = {
      model: {
        id: 987654321012345678n,
        bytes: new Uint8Array([0, 5, 255]),
        meshVertices: new Float64Array([
          1.25,
          Number.NaN,
          Infinity,
          -Infinity,
          -0
        ]),
        meshFaces: new Uint32Array([0, 4294967295]),
        pointCloudFaces: new Int32Array([-1, 2147483647])
      },
      data: { unknownEntityCount: 2 }
    }

    const payload = await codec.encode(result, localContext)
    const decoded = await codec.decode(payload, localContext)

    expect(payload).not.toBeInstanceOf(Uint8Array)
    expect(decoded).toEqual(result)
    expect(Object.is(decoded.model?.meshVertices[4], -0)).toBe(true)
    await expect(
      acapEstimateParsedModelCachePayloadBytes(payload)
    ).resolves.toBeGreaterThan(result.model?.bytes.byteLength ?? 0)
  })

  it('rejects payloads created for a different source or parser version', async () => {
    const codec = new AcApJsonParsedModelCacheCodec({
      isModel: isTestModel
    })
    const payload = await codec.encode(
      {
        model: {
          id: 1n,
          bytes: new Uint8Array(),
          meshVertices: new Float64Array(),
          meshFaces: new Uint32Array(),
          pointCloudFaces: new Int32Array()
        },
        data: { unknownEntityCount: 0 }
      },
      context
    )

    await expect(
      codec.decode(payload, { ...context, parserVersion: '2.0' })
    ).rejects.toBeInstanceOf(AcApParsedModelCacheFormatError)
  })

  it('rejects malformed integer typed arrays instead of silently coercing them', async () => {
    const codec = new AcApJsonParsedModelCacheCodec({
      isModel: isTestModel
    })
    const payload = await codec.encode(
      {
        model: {
          id: 1n,
          bytes: new Uint8Array(),
          meshVertices: new Float64Array(),
          meshFaces: new Uint32Array([1]),
          pointCloudFaces: new Int32Array()
        },
        data: { unknownEntityCount: 0 }
      },
      context
    )
    const envelope = JSON.parse(new TextDecoder().decode(payload)) as Record<
      string,
      unknown
    >
    const result = envelope['result'] as Record<string, unknown>
    const model = result['model'] as Record<string, unknown>
    const faces = model['meshFaces'] as Record<string, unknown>
    faces['values'] = [4294967296]

    await expect(
      codec.decode(new TextEncoder().encode(JSON.stringify(envelope)), context)
    ).rejects.toBeInstanceOf(AcApParsedModelCacheFormatError)
  })

  it('does not accept entries from the initial development cache format', async () => {
    const codec = new AcApJsonParsedModelCacheCodec({
      isModel: isTestModel
    })
    const payload = await codec.encode(
      {
        model: {
          id: 1n,
          bytes: new Uint8Array([2]),
          meshVertices: new Float64Array(),
          meshFaces: new Uint32Array(),
          pointCloudFaces: new Int32Array()
        },
        data: { unknownEntityCount: 0 }
      },
      context
    )
    const envelope = JSON.parse(new TextDecoder().decode(payload)) as Record<
      string,
      unknown
    >
    const result = envelope['result'] as Record<string, unknown>
    const model = result['model'] as Record<string, unknown>
    model['bytes'] = {
      __mlightcadParsedModelCacheValue: 'uint8array',
      value: [2]
    }

    await expect(
      codec.decode(new TextEncoder().encode(JSON.stringify(envelope)), context)
    ).rejects.toBeInstanceOf(AcApParsedModelCacheFormatError)
  })

  it('parses once on a miss and reuses the cached parse result', async () => {
    const provider = new MemoryCacheProvider()
    const codec = new AcApStructuredCloneParsedModelCacheCodec({
      isModel: isTestModel
    })
    const decode = jest.spyOn(codec, 'decode')
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec,
      parserId: 'test-parser',
      parserVersion: '1.0'
    })
    new CachedConverter()
    const converter = TestConverter.latest!
    const drawing = new Uint8Array([1, 2, 3]).buffer

    const first = await converter.parseForTest(drawing)
    const second = await converter.parseForTest(drawing)

    expect(converter.parseCount).toBe(1)
    expect(decode).toHaveBeenCalledTimes(1)
    expect(second).toEqual(first)
  })

  it('skips cache lookup and encoding when caching is opted out', async () => {
    const provider = new MemoryCacheProvider()
    const codec = new AcApStructuredCloneParsedModelCacheCodec({
      isModel: isTestModel
    })
    const resolve = jest.spyOn(provider, 'resolve')
    const encode = jest.spyOn(codec, 'encode')
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec,
      parserId: 'test-parser',
      parserVersion: '1.0',
      isEnabled: () => false
    })
    new CachedConverter()
    const converter = TestConverter.latest!

    await expect(
      converter.parseForTest(new Uint8Array([6, 7]).buffer)
    ).resolves.toMatchObject({ model: { id: 2n } })

    expect(converter.parseCount).toBe(1)
    expect(resolve).not.toHaveBeenCalled()
    expect(encode).not.toHaveBeenCalled()
  })

  it('skips cache lookup for source files below the configured size threshold', async () => {
    const provider = new MemoryCacheProvider()
    const codec = new AcApStructuredCloneParsedModelCacheCodec({
      isModel: isTestModel
    })
    const resolve = jest.spyOn(provider, 'resolve')
    const encode = jest.spyOn(codec, 'encode')
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec,
      parserId: 'test-parser',
      parserVersion: '1.0',
      minimumSourceBytes: 3
    })
    new CachedConverter()
    const converter = TestConverter.latest!

    await expect(
      converter.parseForTest(new Uint8Array([1, 2]).buffer)
    ).resolves.toMatchObject({ model: { id: 2n } })

    expect(converter.parseCount).toBe(1)
    expect(resolve).not.toHaveBeenCalled()
    expect(encode).not.toHaveBeenCalled()
  })

  it('does not persist parse results below the duration admission threshold', async () => {
    const provider = new MemoryCacheProvider()
    const resolve = jest.spyOn(provider, 'resolve')
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new AcApStructuredCloneParsedModelCacheCodec({
        isModel: isTestModel
      }),
      parserId: 'test-parser',
      parserVersion: '1.0',
      minimumParseDurationMs: 1_000
    })
    new CachedConverter()
    const converter = TestConverter.latest!
    const drawing = new Uint8Array([1, 2, 3]).buffer

    await converter.parseForTest(drawing)
    await converter.parseForTest(drawing)

    expect(converter.parseCount).toBe(2)
    expect(resolve).toHaveBeenCalledTimes(2)
  })

  it('persists parse results that meet the duration admission threshold', async () => {
    const provider = new MemoryCacheProvider()
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new AcApStructuredCloneParsedModelCacheCodec({
        isModel: isTestModel
      }),
      parserId: 'test-parser',
      parserVersion: '1.0',
      minimumParseDurationMs: 1
    })
    new CachedConverter()
    const converter = TestConverter.latest!
    converter.parseDelayMs = 10
    const drawing = new Uint8Array([1, 2, 3]).buffer

    await converter.parseForTest(drawing)
    await converter.parseForTest(drawing)

    expect(converter.parseCount).toBe(1)
  })

  it('passes only the drawing basename to the cache provider', async () => {
    const provider = new MemoryCacheProvider()
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new AcApStructuredCloneParsedModelCacheCodec({
        isModel: isTestModel
      }),
      parserId: 'test-parser',
      parserVersion: '1.0'
    })
    const converter = new CachedConverter()
    const database = new AcDbDatabase()
    database.setDwgName('/private/customer/Plan-A.dwg')

    await converter.read(new Uint8Array([1]).buffer, database)

    expect(provider.lastDisplayName).toBe('Plan-A.dwg')
    expect(provider.lastSourceBytes).toBe(1)
  })

  it('opens a cached parser result without invoking the parser', async () => {
    const provider = new MemoryCacheProvider()
    const codec = new AcApStructuredCloneParsedModelCacheCodec({
      isModel: isTestModel
    })
    const cachedContext = { ...context, formatVersion: codec.formatVersion }
    const result: AcDbParsingTaskResult<TestModel> = {
      model: {
        id: 2n,
        bytes: new Uint8Array([2]),
        meshVertices: new Float64Array([1, 2, 3]),
        meshFaces: new Uint32Array([0, 0, 0]),
        pointCloudFaces: new Int32Array()
      },
      data: { unknownEntityCount: 0 }
    }
    const payload = await codec.encode(result, cachedContext)
    await provider.resolve({
      context: cachedContext,
      getSource: () => new Uint8Array([2]).buffer,
      create: async () => payload
    })
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec,
      parserId: cachedContext.parserId,
      parserVersion: cachedContext.parserVersion
    })
    const converter = new CachedConverter()
    const entry: AcApParsedModelCacheEntry = {
      context: cachedContext,
      displayName: 'Plan-A.dwg',
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
      payloadBytes: await acapEstimateParsedModelCachePayloadBytes(payload)
    }
    const cachedRead = await converter.prepareCachedReadEntry(entry)
    const database = new AcDbDatabase()
    database.setDwgName('Plan-A.dwg')
    const parseProgressData: unknown[] = []

    await acapWithParsedModelCacheRead(database, cachedRead, () =>
      converter.read(new ArrayBuffer(0).slice(0), database, {
        progress: async (_percentage, stage, _status, data) => {
          if (stage === 'PARSE') parseProgressData.push(data)
        }
      })
    )

    expect(TestConverter.latest?.parseCount).toBe(0)
    expect(parseProgressData).toHaveLength(2)
    expect(
      parseProgressData.every(
        data =>
          typeof data === 'object' &&
          data !== null &&
          'cacheHit' in data &&
          data.cacheHit === true
      )
    ).toBe(true)
  })

  it('falls back to parsing when a provider reports a recoverable failure', async () => {
    class FailedProvider extends MemoryCacheProvider {
      override async resolve(): Promise<unknown> {
        throw new AcApParsedModelCacheProviderError('backend unavailable')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new FailedProvider(),
      codec: new AcApStructuredCloneParsedModelCacheCodec({
        isModel: isTestModel
      }),
      parserId: 'test-parser',
      parserVersion: '1.0',
      onCacheError: jest.fn()
    })
    new converterClass()
    const converter = TestConverter.latest!

    await expect(
      converter.parseForTest(new Uint8Array([4]).buffer)
    ).resolves.toMatchObject({
      model: { id: 1n },
      data: { unknownEntityCount: 0 }
    })
    expect(converter.parseCount).toBe(1)
  })

  it('does not fall back for fatal provider errors', async () => {
    class DeniedProvider extends MemoryCacheProvider {
      override async resolve(): Promise<unknown> {
        throw new Error('permission denied')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new DeniedProvider(),
      codec: new AcApStructuredCloneParsedModelCacheCodec({
        isModel: isTestModel
      }),
      parserId: 'test-parser',
      parserVersion: '1.0',
      onCacheError: jest.fn()
    })
    new converterClass()
    const converter = TestConverter.latest!

    await expect(
      converter.parseForTest(new Uint8Array([5]).buffer)
    ).rejects.toThrow('permission denied')
    expect(converter.parseCount).toBe(0)
  })

  it('keeps the successful parse result when serialization is unsupported', async () => {
    class UnsupportedCodec extends AcApStructuredCloneParsedModelCacheCodec<TestModel> {
      override async encode(): Promise<unknown> {
        throw new AcApParsedModelCacheFormatError('unsupported model')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new MemoryCacheProvider(),
      codec: new UnsupportedCodec({ isModel: isTestModel }),
      parserId: 'test-parser',
      parserVersion: '1.0',
      onCacheError: jest.fn()
    })
    new converterClass()
    const converter = TestConverter.latest!

    await expect(
      converter.parseForTest(new Uint8Array([9]).buffer)
    ).resolves.toMatchObject({
      model: { id: 1n },
      data: { unknownEntityCount: 0 }
    })
    expect(converter.parseCount).toBe(1)
  })

  it('rebuilds an invalid payload and replaces the cache entry', async () => {
    class CorruptOnceProvider extends MemoryCacheProvider {
      resolveCount = 0

      override async resolve(request: AcApParsedModelCacheRequest) {
        this.resolveCount++
        if (this.resolveCount === 1) return new Uint8Array([0])
        return super.resolve(request)
      }
    }

    const provider = new CorruptOnceProvider()
    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new AcApStructuredCloneParsedModelCacheCodec({
        isModel: isTestModel
      }),
      parserId: 'test-parser',
      parserVersion: '1.0',
      onCacheError: jest.fn()
    })
    new converterClass()
    const converter = TestConverter.latest!
    const drawing = new Uint8Array([7, 8]).buffer

    await expect(converter.parseForTest(drawing)).resolves.toMatchObject({
      model: { id: 2n }
    })
    await converter.parseForTest(drawing)

    expect(provider.resolveCount).toBe(3)
    expect(converter.parseCount).toBe(1)
  })

  it('uses the local parse result when a provider corrupts its created payload', async () => {
    class CorruptCreatedPayloadProvider extends MemoryCacheProvider {
      override async resolve(request: AcApParsedModelCacheRequest) {
        await request.create()
        return new Uint8Array([0])
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new CorruptCreatedPayloadProvider(),
      codec: new AcApStructuredCloneParsedModelCacheCodec({
        isModel: isTestModel
      }),
      parserId: 'test-parser',
      parserVersion: '1.0',
      onCacheError: jest.fn()
    })
    new converterClass()
    const converter = TestConverter.latest!

    await expect(
      converter.parseForTest(new Uint8Array([3]).buffer)
    ).resolves.toMatchObject({
      model: { id: 1n },
      data: { unknownEntityCount: 0 }
    })
    expect(converter.parseCount).toBe(1)
  })

  it('creates stable keys from source bytes and parser identity', async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer
    const first = await acapCreateParsedModelCacheContext(bytes, {
      parserId: 'test-parser',
      parserVersion: '1.0',
      formatVersion: 1
    })
    const same = await acapCreateParsedModelCacheContext(bytes, {
      parserId: 'test-parser',
      parserVersion: '1.0',
      formatVersion: 1
    })
    const different = await acapCreateParsedModelCacheContext(bytes, {
      parserId: 'test-parser',
      parserVersion: '2.0',
      formatVersion: 1
    })
    const differentNamespace = await acapCreateParsedModelCacheContext(bytes, {
      parserId: 'test-parser',
      parserVersion: '1.0',
      namespaceKey: 'tenant-2',
      formatVersion: 1
    })

    expect(first.key).toBe(same.key)
    expect(first.key).not.toBe(different.key)
    expect(first.key).not.toBe(differentNamespace.key)
    expect(first.sourceSha256).toMatch(/^[a-f0-9]{64}$/)
  })
})

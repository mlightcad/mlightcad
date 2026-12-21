import {
  AcDbDatabase,
  AcDbDatabaseConverter,
  type AcDbDatabaseConverterReadOptions,
  type AcDbParsingTaskResult
} from '@mlightcad/data-model'

import { acapWithParsedModelCache } from '../src/app/cache/AcApCachedDatabaseConverter.js'
import {
  acapCreateParsedModelCacheContext,
  AcApJsonParsedModelCacheCodec,
  type AcApParsedModelCacheContext,
  type AcApParsedModelCacheEntry,
  AcApParsedModelCacheFormatError,
  type AcApParsedModelCacheProvider,
  AcApParsedModelCacheProviderError,
  type AcApParsedModelCacheRequest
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
  private readonly _payloads = new Map<string, Uint8Array>()
  lastDisplayName?: string

  async resolve(request: AcApParsedModelCacheRequest) {
    this.lastDisplayName = request.displayName
    const stored = this._payloads.get(request.context.key)
    if (stored) return stored.slice()
    const payload = await request.create()
    this._payloads.set(request.context.key, payload.slice())
    return payload
  }

  async get(context: AcApParsedModelCacheContext) {
    return this._payloads.get(context.key)?.slice()
  }

  async delete(key: string) {
    this._payloads.delete(key)
  }
}

class TestConverter extends AcDbDatabaseConverter<TestModel> {
  static latest?: TestConverter

  parseCount = 0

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
    const codec = new AcApJsonParsedModelCacheCodec({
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

  it('passes only the drawing basename to the cache provider', async () => {
    const provider = new MemoryCacheProvider()
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new AcApJsonParsedModelCacheCodec({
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
  })

  it('opens a cached parser result without invoking the parser', async () => {
    const provider = new MemoryCacheProvider()
    const codec = new AcApJsonParsedModelCacheCodec({
      isModel: isTestModel
    })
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
    const payload = await codec.encode(result, context)
    await provider.resolve({
      context,
      source: new Uint8Array([2]).buffer,
      create: async () => payload
    })
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec,
      parserId: context.parserId,
      parserVersion: context.parserVersion
    })
    const converter = new CachedConverter()
    const entry: AcApParsedModelCacheEntry = {
      context,
      displayName: 'Plan-A.dwg',
      createdAt: Date.now(),
      payloadBytes: payload.byteLength
    }
    const source = await converter.prepareCachedReadData(entry)
    const database = new AcDbDatabase()
    database.setDwgName('Plan-A.dwg')
    const parseProgressData: unknown[] = []

    await converter.read(source, database, {
      progress: async (_percentage, stage, _status, data) => {
        if (stage === 'PARSE') parseProgressData.push(data)
      }
    })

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
      override async resolve(): Promise<Uint8Array> {
        throw new AcApParsedModelCacheProviderError('backend unavailable')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new FailedProvider(),
      codec: new AcApJsonParsedModelCacheCodec({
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
      override async resolve(): Promise<Uint8Array> {
        throw new Error('permission denied')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new DeniedProvider(),
      codec: new AcApJsonParsedModelCacheCodec({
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
    class UnsupportedCodec extends AcApJsonParsedModelCacheCodec<TestModel> {
      override async encode(): Promise<Uint8Array> {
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
      codec: new AcApJsonParsedModelCacheCodec({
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
      codec: new AcApJsonParsedModelCacheCodec({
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

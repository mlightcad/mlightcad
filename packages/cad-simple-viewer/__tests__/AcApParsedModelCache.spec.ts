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
  type AcApParsedModelCacheCodec,
  type AcApParsedModelCacheContext,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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

class TestCodec implements AcApParsedModelCacheCodec<TestModel> {
  readonly formatVersion = 1

  async encode(
    result: AcDbParsingTaskResult<TestModel>,
    context: AcApParsedModelCacheContext
  ): Promise<unknown> {
    return {
      formatVersion: this.formatVersion,
      key: context.key,
      result
    }
  }

  async decode(
    payload: unknown,
    context: AcApParsedModelCacheContext
  ): Promise<AcDbParsingTaskResult<TestModel>> {
    if (
      !isRecord(payload) ||
      payload['formatVersion'] !== this.formatVersion ||
      payload['key'] !== context.key
    ) {
      throw new AcApParsedModelCacheFormatError(
        'The test payload does not match the requested cache context.'
      )
    }

    const result = payload['result']
    const resultData = isRecord(result) ? result['data'] : undefined
    const unknownEntityCount = isRecord(resultData)
      ? resultData['unknownEntityCount']
      : undefined
    if (
      !isRecord(result) ||
      !isTestModel(result['model']) ||
      typeof unknownEntityCount !== 'number' ||
      !Number.isSafeInteger(unknownEntityCount) ||
      unknownEntityCount < 0
    ) {
      throw new AcApParsedModelCacheFormatError(
        'The test payload does not contain a valid parser result.'
      )
    }

    return {
      model: result['model'],
      data: { unknownEntityCount }
    }
  }
}

class MemoryCacheProvider implements AcApParsedModelCacheProvider {
  private readonly _payloads = new Map<string, unknown>()
  lastSourceBytes?: number

  async resolve(request: AcApParsedModelCacheRequest) {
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

  async invalidate(context: AcApParsedModelCacheContext) {
    this._payloads.delete(context.key)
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

describe('host-owned parsed-model cache API', () => {
  it('parses once on a miss and reuses the provider payload', async () => {
    const provider = new MemoryCacheProvider()
    const codec = new TestCodec()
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
    expect(provider.lastSourceBytes).toBe(3)
  })

  it('does not access a provider when caching is opted out', async () => {
    const provider = new MemoryCacheProvider()
    const resolve = jest.spyOn(provider, 'resolve')
    const codec = new TestCodec()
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

  it('skips cache lookup below the configured source-size threshold', async () => {
    const provider = new MemoryCacheProvider()
    const resolve = jest.spyOn(provider, 'resolve')
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new TestCodec(),
      parserId: 'test-parser',
      parserVersion: '1.0',
      minimumSourceBytes: 3
    })
    new CachedConverter()
    const converter = TestConverter.latest!

    await converter.parseForTest(new Uint8Array([1, 2]).buffer)

    expect(converter.parseCount).toBe(1)
    expect(resolve).not.toHaveBeenCalled()
  })

  it('does not retain parse results below the admission threshold', async () => {
    const provider = new MemoryCacheProvider()
    const resolve = jest.spyOn(provider, 'resolve')
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new TestCodec(),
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

  it('retains parse results that meet the admission threshold', async () => {
    const provider = new MemoryCacheProvider()
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec: new TestCodec(),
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

  it('opens a host-provided cached payload without invoking the parser', async () => {
    const provider = new MemoryCacheProvider()
    const codec = new TestCodec()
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
    await provider.resolve({
      context: cachedContext,
      sourceBytes: 1,
      getSource: () => new Uint8Array([2]).buffer,
      create: () => codec.encode(result, cachedContext)
    })
    const CachedConverter = acapWithParsedModelCache(TestConverter, {
      provider,
      codec,
      parserId: cachedContext.parserId,
      parserVersion: cachedContext.parserVersion
    })
    const converter = new CachedConverter()
    const cachedRead = await converter.prepareCachedRead(cachedContext)
    const database = new AcDbDatabase()

    await acapWithParsedModelCacheRead(database, cachedRead, () =>
      converter.read(new ArrayBuffer(0), database)
    )

    expect(TestConverter.latest?.parseCount).toBe(0)
  })

  it('rejects direct reads from a different parser configuration', async () => {
    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new MemoryCacheProvider(),
      codec: new TestCodec(),
      parserId: 'test-parser',
      parserVersion: '1.0'
    })
    const converter = new converterClass()

    await expect(
      converter.prepareCachedRead({
        ...context,
        parserVersion: '2.0'
      })
    ).rejects.toBeInstanceOf(AcApParsedModelCacheFormatError)
  })

  it('falls back to local parsing after a recoverable provider failure', async () => {
    class FailedProvider extends MemoryCacheProvider {
      override async resolve(): Promise<unknown> {
        throw new AcApParsedModelCacheProviderError('backend unavailable')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new FailedProvider(),
      codec: new TestCodec(),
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

  it('propagates fatal provider errors without parsing locally', async () => {
    class DeniedProvider extends MemoryCacheProvider {
      override async resolve(): Promise<unknown> {
        throw new Error('permission denied')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new DeniedProvider(),
      codec: new TestCodec(),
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

  it('uses the successful local parse result when host encoding fails', async () => {
    class UnsupportedCodec extends TestCodec {
      override async encode(): Promise<unknown> {
        throw new AcApParsedModelCacheFormatError('unsupported model')
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new MemoryCacheProvider(),
      codec: new UnsupportedCodec(),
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

  it('replaces an invalid host payload with a newly parsed result', async () => {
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
      codec: new TestCodec(),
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

  it('keeps the successful local parse when a provider returns corrupt output', async () => {
    class CorruptCreatedPayloadProvider extends MemoryCacheProvider {
      override async resolve(request: AcApParsedModelCacheRequest) {
        await request.create()
        return new Uint8Array([0])
      }
    }

    const converterClass = acapWithParsedModelCache(TestConverter, {
      provider: new CorruptCreatedPayloadProvider(),
      codec: new TestCodec(),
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

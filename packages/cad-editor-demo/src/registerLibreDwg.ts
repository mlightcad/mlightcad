/**
 * Opt into GPL LibreDWG DWG parsing for this example app.
 * `@mlightcad/cad-simple-viewer` / `@mlightcad/cad-editor` do not register a
 * DWG converter by default.
 */
import {
  ACAP_STRUCTURED_CLONE_CACHE_FORMAT_VERSION,
  type AcApParsedModelCacheProvider,
  AcApStructuredCloneParsedModelCacheCodec,
  acapWithParsedModelCache
} from '@mlightcad/cad-simple-viewer'
import {
  type AcDbDatabaseConverter,
  AcDbDatabaseConverterManager,
  AcDbFileType
} from '@mlightcad/data-model'
import { AcDbLibreDwgConverter } from '@mlightcad/libredwg-converter'

import packageJson from '../package.json'

export const LIBREDWG_PARSER_ID = '@mlightcad/libredwg-converter'
export const LIBREDWG_PARSER_VERSION =
  `libredwg-converter@${__MLIGHTCAD_LIBREDWG_CONVERTER_VERSION__}` +
  `;libredwg-web@${__MLIGHTCAD_LIBREDWG_WEB_VERSION__}`
const CONVERT_BY_ENTITY_TYPE = false
const configuredMinimumParseDuration =
  import.meta.env.VITE_LIBREDWG_CACHE_MIN_PARSE_DURATION_MS?.trim()
if (configuredMinimumParseDuration === '') {
  throw new RangeError(
    'VITE_LIBREDWG_CACHE_MIN_PARSE_DURATION_MS must not be empty.'
  )
}
export const LIBREDWG_MINIMUM_CACHE_PARSE_DURATION_MS =
  configuredMinimumParseDuration == null
    ? 8_000
    : Number(configuredMinimumParseDuration)
if (
  !Number.isFinite(LIBREDWG_MINIMUM_CACHE_PARSE_DURATION_MS) ||
  LIBREDWG_MINIMUM_CACHE_PARSE_DURATION_MS < 0
) {
  throw new RangeError(
    'VITE_LIBREDWG_CACHE_MIN_PARSE_DURATION_MS must be a non-negative number.'
  )
}
export const LIBREDWG_OPTIONS_KEY = JSON.stringify({
  convertByEntityType: CONVERT_BY_ENTITY_TYPE
})
export const LIBREDWG_CACHE_IDENTITY = {
  parserId: LIBREDWG_PARSER_ID,
  parserVersion: LIBREDWG_PARSER_VERSION,
  namespaceKey: '',
  formatVersion: ACAP_STRUCTURED_CLONE_CACHE_FORMAT_VERSION,
  optionsKey: LIBREDWG_OPTIONS_KEY
} as const

type LibreDwgModel =
  InstanceType<typeof AcDbLibreDwgConverter> extends AcDbDatabaseConverter<
    infer TModel
  >
    ? TModel
    : never

export function registerLibreDwgConverter(
  parserWorkerUrl: string,
  parsedModelCacheProvider?: AcApParsedModelCacheProvider,
  isCacheEnabled?: () => boolean
): void {
  const converterConfig = {
    convertByEntityType: CONVERT_BY_ENTITY_TYPE,
    useWorker: true,
    parserWorkerUrl
  }
  const converter = parsedModelCacheProvider
    ? new (acapWithParsedModelCache(AcDbLibreDwgConverter, {
        provider: parsedModelCacheProvider,
        codec: new AcApStructuredCloneParsedModelCacheCodec<LibreDwgModel>({
          isModel: isDwgDatabase
        }),
        parserId: LIBREDWG_PARSER_ID,
        parserVersion: LIBREDWG_PARSER_VERSION,
        applicationVersion: packageJson.version,
        optionsKey: LIBREDWG_OPTIONS_KEY,
        minimumSourceBytes: 0,
        minimumParseDurationMs: LIBREDWG_MINIMUM_CACHE_PARSE_DURATION_MS,
        isEnabled: isCacheEnabled
      }))(converterConfig)
    : new AcDbLibreDwgConverter(converterConfig)
  AcDbDatabaseConverterManager.instance.register(AcDbFileType.DWG, converter)
}

function isDwgDatabase(value: unknown): value is LibreDwgModel {
  if (!isRecord(value)) return false
  const tables = value['tables']
  if (
    !isRecord(tables) ||
    !isRecord(value['objects']) ||
    !isRecord(value['header']) ||
    !Array.isArray(value['entities']) ||
    !Array.isArray(value['classes'])
  ) {
    return false
  }

  return [
    'APPID',
    'BLOCK_RECORD',
    'DIMSTYLE',
    'LAYER',
    'LTYPE',
    'STYLE',
    'VPORT'
  ].every(name => {
    const table = tables[name]
    return isRecord(table) && Array.isArray(table['entries'])
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

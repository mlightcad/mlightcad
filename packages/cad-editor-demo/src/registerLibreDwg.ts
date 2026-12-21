/**
 * Opt into GPL LibreDWG DWG parsing for this example app.
 * `@mlightcad/cad-simple-viewer` / `@mlightcad/cad-editor` do not register a
 * DWG converter by default.
 */
import {
  AcApJsonParsedModelCacheCodec,
  type AcApParsedModelCacheProvider,
  acapWithParsedModelCache
} from '@mlightcad/cad-simple-viewer'
import {
  type AcDbDatabaseConverter,
  AcDbDatabaseConverterManager,
  AcDbFileType
} from '@mlightcad/data-model'
import { AcDbLibreDwgConverter } from '@mlightcad/libredwg-converter'

import packageJson from '../package.json'

type LibreDwgModel =
  InstanceType<typeof AcDbLibreDwgConverter> extends AcDbDatabaseConverter<
    infer TModel
  >
    ? TModel
    : never

export function registerLibreDwgConverter(
  parserWorkerUrl: string,
  parsedModelCacheProvider?: AcApParsedModelCacheProvider
): void {
  const converterConfig = {
    convertByEntityType: false,
    useWorker: true,
    parserWorkerUrl
  }
  const converter = parsedModelCacheProvider
    ? new (acapWithParsedModelCache(AcDbLibreDwgConverter, {
        provider: parsedModelCacheProvider,
        codec: new AcApJsonParsedModelCacheCodec<LibreDwgModel>({
          isModel: isDwgDatabase
        }),
        parserId: '@mlightcad/libredwg-converter',
        // Keep this aligned with the workspace-pinned converter version.
        parserVersion: '3.16.30',
        applicationVersion: packageJson.version,
        optionsKey: 'convertByEntityType=false'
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

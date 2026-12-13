import { strToU8 } from 'fflate'

import type { FlowTable } from './runner.js'
import { writeXlsx } from './xlsx.js'

export type ExportFormat = 'xlsx' | 'json' | 'md'

function markdown(table: FlowTable): string {
  const escape = (value: string) => value.replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const lines = [
    `# ${table.title}`,
    '',
    `| ${table.columns.map(escape).join(' | ')} |`,
    `| ${table.columns.map(() => '---').join(' | ')} |`,
    ...table.rows.map(row => `| ${row.map(cell => escape(String(cell ?? ''))).join(' | ')} |`)
  ]
  return lines.join('\n') + '\n'
}

/** Builds the export bytes for one result table. */
export function encodeExport(
  table: FlowTable,
  format: ExportFormat,
  baseName: string
): { bytes: Uint8Array; fileName: string; mediaType: string } {
  const fileName = `${baseName}.${format}`
  if (format === 'xlsx') {
    return {
      bytes: writeXlsx([
        {
          name: table.title.slice(0, 31),
          rows: [table.columns, ...table.rows]
        }
      ]),
      fileName,
      mediaType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }
  }
  if (format === 'json') {
    return {
      bytes: strToU8(JSON.stringify(table.json, null, 2)),
      fileName,
      mediaType: 'application/json;charset=utf-8'
    }
  }
  return {
    bytes: strToU8(markdown(table)),
    fileName,
    mediaType: 'text/markdown;charset=utf-8'
  }
}

/** Downloads bytes through an object URL; no disk or server access. */
export function downloadBytes(
  bytes: Uint8Array,
  fileName: string,
  mediaType: string
): void {
  const blob = new Blob([bytes as BlobPart], { type: mediaType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

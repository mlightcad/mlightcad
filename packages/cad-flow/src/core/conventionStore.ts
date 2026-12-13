import { type ConventionPack, CONVENTIONS } from './conventions.js'

const STORAGE_KEY = 'mlightcad.cad-flow.conventions.v1'

/** Serializable form of a pack: RegExp is stored as source + flags. */
interface StoredPack {
  id: string
  name: string
  description: string
  titleBlock: ConventionPack['titleBlock']
  bom: ConventionPack['bom']
  frameBlockPattern: { source: string; flags: string }
  source: 'workspace'
  extends?: string
}

function deserialize(stored: StoredPack): ConventionPack | undefined {
  if (
    !stored ||
    typeof stored.id !== 'string' ||
    !stored.titleBlock ||
    !stored.bom ||
    !stored.frameBlockPattern?.source
  ) {
    return undefined
  }
  try {
    return {
      id: stored.id,
      name: stored.name ?? stored.id,
      description: stored.description ?? '',
      titleBlock: stored.titleBlock,
      bom: stored.bom,
      frameBlockPattern: new RegExp(
        stored.frameBlockPattern.source,
        stored.frameBlockPattern.flags
      ),
      source: 'workspace',
      ...(stored.extends ? { extends: stored.extends } : {})
    }
  } catch {
    return undefined
  }
}

/** Loads built-in packs plus any user-edited pack persisted in localStorage. */
export function loadConventionPacks(): ConventionPack[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return [...CONVENTIONS]
    const parsed = JSON.parse(raw) as StoredPack[]
    if (!Array.isArray(parsed)) return [...CONVENTIONS]
    const custom = parsed
      .map(deserialize)
      .filter((pack): pack is ConventionPack => Boolean(pack))
    // A stored pack overrides a built-in with the same id.
    const byId = new Map<string, ConventionPack>()
    for (const pack of [...CONVENTIONS, ...custom]) byId.set(pack.id, pack)
    return [...byId.values()]
  } catch {
    return [...CONVENTIONS]
  }
}


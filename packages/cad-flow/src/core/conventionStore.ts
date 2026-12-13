import {
  type ConventionPack,
  CONVENTIONS,
  GENERIC
} from './conventions.js'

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

function serialize(pack: ConventionPack): StoredPack {
  return {
    id: pack.id,
    name: pack.name,
    description: pack.description,
    titleBlock: pack.titleBlock,
    bom: pack.bom,
    frameBlockPattern: {
      source: pack.frameBlockPattern.source,
      flags: pack.frameBlockPattern.flags
    },
    source: 'workspace',
    ...(pack.extends ? { extends: pack.extends } : {})
  }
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

/**
 * Persists one user-edited pack. Base packs are cloned from the built-in with
 * the same id (or `generic`); custom ids always create a workspace pack.
 */
export function saveConventionPack(pack: ConventionPack): void {
  const packs = loadConventionPacks().filter(p => p.source !== 'workspace')
  const index = packs.findIndex(p => p.id === pack.id)
  if (index >= 0) packs[index] = pack
  else packs.push(pack)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(packs.map(serialize)))
}

/** Removes all persisted edits, restoring the built-in packs. */
export function resetConventionPacks(): void {
  localStorage.removeItem(STORAGE_KEY)
}

/** Built-in fallback used when detection has no evidence. */
export { GENERIC }

import type { PluginApi } from '@syncshio/kano-plugin-sdk'
import { join, isSafeFile } from './engine'

export interface CharacterMeta {
  id: string
  name: string
  role: string
  traits: string
  refmod: string
  refmodStrength: number
  keepFace: boolean
  keepHair: boolean
  keepOutfit: boolean
  imageCount: number
  updatedAt: number
}

export interface Character extends CharacterMeta {
  images: string[]
}

export interface CastSlot {
  characterId: string
  mode: 'image' | 'refmod'
  strength: number
  keepFace: boolean
  keepHair: boolean
  keepOutfit: boolean
}

export interface StructuredEntry {
  name: string
  traits?: string
  mode: 'image' | 'refmod'
  pictureIndices: number[]
  refmodSpec?: string
  keepFace: boolean
  keepHair: boolean
  keepOutfit: boolean
}

const VALID_ID = /^[a-z0-9_-]{3,40}$/i
const INDEX_NAME = 'index.json'

export const isSafeCharId = (id: string) => VALID_ID.test(String(id || '').trim())

export function makeCharId(name: string) {
  const ascii = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18)
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  return (ascii ? ascii + '-' : 'char-') + suffix
}

function charsDir(root: string) {
  return join(root, 'characters')
}

function indexFile(root: string) {
  return join(charsDir(root), INDEX_NAME)
}

function charFile(root: string, id: string) {
  if (!isSafeCharId(id)) throw Error('角色 ID 无效。')
  return join(charsDir(root), id + '.json')
}

function cleanMeta(raw: Record<string, unknown>): CharacterMeta {
  const id = String(raw.id || '').trim()
  if (!isSafeCharId(id)) throw Error('角色 ID 无效。')
  const name = String(raw.name || '').trim().slice(0, 40)
  if (!name) throw Error('请输入角色名称。')
  const refmod = String(raw.refmod || '').trim()
  if (refmod && !isSafeFile(refmod)) throw Error('绑定的 RefMod 文件名无效。')
  const strength = Number(raw.refmodStrength ?? 1)
  return {
    id,
    name,
    role: String(raw.role || '主角').trim().slice(0, 24),
    traits: String(raw.traits || '').trim().slice(0, 300),
    refmod,
    refmodStrength: Number.isFinite(strength) ? Math.max(0, Math.min(1, Math.round(strength * 100) / 100)) : 1,
    keepFace: raw.keepFace !== false,
    keepHair: raw.keepHair !== false,
    keepOutfit: raw.keepOutfit !== false,
    imageCount: Math.max(0, Math.min(4, Number(raw.imageCount) || 0)),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  }
}

async function writeIndex(api: PluginApi, root: string, list: CharacterMeta[]) {
  const dir = charsDir(root)
  if (!(await api.fs.exists(dir))) await api.fs.mkdir(dir)
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt)
  await api.fs.writeFile(indexFile(root), JSON.stringify(sorted, null, 2))
  return sorted
}

export async function listCharacters(api: PluginApi, root: string): Promise<CharacterMeta[]> {
  try {
    const file = indexFile(root)
    if (!(await api.fs.exists(file))) return []
    const data = JSON.parse((await api.fs.readFile(file)).replace(/^\uFEFF/, ''))
    if (!Array.isArray(data)) return []
    const out: CharacterMeta[] = []
    for (const row of data) {
      if (!row || typeof row !== 'object') continue
      try {
        out.push(cleanMeta(row as Record<string, unknown>))
      } catch {}
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}

export async function loadCharacter(api: PluginApi, root: string, id: string): Promise<Character | null> {
  if (!isSafeCharId(id)) return null
  try {
    const file = charFile(root, id)
    if (!(await api.fs.exists(file))) return null
    const data = JSON.parse((await api.fs.readFile(file)).replace(/^\uFEFF/, ''))
    if (!data || typeof data !== 'object') return null
    const raw = data as Record<string, unknown>
    const images = Array.isArray(raw.images)
      ? raw.images.filter((x): x is string => typeof x === 'string' && x.startsWith('data:image/')).slice(0, 4)
      : []
    const meta = cleanMeta({ ...raw, id, imageCount: images.length })
    return { ...meta, images }
  } catch {
    return null
  }
}

export async function saveCharacter(
  api: PluginApi,
  root: string,
  char: Omit<Character, 'id' | 'imageCount' | 'updatedAt'> & { id?: string },
): Promise<Character> {
  const dir = charsDir(root)
  if (!(await api.fs.exists(dir))) await api.fs.mkdir(dir)
  const id = char.id && isSafeCharId(char.id) ? char.id : makeCharId(char.name)
  const images = (Array.isArray(char.images) ? char.images : [])
    .filter(x => typeof x === 'string' && x.startsWith('data:image/'))
    .slice(0, 4)
  const meta = cleanMeta({ ...char, id, imageCount: images.length, updatedAt: Date.now() })
  const full: Character = { ...meta, images }
  await api.fs.writeFile(charFile(root, id), JSON.stringify(full))
  const existing = await listCharacters(api, root)
  await writeIndex(api, root, [meta, ...existing.filter(x => x.id !== id)])
  return full
}

export async function deleteCharacter(api: PluginApi, root: string, id: string): Promise<CharacterMeta[]> {
  if (!isSafeCharId(id)) throw Error('角色 ID 无效。')
  const file = charFile(root, id)
  if ((await api.fs.exists(file)) && typeof api.fs.removeFile === 'function') {
    await api.fs.removeFile(file)
  }
  const next = (await listCharacters(api, root)).filter(x => x.id !== id)
  return writeIndex(api, root, next)
}

/**
 * Two-phase replacement so swapping <Picture 1> and <Picture 2> never collides.
 * Indices are 1-based. Entries mapped to null are left as-is to avoid corrupting prose.
 */
function remapIndexedTags(
  prompt: string,
  kind: 'Picture' | 'Video',
  indexMap: Map<number, number | null>,
): string {
  if (!prompt || !indexMap.size) return prompt
  const tokens = new Map<string, string>()
  let seq = 0
  const re = kind === 'Picture' ? /<Picture\s+(\d+)>/gi : /<Video\s+(\d+)>/gi
  const staged = prompt.replace(re, (full, numStr) => {
    const oldIdx = Number(numStr)
    if (!indexMap.has(oldIdx)) return full
    const nextIdx = indexMap.get(oldIdx)
    if (nextIdx === null || nextIdx === undefined || nextIdx === oldIdx) return full
    const tok = `\uE000${kind}_${seq++}\uE001`
    tokens.set(tok, `<${kind} ${nextIdx}>`)
    return tok
  })
  if (!tokens.size) return prompt
  let out = staged
  for (const [tok, rep] of tokens) out = out.replaceAll(tok, rep)
  return out
}

export const remapPictureTags = (prompt: string, indexMap: Map<number, number | null>) =>
  remapIndexedTags(prompt, 'Picture', indexMap)

export const remapVideoTags = (prompt: string, indexMap: Map<number, number | null>) =>
  remapIndexedTags(prompt, 'Video', indexMap)

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildKeepParts(e: StructuredEntry) {
  const keep: string[] = []
  const vary: string[] = []
  if (e.keepFace) keep.push('facial identity and features')
  else vary.push('facial expression/appearance')
  if (e.keepHair) keep.push('hairstyle')
  else vary.push('hairstyle')
  if (e.keepOutfit) keep.push('wardrobe/outfit')
  else vary.push('wardrobe/outfit')
  return { keep, vary }
}

export function buildRefmodCliArgs(name: string, imagePaths: readonly string[]) {
  const safe = String(name || 'character').trim().replace(/[\\/:*?"<>|\x00-\x1f\s]+/g, '_') || 'character'
  const args: string[] = []
  for (const p of imagePaths.filter(Boolean)) args.push('--ref', p)
  args.push('-o', safe)
  return args
}

export interface StructureOptions {
  useSixPart?: boolean
  soundscape?: string
  extraPictureCount?: number
  videoCount?: number
  motionMimic?: boolean
}

/**
 * Assemble a MiniMax H3 6-section prompt mapping each character to <Subject K> and its
 * corresponding <Picture N> slot(s) or RefMod, plus optional <Video N> motion mimic guides.
 * If the prompt already contains subject_definitions:, it is returned unchanged.
 */
export function buildStructuredPrompt(
  rawPrompt: string,
  entries: StructuredEntry[],
  options: StructureOptions = {},
): string {
  const body = rawPrompt.trim()
  const vidCount = Math.max(0, options.videoCount || 0)
  const mimic = Boolean(options.motionMimic && vidCount > 0)
  const shouldWrap = (options.useSixPart && entries.length > 0) || mimic
  if (!shouldWrap) return body
  if (/^\s*subject_definitions\s*:/im.test(body)) return body

  const activeEntries: StructuredEntry[] = [...entries]
  let extraConsumed = 0
  if (!activeEntries.length && mimic && (options.extraPictureCount || 0) > 0) {
    activeEntries.push({
      name: 'Subject',
      mode: 'image',
      pictureIndices: [1],
      keepFace: true,
      keepHair: true,
      keepOutfit: true,
    })
    extraConsumed = 1
  }

  const defs: string[] = []
  const retentions: string[] = []
  const subjectMap: { name: string; tag: string }[] = []

  activeEntries.forEach((e, i) => {
    const tag = `<Subject ${i + 1}>`
    subjectMap.push({ name: e.name, tag })
    const refDesc =
      e.mode === 'refmod' && e.refmodSpec
        ? `the pre-encoded character RefMod (${e.refmodSpec.split(':')[0]})`
        : e.pictureIndices.length > 1
          ? `the person from ${e.pictureIndices.map(n => `<Picture ${n}>`).join(' and ')}`
          : e.pictureIndices.length === 1
            ? `the person from <Picture ${e.pictureIndices[0]}>`
            : 'the referenced character'
    const traits = e.traits?.trim() ? `, ${e.traits.trim()}` : ''
    defs.push(`${tag} is ${refDesc}${traits}.`)

    const { keep, vary } = buildKeepParts(e)
    const srcRef =
      e.mode === 'refmod' && e.refmodSpec
        ? `RefMod ${e.refmodSpec.split(':')[0]}`
        : e.pictureIndices.length
          ? e.pictureIndices.map(n => `<Picture ${n}>`).join(', ')
          : 'the reference'
    const parts: string[] = []
    if (keep.length) parts.push(`${keep.join(', ')} fully_preserved from ${srcRef}`)
    if (vary.length) parts.push(`${vary.join(', ')} adaptable_to_scene`)
    retentions.push(`${tag} (throughout [Shot 1]): ${parts.join('; ')}.`)
  })

  const extraStart = activeEntries.reduce(
    (m, e) => (e.pictureIndices.length ? Math.max(m, ...e.pictureIndices) : m),
    0,
  )
  const extraCount = Math.max(0, (options.extraPictureCount || 0) - extraConsumed)
  for (let j = 0; j < extraCount; j++) {
    defs.push(`<SceneRef ${j + 1}> is additional visual reference from <Picture ${extraStart + j + 1}>.`)
  }
  if (mimic) {
    for (let v = 0; v < vidCount; v++) {
      defs.push(
        `<MotionGuide ${v + 1}> is the body motion, pose cadence, and camera choreography reference from <Video ${v + 1}>.`,
      )
      retentions.push(
        `<MotionGuide ${v + 1}> (throughout [Shot 1]): replicate the motion trajectory, pose rhythm, timing, and camera movement from <Video ${v + 1}>; do NOT inherit the original performer's face, hairstyle, or clothing from <Video ${v + 1}>.`,
      )
    }
  }

  let desc = body
  const validNames = subjectMap
    .filter(x => x.name.trim().length > 0 && x.name !== 'Subject')
    .sort((a, b) => b.name.length - a.name.length)
  let mentioned = false
  if (validNames.length) {
    const re = new RegExp(validNames.map(x => escapeRegExp(x.name)).join('|'), 'g')
    const lookup = new Map(validNames.map(x => [x.name, x.tag]))
    const seen = new Set<string>()
    desc = desc.replace(re, m => {
      mentioned = true
      const tag = lookup.get(m)!
      if (seen.has(m)) return tag
      seen.add(m)
      return `${tag} (${m})`
    })
  }
  if (!mentioned && activeEntries.length) {
    const castLine = activeEntries.map((_, i) => `<Subject ${i + 1}>`).join(' and ')
    desc = `${castLine} appear in this shot. ${desc}`
  }

  const mimicLine = mimic
    ? ` Follow the exact body movement, pose cadence, and camera motion from ${Array.from({ length: vidCount }, (_, v) => `<Video ${v + 1}>`).join(', ')} while keeping <Subject 1>'s appearance strictly anchored to its reference.`
    : ''
  const countHint =
    activeEntries.length === 1
      ? 'Only one main character visible unless described otherwise.'
      : activeEntries.length > 1
        ? `Keep each subject's facial identity, hairstyle and assigned clothing distinct (${activeEntries.map((e, i) => `<Subject ${i + 1}>=${e.name}`).join(', ')}).`
        : ''
  const summaryText = body.split(/\r?\n/)[0].slice(0, 220)
  const soundscape = options.soundscape?.trim() || 'Natural ambient room tone matching the scene.'

  return [
    'subject_definitions:',
    ...defs,
    '',
    'summary:',
    `[reference generation] ${summaryText}`,
    '',
    'retention_analysis:',
    ...retentions,
    '',
    'detailed_description:',
    `[Shot 1] ${desc}${mimicLine}${countHint ? ' ' + countHint : ''}`,
    '',
    'overall_soundscape:',
    soundscape,
    '',
    'non_diegetic_music:',
    'N/A',
  ].join('\n')
}

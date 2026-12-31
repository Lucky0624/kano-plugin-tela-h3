import { shallowReactive } from 'vue'
import type { PluginApi } from '@syncshio/kano-plugin-sdk'
import { join } from './engine'
import { isSafeCharId, type CastSlot } from './characters'

export const dimensions = ['1152x640', '640x1152', '1280x704', '704x1280']

export const samplers = [
  'euler',
  'lcm',
  'piflow',
  'res_multistep',
  'res_2s',
  'er_sde',
  'euler_ancestral',
  'dpmpp_2m',
  'dpmpp_2m_sde',
  'dpmpp_3m_sde',
] as const

export type FlowAudio = boolean | 'generate' | 'forced' | 'none'

export type Flow = {
  format: 'tela-h3/1' | 'tela-h3/2'
  prompt: string
  reference: boolean
  dual: boolean
  size: string
  frames: number
  seed: number
  random: boolean
  audio: FlowAudio
  promptNeg?: string
  steps?: number
  cfg?: number
  sampler?: string
  shift?: string
  label?: string
  project?: string
  useSixPart?: boolean
  motionMimic?: boolean
  soundscape?: string
  cast?: CastSlot[]
  loras?: string[]
  clearStartupLora?: boolean
}

export const opened = shallowReactive(new Map<string, { name: string; flow: Flow }>())

export function preset(reference = false, dual = true): Flow {
  return {
    format: 'tela-h3/1',
    prompt: '',
    reference,
    dual,
    size: '1152x640',
    frames: 73,
    seed: 1004329834,
    random: true,
    audio: true,
  }
}

function cleanCast(raw: unknown): CastSlot[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined
  const out: CastSlot[] = []
  for (const item of raw.slice(0, 4)) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const characterId = String(r.characterId || '').trim()
    if (!isSafeCharId(characterId)) continue
    const mode = r.mode === 'refmod' ? 'refmod' : 'image'
    const st = Number(r.strength ?? 1)
    out.push({
      characterId,
      mode,
      strength: Number.isFinite(st) ? Math.max(0, Math.min(1, Math.round(st * 100) / 100)) : 1,
      keepFace: r.keepFace !== false,
      keepHair: r.keepHair !== false,
      keepOutfit: r.keepOutfit !== false,
    })
  }
  return out.length ? out : undefined
}

const isAudioOk = (v: unknown): v is FlowAudio =>
  typeof v === 'boolean' || v === 'generate' || v === 'forced' || v === 'none'

export function decodeFlow(text: string): Flow {
  let v = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (Array.isArray(v?.nodes)) {
    const local = v.nodes.filter((n: any) => n.type === 'LocalTelaH3')
    const prompts = v.nodes.filter((n: any) => n.type === 'CR Prompt Text')
    if (local.length !== 1 || prompts.length !== 1) {
      throw Error('仅支持带一个 LocalTelaH3 和一个 CR Prompt Text 的 ComfyUI 模板。其他节点图请在 ComfyUI 中打开。')
    }
    const [mode, resolution, frames, seed, random, audio] = local[0].widgets_values
    const size = String(resolution).match(/\d+[x×]\d+/)?.[0].replace('×', 'x')
    v = {
      format: 'tela-h3/1',
      prompt: prompts[0].widgets_values[0],
      reference: v.nodes.some((n: any) => n.type === 'LoadImage'),
      dual: String(mode).includes('4+4'),
      size,
      frames,
      seed,
      random: random !== 'fixed',
      audio: audio === 'generate',
    }
  }

  if (
    (v?.format !== 'tela-h3/1' && v?.format !== 'tela-h3/2') ||
    !dimensions.includes(v.size) ||
    typeof v.prompt !== 'string' ||
    v.prompt.length > 12000 ||
    !Number.isInteger(v.frames) ||
    v.frames < 5 ||
    v.frames > 719 ||
    (v.frames - 5) % 17 !== 0 ||
    !Number.isInteger(v.seed) ||
    v.seed < 0 ||
    v.seed > 4294967295 ||
    !isAudioOk(v.audio) ||
    ['dual', 'reference', 'random'].some(k => typeof v[k] !== 'boolean')
  ) {
    throw Error('工作流格式或参数不受支持。')
  }

  const cast = cleanCast(v.cast)
  const loras = Array.isArray(v.loras)
    ? v.loras.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6)
    : undefined

  const hasV2 = Boolean(
    cast ||
      loras?.length ||
      typeof v.clearStartupLora === 'boolean' ||
      typeof v.motionMimic === 'boolean' ||
      typeof v.audio === 'string' ||
      (typeof v.project === 'string' && v.project.trim()) ||
      typeof v.useSixPart === 'boolean' ||
      (typeof v.soundscape === 'string' && v.soundscape.trim()),
  )

  const out: Flow = {
    format: hasV2 ? 'tela-h3/2' : v.format,
    prompt: v.prompt,
    size: v.size,
    frames: v.frames,
    seed: v.seed,
    dual: v.dual,
    reference: v.reference,
    random: v.random,
    audio: v.audio,
  }

  if (typeof v.promptNeg === 'string' && v.promptNeg.length <= 4000) out.promptNeg = v.promptNeg
  if (Number.isInteger(v.steps) && v.steps >= 1 && v.steps <= 60) out.steps = v.steps
  if (typeof v.cfg === 'number' && Number.isFinite(v.cfg) && v.cfg >= 0 && v.cfg <= 20) out.cfg = v.cfg
  if (typeof v.sampler === 'string' && (samplers as readonly string[]).includes(v.sampler)) out.sampler = v.sampler
  if (typeof v.shift === 'string' && /^\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?$/.test(v.shift.trim())) {
    out.shift = v.shift.trim()
  }
  if (typeof v.label === 'string' && v.label.length <= 60) out.label = v.label
  if (typeof v.project === 'string' && v.project.trim() && v.project.length <= 40) out.project = v.project.trim()
  if (typeof v.useSixPart === 'boolean') out.useSixPart = v.useSixPart
  if (typeof v.motionMimic === 'boolean') out.motionMimic = v.motionMimic
  if (typeof v.soundscape === 'string' && v.soundscape.length <= 1000) out.soundscape = v.soundscape
  if (cast) out.cast = cast
  if (loras?.length) out.loras = loras
  if (typeof v.clearStartupLora === 'boolean') out.clearStartupLora = v.clearStartupLora

  return out
}

export function filename(name: string) {
  const s = name.trim().replace(/\.json$/i, '').trim()
  if (
    !s ||
    s.length > 90 ||
    /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(s) ||
    /^(?:con|prn|nul|aux|com\d|lpt\d)(?:\.|$)/i.test(s)
  ) {
    throw Error('请输入有效的工作流名称。')
  }
  return s + '.json'
}

export async function saveFlow(api: PluginApi, root: string, name: string, flow: Flow) {
  const folder = join(root, 'workflows')
  const path = join(folder, filename(name))
  const normalized = decodeFlow(JSON.stringify(flow))
  const body = JSON.stringify(normalized, null, 2)
  if (!(await api.fs.exists(folder))) await api.fs.mkdir(folder)
  if (await api.fs.exists(path)) {
    const original = await api.fs.readTextFile(path)
    if (
      !(await api.ui.confirm({
        title: '更新同名工作流？',
        message: path,
        confirmText: '保存修改',
        cancelText: '取消',
      }))
    ) {
      return false
    }
    await api.fs.saveTextFile(path, body, original.version)
  } else {
    await api.fs.writeFile(path, body)
  }
  return true
}

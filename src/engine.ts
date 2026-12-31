import { SharedModelDirectories } from '@syncshio/kano-plugin-sdk'
import type { PluginApi, InstallRecipe, RecipeStep, LaunchFacts } from '@syncshio/kano-plugin-sdk'
import { catalog } from './catalog'
import { connect } from './kano-native'

export { base } from './native'

export const fusion = catalog.find(x => x.name.includes('TurboFusion'))!.name
export const main = 'FeiHou_MiniMax-H3_Remix_v0.6_int8_convrot_v2.safetensors'
export const hybrid = 'minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors'
export const int4 = 'minimax-h3-ref2va-int4.safetensors'

// Keep [fusion, main, hybrid] as the first three entries for compatibility with existing checks.
export const labels: Record<string, string> = {
  [fusion]: 'TurboFusion 8s',
  [main]: 'FeiHou Remix',
  [hybrid]: 'Hybrid',
  [int4]: 'MiniMax-H3 Ref2VA INT4（轻量档）',
}

export const turbo = catalog.find(x => x.dir === 'loras')!.name
const nv = catalog.find(x => x.name.includes('nvfp4'))!.name
const int = catalog.find(x => x.dir === 'text_encoders' && x.name.includes('int8'))!.name
const int4Text = catalog.find(x => x.dir === 'text_encoders' && x.name.includes('int4'))!.name
const vaeFp16 = catalog.find(x => x.dir === 'vae' && x.name.includes('video_vae_fp16'))!.name
const vaeInt8 = catalog.find(x => x.dir === 'vae' && x.name.includes('video_vae_int8'))!.name
const up = 'minimax_h3_latent_upscaler_3d_fp16.safetensors'
const bf = catalog.find(x => x.dir === 'latent_upscale_models')!.name

const zips: [string, string][] = [
  ['cu128', '5b15704864bd5cca3443791d7c19a467caf5f11565f57cdd2bdcff25afde68ae'],
  ['cu134', 'c66bb825d6725f7fbb15f4c2f16b22d0a1adbc18f2d5c96681eafb74e1dc0f89'],
]

const dest = '{{appPath}}'

function archive(
  label: string,
  url: string,
  sha256: string,
  file: string,
  sub: string,
  strip_components: number,
): RecipeStep[] {
  const path = dest + '/' + file
  return [
    { type: 'download', label: '下载并校验 ' + label, params: { url, path, sha256 } },
    {
      type: 'archive.extract',
      label: '解压 ' + label,
      params: { path, destination: dest + sub, format: 'zip', strip_components, merge: true },
    },
  ]
}

export const recipe: InstallRecipe = {
  schemaVersion: 1,
  id: 'tela-h3-standalone',
  name: 'Tela H3 · 独立视频工作台',
  pluginId: 'tela-h3',
  kind: 'app',
  version: '2.6.0',
  platforms: [{ os: 'windows', arch: 'amd64' }],
  variables: [
    {
      id: 'cuda',
      label: 'NVIDIA 驱动支持的 CUDA 版本',
      type: 'select',
      required: true,
      default: 'cu128',
      description: '不确定时选兼容版。仅安装引擎和 FFmpeg，权重在安装后检测。',
      options: [
        { label: '兼容版 · CUDA 12.8 及以上', value: 'cu128' },
        { label: '新版 · CUDA 13.0 及以上', value: 'cu134' },
      ],
    },
  ],
  install: {
    steps: [
      ...zips.map(
        ([v, sha]): RecipeStep => ({
          type: 'group',
          label: 'Tela 0.6.3 · ' + v,
          when: { varEquals: { var: 'cuda', value: v } },
          steps: archive(
            'Tela 0.6.3',
            'https://github.com/sfumato-ai/tela/releases/download/v0.6.3/tela-windows-x86_64-' + v + '.zip',
            sha,
            'tela-' + v + '.zip',
            '',
            0,
          ),
        }),
      ),
      ...archive(
        'FFmpeg 9.1',
        'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip',
        'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd',
        'media-tools.zip',
        '/ffmpeg',
        1,
      ),
    ],
    result: {
      params: {
        checkpoint: fusion,
        turbo: true,
        spark: false,
        idle: 120,
        encoder: 'auto',
        vaeMode: 'auto',
        downloadMirror: 'official',
        vram: 0,
        ram: 0,
        preset: '',
        customLora: '',
        customLoraStrength: 0.75,
        customLoraMode: 'branch',
      },
    },
  },
}

export type P = Record<string, unknown>
export type DownloadMirror = 'official' | 'hf-mirror'

export const join = (path: string, ...s: string[]) =>
  [path.replace(/[\\/]+$/, ''), ...s].join('\\').replaceAll('/', '\\')

export const describe = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const gib = (bytes: number) => (bytes / 1073741824).toFixed(1) + ' GiB'

export function resolveDownloadUrl(url: string, mirror?: unknown): string {
  const raw = String(url || '').trim()
  if (mirror === 'hf-mirror') {
    return raw.replace(/^https:\/\/huggingface\.co\//i, 'https://hf-mirror.com/')
  }
  return raw
}

export function isSafeFile(name: string, ext = '.safetensors') {
  const v = name.trim()
  if (
    !v ||
    v.length > 220 ||
    /[\\/:*?"<>|\x00-\x1f]/.test(v) ||
    v === '.' ||
    v === '..' ||
    v.includes('..')
  ) {
    return false
  }
  return ext ? v.toLowerCase().endsWith(ext.toLowerCase()) : true
}

export function isSafePreset(name: string) {
  const v = name.trim()
  return !v || (/^[a-zA-Z0-9._-]+$/.test(v) && !v.includes('..') && v.length <= 80)
}

export function labelOf(file: string) {
  const v = String(file || '').trim()
  if (!v) return '未选择'
  return Object.hasOwn(labels, v) ? labels[v] : v.replace(/\.safetensors$/i, '')
}

export function quantForCheckpoint(file: string): 'int8' | 'w4a8' | 'nvfp4' | 'bf16' {
  if (/(?:^|[_\-.])(?:int4|w4a8)(?:[_\-.]|$)/i.test(file)) return 'w4a8'
  if (/(?:^|[_\-.])nvfp4(?:[_\-.]|$)/i.test(file)) return 'nvfp4'
  if (/(?:^|[_\-.])bf16(?:[_\-.]|$)/i.test(file)) return 'bf16'
  return 'int8'
}

export function resolveCheckpoint(p: P) {
  const custom = String(p.customCheckpoint ?? '').trim()
  const raw = custom || String(p.checkpoint ?? fusion).trim()
  if (!isSafeFile(raw)) throw Error('主模型文件名无效，请选择有效的 .safetensors 文件。')
  return raw
}

export function resolveLora(p: P) {
  const raw = String(p.customLora ?? '').trim()
  if (!raw || raw.toLowerCase() === 'none') return ''
  if (!isSafeFile(raw)) throw Error('自定义 LoRA 文件名无效，请选择有效的 .safetensors 文件。')
  return raw
}

export function resolvePreset(p: P) {
  const raw = String(p.preset ?? '').trim().replace(/\.txt$/i, '')
  if (!isSafePreset(raw)) throw Error('Tela 预设名称无效。')
  return raw
}

export function engineHome(root: string, p: P) {
  const v = String(p.engineRoot || '').trim().replaceAll('/', '\\').replace(/\\+$/, '')
  return v ? v.replace(/\\tela\.exe$/i, '').replace(/\\bin$/i, '') : root
}

async function fileAt(api: PluginApi, paths: string[], name: string) {
  for (const dir of new Set(paths)) {
    const path = join(dir, name)
    try {
      if (await api.fs.exists(path)) {
        const s = await api.fs.stat(path)
        if (!s.is_dir && s.size > 0) return path
      }
    } catch {}
  }
  return ''
}

export async function locateEngine(home: string, api: PluginApi) {
  const exe = await fileAt(api, [join(home, 'bin'), home], 'tela.exe')
  if (!exe) return
  const dir = exe.slice(0, exe.lastIndexOf('\\'))
  const missing: string[] = []
  if (!(await fileAt(api, [dir], 'tela.dll'))) missing.push('tela.dll')
  for (const name of ['ffmpeg.exe', 'ffprobe.exe']) {
    if (!(await fileAt(api, [dir, join(home, 'ffmpeg', 'bin'), home], name))) missing.push(name)
  }
  return { exe, dir, missing }
}

export async function ensure(root: string, api: PluginApi) {
  const subDirs = [
    'models',
    'cache',
    'jobs',
    'output',
    'workflows',
    'characters',
    'models/diffusion_models',
    'models/text_encoders',
    'models/vae',
    'models/latent_upscale_models',
    'models/loras',
    'models/refmods',
  ]
  for (const part of subDirs) {
    const dir = join(root, part)
    if (!(await api.fs.exists(dir))) await api.fs.mkdir(dir)
  }
}

export async function shared(root: string, p: P, api: PluginApi) {
  const local = join(root, 'models')
  if (p.library === 'local') return ''
  const explicit = String(p.sharedRoot ?? '').trim()
  if (explicit) return join(explicit)
  const paths: string[] = []
  try {
    const file = join(root, 'config', 'kano-default.json')
    if (await api.fs.exists(file)) {
      const env = JSON.parse(await api.fs.readFile(file)).env
      if (typeof env?.COMFYUI_MODELS === 'string' && /^[A-Za-z]:[\\/]/.test(env.COMFYUI_MODELS)) {
        paths.push(env.COMFYUI_MODELS)
      }
    }
  } catch {}
  for (const svc of api.services.list(SharedModelDirectories)) {
    for (const item of svc.list()) {
      if (item.layout === 'comfyui') paths.push(item.path)
    }
  }
  for (const path of new Set(paths)) {
    for (const d of [join(path), join(path, 'models')]) {
      if (
        d.toLowerCase() !== local.toLowerCase() &&
        (await api.fs.exists(join(d, 'text_encoders')))
      ) {
        return d
      }
    }
  }
  return ''
}

export interface ScannedFile {
  name: string
  label: string
  known: boolean
  h3Likely: boolean
  source: 'local' | 'shared'
}

export interface ModelInventory {
  checkpoints: ScannedFile[]
  loras: ScannedFile[]
  presets: string[]
  refmods: ScannedFile[]
}

async function listSafeFiles(api: PluginApi, dir: string, ext: string) {
  try {
    if (typeof api.fs.listDir !== 'function') return []
    if (typeof api.fs.isDir === 'function' && !(await api.fs.isDir(dir))) return []
    const items = await api.fs.listDir(dir)
    return items.filter(e => !e.is_dir && isSafeFile(e.name, ext)).map(e => e.name)
  } catch {
    return []
  }
}

function isH3Likely(name: string) {
  if (/^(?:moss_|qwen_image|flux|sdxl|sd15|wan)/i.test(name)) return false
  return /h3|minimax|singularity|feihou|ref2va|fl2va|t2va|anyflow|pika|wushu|kungfu|combat|mystic/i.test(
    name,
  )
}

export async function scanModels(root: string, p: P, api: PluginApi): Promise<ModelInventory> {
  const local = join(root, 'models')
  const extra = await shared(root, p, api)
  const sources: [string, 'local' | 'shared'][] = [
    [local, 'local'],
    ...(extra ? [[extra, 'shared'] as [string, 'shared']] : []),
  ]
  const collect = async (sub: string, knownSet: Set<string>) => {
    const seen = new Map<string, ScannedFile>()
    for (const [baseDir, src] of sources) {
      for (const name of await listSafeFiles(api, join(baseDir, sub), '.safetensors')) {
        const k = name.toLowerCase()
        if (seen.has(k)) continue
        seen.set(k, {
          name,
          label: labelOf(name),
          known: knownSet.has(name),
          h3Likely: knownSet.has(name) || isH3Likely(name),
          source: src,
        })
      }
    }
    return Array.from(seen.values()).sort(
      (a, b) =>
        Number(b.known) - Number(a.known) ||
        Number(b.h3Likely) - Number(a.h3Likely) ||
        a.name.localeCompare(b.name),
    )
  }

  const checkpoints = await collect('diffusion_models', new Set(Object.keys(labels)))
  const loras = await collect('loras', new Set([turbo]))
  const refmods = await collect('refmods', new Set())
  const home = engineHome(root, p)
  const presetFiles = await listSafeFiles(api, join(home, 'presets'), '.txt')
  const presets = presetFiles
    .map(f => f.replace(/\.txt$/i, ''))
    .filter(isSafePreset)
    .sort()
  return { checkpoints, loras, presets, refmods }
}

export type Part = {
  key: string
  dir: string
  name: string
  file: string
  issue: string
  optional: boolean
  asset?: (typeof catalog)[number]
}

export async function inspect(root: string, p: P, api: PluginApi, card?: string) {
  const local = join(root, 'models')
  const extra = await shared(root, p, api)
  const roots = [local, ...(extra ? [extra] : [])]
  const model = resolveCheckpoint(p)
  const customLora = resolveLora(p)
  const preset = resolvePreset(p)
  const ditQuant = quantForCheckpoint(model)
  const gpu =
    card ||
    api.system.getSnapshot()?.gpus.find(x => x.vendor === 'nvidia' || /NVIDIA/i.test(x.name))?.name ||
    ''
  const blackwell = /RTX\s*(?:50\d{2}|PRO .*Blackwell)|B(?:100|200|300)|GB200/i.test(gpu)

  const encoders =
    p.encoder === 'nvfp4'
      ? [nv]
      : p.encoder === 'w4a8'
        ? [int4Text]
        : p.encoder === 'int8'
          ? [int]
          : blackwell
            ? [nv, int, int4Text]
            : [int, int4Text]

  const vaeMode = p.vaeMode === 'int8' ? 'int8' : p.vaeMode === 'fp16' ? 'fp16' : 'auto'
  const vaeChoices =
    vaeMode === 'int8'
      ? [vaeInt8]
      : vaeMode === 'fp16'
        ? [vaeFp16]
        : model === int4
          ? [vaeInt8, vaeFp16]
          : [vaeFp16]

  const attach = !preset && model !== fusion && p.turbo !== false
  const parts: Part[] = []

  async function find(
    key: string,
    dir: string,
    names: string[],
    search = roots,
    optional = false,
  ) {
    let name = names[0]
    let file = ''
    let issue = '缺少文件'
    searchLoop: for (const folder of search) {
      for (const choice of names) {
        const candidate = join(folder, dir, choice)
        if (!(await api.fs.exists(candidate))) continue
        const st = await api.fs.stat(candidate)
        name = choice
        file = candidate
        const want = catalog.find(a => a.name === name)?.size
        issue = st.is_dir || !st.size || (want && st.size !== want) ? '文件大小异常' : ''
        break searchLoop
      }
    }
    const asset = catalog.find(a => a.name === name)
    parts.push({ key, dir, name, file, issue, optional, asset })
    return file || join(search[0], dir, name)
  }

  const home = engineHome(root, p)
  const binary = await locateEngine(home, api)
  const engine = binary?.exe || join(home, 'bin', 'tela.exe')
  const dir = binary?.dir || join(home, 'bin')
  const tools = [
    ...new Set([
      ...(p.mediaRoot ? [String(p.mediaRoot), join(String(p.mediaRoot), 'bin')] : []),
      dir,
      join(home, 'ffmpeg', 'bin'),
      home,
      join(root, 'bin'),
      join(root, 'ffmpeg', 'bin'),
    ]),
  ]
  const ff = await fileAt(api, tools, 'ffmpeg.exe')
  const probe = await fileAt(api, tools, 'ffprobe.exe')

  for (const [key, name, file] of [
    ['Tela 引擎', 'tela.exe', binary?.exe || ''],
    [
      'Tela 运行库',
      'tela.dll',
      binary && !binary.missing.includes('tela.dll') ? join(dir, 'tela.dll') : '',
    ],
    ['FFmpeg', 'ffmpeg.exe', ff],
    ['FFprobe', 'ffprobe.exe', probe],
  ]) {
    parts.push({ key, name, dir, file, issue: file ? '' : '缺少文件', optional: false })
  }

  await find('主模型', 'diffusion_models', [model])
  await find('文本编码器', 'text_encoders', encoders)
  const encoder = parts[parts.length - 1].name
  const textQuant: 'nvfp4a8' | 'w4a8' | 'int8' =
    encoder === nv ? 'nvfp4a8' : encoder === int4Text ? 'w4a8' : 'int8'

  await find('视频 VAE', 'vae', vaeChoices)
  const videoVae = parts[parts.length - 1].name

  await find('音频 VAE', 'vae', ['minimax_h3_audio_vae_fp32.safetensors'])
  if (attach) await find('Turbo LoRA', 'loras', [turbo])
  if (customLora) await find('外挂 LoRA', 'loras', [customLora])
  if (preset) {
    const presetFile = await fileAt(api, [join(home, 'presets'), join(root, 'presets')], preset + '.txt')
    parts.push({
      key: 'Tela 预设',
      dir: 'presets',
      name: preset + '.txt',
      file: presetFile,
      issue: presetFile ? '' : '缺少预设文件',
      optional: false,
    })
  }
  await find(
    '双阶段放大',
    'latent_upscale_models',
    [bf, up, 'minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors'],
    roots,
    true,
  )
  const scaler = parts[parts.length - 1]

  return {
    parts,
    local,
    extra,
    model,
    attach,
    customLora,
    preset,
    ditQuant,
    encoder,
    textQuant,
    videoVae,
    gpu,
    blackwell,
    scaler: scaler.issue ? '' : scaler.name,
    engine,
    ff,
    probe,
  }
}

export function budget(value: unknown, bytes: number, ram = false) {
  const total = bytes > 1048576 ? Math.round(bytes / 1073741824) : Math.round(bytes / 1024)
  const reserve = ram ? Math.floor((total || 24) / 2) : Math.floor((total || 12) * 0.83)
  return Number(value) || Math.max(ram ? 6 : 3, Math.min(ram ? 48 : 40, reserve))
}

export async function compile(facts: LaunchFacts, api: PluginApi) {
  const root = facts.app.path
  const p = facts.params
  const gpu = facts.host?.gpus?.find(x => x.vendor === 'nvidia')
  const s = await inspect(root, p, api, gpu?.name)
  const vram = budget(p.vram, gpu?.memoryTotal || 0)
  const ram = budget(p.ram, facts.host?.memory?.total || 0, true)
  const videoVaeDecQuant = s.videoVae === vaeInt8 ? 'int8' : 'fp16'

  // minimax_h3_video_vae_int8_convrot includes an FP16 encoder, so keep vae-video-enc=fp16.
  const args = [
    'serve',
    '--listen',
    '127.0.0.1:18766',
    '--work-dir',
    join(root, 'jobs'),
    '--start-free',
    '--offline',
    '--no-preload-codecs',
    '--idle-unload-seconds',
    String(p.idle ?? 120),
    ...(s.preset ? ['--preset', s.preset] : []),
    '--checkpoint',
    s.model,
    '--text-encoder',
    s.encoder,
    '--quant',
    'dit=' + s.ditQuant,
    '--quant',
    'text=' + s.textQuant,
    '--quant',
    'vae-video-enc=fp16',
    '--quant',
    'vae-video-dec=' + videoVaeDecQuant,
  ]

  const loras: string[] = []
  if (s.attach) {
    loras.push(turbo + ':' + String(p.strength ?? 0.75) + ':' + (p.loraMode === 'fold' ? 'fold' : 'branch'))
  }
  if (s.customLora) {
    loras.push(
      s.customLora +
        ':' +
        String(p.customLoraStrength ?? 0.75) +
        ':' +
        (p.customLoraMode === 'fold' ? 'fold' : 'branch'),
    )
  }
  if (loras.length) {
    for (const spec of loras) args.push('--lora', spec)
  } else if (!s.preset) {
    args.push('--lora', 'none')
  }

  if (!s.preset) {
    args.push('--sampler', 'euler', '--shift', '12/3', '--steps', '8', '--spark', p.spark ? 'on' : 'off')
  } else if (p.spark) {
    args.push('--spark', 'on')
  }

  args.push('--vram-budget', vram + 'gb', '--ram-budget', ram + 'gb')

  return {
    cwd: engineHome(root, p),
    command: s.engine,
    args,
    env: {
      TELA_MODELS: s.local,
      COMFYUI_MODELS: s.extra || s.local,
      TELA_CACHE: join(root, 'cache'),
      TELA_FFMPEG: s.ff,
      TELA_FFPROBE: s.probe,
      TELA_OFFLINE: '1',
    },
  }
}

export async function status(api: PluginApi) {
  const client = connect(api.http)
  const h = await client.health()
  if (!h?.ok || !h.ready || !h.abi_version) throw Error('Tela 初始化中，请稍后重试。')
  const m = await client.model()
  if (m.family !== 'h3' || !m.id) throw Error('当前服务未识别为 H3 模型。')
  return { ...h, model: m.id }
}

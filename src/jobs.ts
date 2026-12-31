import type { PluginApi } from '@syncshio/kano-plugin-sdk'
import { describe, join, isSafeFile } from './engine'
import { loadCharacter } from './characters'
import { connect } from './kano-native'
import { dimensions, samplers } from './flow'

export type JobState = 'pending' | 'active' | 'done' | 'failed' | 'cancelled'
export type AudioMode = 'generate' | 'forced' | 'none'

export function normalizeAudio(v?: boolean | AudioMode): AudioMode {
  if (v === 'forced' || v === 'none' || v === 'generate') return v
  return v === false ? 'none' : 'generate'
}

export interface Input {
  prompt: string
  promptNeg?: string
  seed: number
  size: string
  frames: number
  model: string
  audio: boolean | AudioMode
  scaler: string
  picture?: string
  pictures?: string[]
  videos?: string[]
  refmods?: string[]
  characterIds?: string[]
  steps?: number
  cfg?: number
  sampler?: string
  shift?: string
  lora?: string
  loras?: string[]
  clearStartupLora?: boolean
  motionMimic?: boolean
  label?: string
  project?: string
}

export interface PendingMeta {
  prompt: string
  promptNeg?: string
  seed: number
  size: string
  frames: number
  model: string
  audio: AudioMode
  scaler: string
  steps?: number
  cfg?: number
  sampler?: string
  shift?: string
  lora?: string
  loras?: string[]
  clearStartupLora?: boolean
  motionMimic?: boolean
  refmods?: string[]
  characterIds?: string[]
  label?: string
  project?: string
  refCount: number
  videoCount?: number
}

export interface Job {
  id: string
  date: number
  seed: number
  size: string
  frames: number
  model: string
  state: JobState
  progress: number
  note?: string
  elapsed?: number
  previewSeq?: number
  phase?: string
  label?: string
  project?: string
  file?: string
  prompt?: string
  promptNeg?: string
  audio?: boolean | AudioMode
  dual?: boolean
  steps?: number
  cfg?: number
  sampler?: string
  shift?: string
  lora?: string
  loras?: string[]
  clearStartupLora?: boolean
  motionMimic?: boolean
  refmods?: string[]
  characterIds?: string[]
  refCount?: number
  videoCount?: number
  pending?: PendingMeta
}

export interface BatchItem {
  label?: string
  prompt: string
  size?: string
  frames?: number
  seed?: number
  promptNeg?: string
  project?: string
}

export function safeTag(label?: string) {
  const clean = String(label || '')
    .trim()
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_')
    .replace(/^[_.\s]+|[.\s]+$/g, '')
    .slice(0, 40)
  if (!clean || /^(?:con|prn|nul|aux|com\d|lpt\d)(?:\.|$)/i.test(clean)) return ''
  return clean
}

export function archiveName(id: string, label?: string) {
  const tag = safeTag(label)
  return tag ? tag + '-' + id + '.mp4' : id + '.mp4'
}

export function archiveRelPath(id: string, label?: string, project?: string) {
  const proj = safeTag(project)
  const name = archiveName(id, label)
  return proj ? proj + '/' + name : name
}

export function normalizeRefs(i: Pick<Input, 'picture' | 'pictures'>) {
  const list = (
    Array.isArray(i.pictures) && i.pictures.length
      ? i.pictures
      : i.picture
        ? [i.picture]
        : []
  )
    .map(x => String(x || '').trim())
    .filter(Boolean)
  if (list.length > 9) throw Error('单条任务最多支持 9 张参考图。')
  return list
}

export function normalizeVideos(raw?: readonly string[]) {
  if (!Array.isArray(raw) || !raw.length) return []
  const list = raw.map(x => String(x || '').trim()).filter(Boolean)
  if (list.length > 3) throw Error('单条任务最多支持 3 段参考视频。')
  return list
}

export function normalizeRefmods(raw?: readonly string[]) {
  if (!Array.isArray(raw) || !raw.length) return []
  const out: string[] = []
  for (const spec of raw) {
    const v = String(spec || '').trim()
    if (!v) continue
    const namePart = v.split(':')[0].trim()
    if (
      !namePart ||
      namePart.length > 220 ||
      /[\\/:*?"<>|\x00-\x1f]/.test(namePart) ||
      namePart === '.' ||
      namePart === '..' ||
      namePart.includes('..')
    ) {
      throw Error('RefMod 名称无效：' + namePart)
    }
    if (namePart.toLowerCase().endsWith('.safetensors') && !isSafeFile(namePart)) {
      throw Error('RefMod 文件名无效：' + namePart)
    }
    out.push(v)
  }
  return out
}

export function normalizeLoras(loras?: readonly string[], single?: string) {
  const merged = [...(Array.isArray(loras) ? loras : []), ...(single ? [single] : [])]
    .map(x => String(x || '').trim())
    .filter(x => x && x.toLowerCase() !== 'none')
  if (merged.length > 6) throw Error('单次任务最多叠加 6 个 LoRA。')
  for (const spec of merged) {
    const filePart = spec.split(':')[0]
    if (!isSafeFile(filePart)) throw Error('任务 LoRA 文件名无效：' + filePart)
  }
  return merged
}

export function payload(i: Input) {
  if (!i.prompt.trim() || i.prompt.length > 12000) {
    throw Error('请输入 1 至 12000 字的提示词。')
  }
  const refs = normalizeRefs(i)
  const videos = normalizeVideos(i.videos)
  const refmods = normalizeRefmods(i.refmods)
  const loras = normalizeLoras(i.loras, i.lora)

  for (const m of i.prompt.matchAll(/<Picture\s+(\d+)>/gi)) {
    const idx = Number(m[1])
    if (!refs.length && !refmods.length) throw Error('请添加参考图或删除图片标签。')
    if (refs.length && (idx < 1 || idx > refs.length)) {
      throw Error('提示词引用了 <Picture ' + idx + '>，但当前仅添加了 ' + refs.length + ' 张参考图。')
    }
  }
  for (const m of i.prompt.matchAll(/<Video\s+(\d+)>/gi)) {
    const idx = Number(m[1])
    if (!videos.length) throw Error('提示词引用了 <Video ' + idx + '>，但当前仅添加了 0 段参考视频。')
    if (idx < 1 || idx > videos.length) {
      throw Error('提示词引用了 <Video ' + idx + '>，但当前仅添加了 ' + videos.length + ' 段参考视频。')
    }
  }

  if (!Number.isInteger(i.frames) || i.frames < 5 || i.frames > 719 || (i.frames - 5) % 17) {
    throw Error('帧数需为 5 + 17 × n，例如 73、124、175。')
  }
  if (!Number.isInteger(i.seed) || i.seed < 0 || i.seed > 4294967295) {
    throw Error('种子需为 0 至 4294967295 的整数。')
  }
  const steps = i.steps === undefined ? 8 : Number(i.steps)
  if (!Number.isInteger(steps) || steps < 1 || steps > 60) {
    throw Error('步数需为 1 至 60 的整数。')
  }
  const cfg = i.cfg === undefined ? 1 : Number(i.cfg)
  if (!Number.isFinite(cfg) || cfg < 0 || cfg > 20) {
    throw Error('CFG 需在 0 至 20 之间。')
  }
  if (cfg > 1 && !i.promptNeg?.trim()) {
    throw Error('CFG 大于 1 时必须填写负向提示词（Tela 0.6.3 要求）。')
  }
  const sampler = String(i.sampler || 'euler').trim()
  if (!(samplers as readonly string[]).includes(sampler)) {
    throw Error('不支持的采样器：' + sampler)
  }
  const shift = String(i.shift || '12/3').trim()
  if (!/^\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?$/.test(shift)) {
    throw Error('Shift 格式应为数字或 a/b（如 12/3）。')
  }

  // Official Tela 0.6.3 HTTP contract: lora, refmod, and prompt-neg belong inside options[].
  const options: string[] = []
  if (i.clearStartupLora) options.push('lora=none')
  for (const spec of loras) options.push('lora=' + spec)
  for (const spec of refmods) options.push('refmod=' + spec)
  if (i.promptNeg?.trim()) options.push('prompt-neg=' + i.promptNeg.trim().slice(0, 4000))

  const lo = i.size.startsWith('640x') || i.size.startsWith('704x') ? '544x960' : '960x544'
  const combined = [...refs, ...videos]
  const mediaField =
    videos.length > 0
      ? { refs: combined }
      : refs.length === 1
        ? { input_reference: refs[0] }
        : refs.length > 1
          ? { refs }
          : {}
  const optField = options.length ? { options } : {}

  return {
    prompt: i.prompt.trim(),
    seed: i.seed,
    size: i.scaler ? lo : i.size,
    frames: i.frames,
    steps,
    cfg,
    sampler,
    shift,
    model: i.model,
    audio: normalizeAudio(i.audio),
    'step-cache': 'off',
    crf: 16,
    'pix-fmt': 'yuv420p',
    preview: 'linear',
    ...mediaField,
    ...optField,
    ...(i.scaler ? { 'latent-upscaler': i.scaler + ':4+4:size=' + i.size } : {}),
  }
}

export function parseBatchText(text: string): BatchItem[] {
  const raw = text.replace(/^\uFEFF/, '').trim()
  if (!raw) return []
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const data = JSON.parse(raw)
    const arr = Array.isArray(data) ? data : [data]
    const items: BatchItem[] = []
    for (const row of arr) {
      if (!row || typeof row !== 'object') continue
      const r = row as Record<string, unknown>
      const prompt = String(r.prompt || '').trim()
      if (!prompt) continue
      const item: BatchItem = { prompt }
      if (typeof r.label === 'string') item.label = r.label.trim()
      else if (typeof r.name === 'string') item.label = r.name.trim()
      if (typeof r.project === 'string' && r.project.trim()) item.project = r.project.trim()
      if (typeof r.size === 'string' && dimensions.includes(r.size)) item.size = r.size
      if (Number.isInteger(r.frames)) item.frames = Number(r.frames)
      if (Number.isInteger(r.seed)) item.seed = Number(r.seed)
      if (typeof r.promptNeg === 'string') item.promptNeg = r.promptNeg
      items.push(item)
    }
    return items
  }
  const items: BatchItem[] = []
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const bar = t.indexOf('|')
    if (bar > 0 && bar <= 36) {
      const label = t.slice(0, bar).trim()
      const prompt = t.slice(bar + 1).trim()
      if (prompt) {
        items.push({ label, prompt })
        continue
      }
    }
    items.push({ prompt: t })
  }
  return items
}

const key = (id: string) => 'studio-jobs-v1-' + id
const validVid = (v: string) => /^vid_\d{8,}_[a-f0-9]{8}$/i.test(v)
const validPending = (v: string) => /^q_\d{8,}_[a-z0-9]{4,12}$/i.test(v)
const valid = (v: string) => validVid(v) || validPending(v)
const mediaStore = new Map<string, { refs: string[]; videos: string[] }>()
const pausedApps = new Set<string>()
let seqCounter = 0

const makePendingId = () =>
  'q_' + Date.now() + '_' + (++seqCounter).toString(36) + Math.random().toString(36).slice(2, 6)

export function isPaused(appId: string) {
  return pausedApps.has(appId)
}

export function setPaused(appId: string, paused: boolean) {
  if (paused) pausedApps.add(appId)
  else pausedApps.delete(appId)
}

export async function archivedClip(api: PluginApi, root: string, id: string) {
  if (!validVid(id)) return ''
  if (await api.fs.exists(join(root, 'jobs', id + '.mp4'))) return ''
  const outDir = join(root, 'output')
  const direct = join(outDir, id + '.mp4')
  if (await api.fs.exists(direct)) return direct
  try {
    if (typeof api.fs.listDir === 'function') {
      const suffix = '-' + id + '.mp4'
      const entries = await api.fs.listDir(outDir)
      const hit = entries.find(e => !e.is_dir && e.name.toLowerCase().endsWith(suffix.toLowerCase()))
      if (hit) return join(outDir, hit.name)
      for (const sub of entries.filter(e => e.is_dir)) {
        const subDir = join(outDir, sub.name)
        try {
          const subEntries = await api.fs.listDir(subDir)
          const subHit = subEntries.find(
            e =>
              !e.is_dir &&
              (e.name.toLowerCase() === id.toLowerCase() + '.mp4' ||
                e.name.toLowerCase().endsWith(suffix.toLowerCase())),
          )
          if (subHit) return join(subDir, subHit.name)
        } catch {}
      }
    }
  } catch {}
  return ''
}

export async function list(api: PluginApi, appId: string) {
  return ((await api.storage.get<Job[]>(key(appId))) || []).filter(j => valid(j.id))
}

const locks = new Map<string, Promise<unknown>>()
function locked<T>(id: string, fn: () => Promise<T>) {
  const run = (locks.get(id) || Promise.resolve()).catch(() => null).then(fn)
  locks.set(id, run)
  return run
}

function trimJobs(jobs: Job[], limit = 80) {
  const live = jobs.filter(j => j.state === 'active' || j.state === 'pending')
  const hist = jobs.filter(j => j.state !== 'active' && j.state !== 'pending')
  return [...live, ...hist.slice(0, Math.max(20, limit - live.length))].sort((a, b) => b.date - a.date)
}

async function restoreCharRefs(api: PluginApi, root: string, ids: string[]) {
  const imgs: string[] = []
  for (const cid of ids) {
    const c = await loadCharacter(api, root, cid)
    if (c?.images?.length) imgs.push(...c.images)
  }
  return imgs.slice(0, 9)
}

async function tryDispatch(api: PluginApi, appId: string, jobs: Job[], root = '') {
  if (pausedApps.has(appId)) return false
  if (jobs.some(j => j.state === 'active')) return false
  const pendingList = jobs.filter(j => j.state === 'pending').sort((a, b) => a.date - b.date)
  let changed = false

  for (const next of pendingList) {
    const oldId = next.id
    const meta = next.pending
    if (!meta) {
      next.state = 'failed'
      next.note = '待发任务缺少参数，无法派发。'
      mediaStore.delete(oldId)
      changed = true
      continue
    }
    const cached = mediaStore.get(oldId)
    let refs = cached?.refs || []
    const videos = cached?.videos || []
    const needVids = meta.videoCount || 0
    if (needVids > 0 && videos.length !== needVids) {
      next.state = 'failed'
      next.note = '应用已重启，待发队列中的参考视频需重新提交。'
      delete next.pending
      mediaStore.delete(oldId)
      changed = true
      continue
    }
    if (meta.refCount > 0 && refs.length !== meta.refCount && root && meta.characterIds?.length) {
      const recovered = await restoreCharRefs(api, root, meta.characterIds)
      if (recovered.length >= meta.refCount) refs = recovered.slice(0, meta.refCount)
    }
    if (meta.refCount > 0 && refs.length !== meta.refCount) {
      next.state = 'failed'
      next.note = '应用已重启，待发队列中的参考图需重新提交。'
      delete next.pending
      mediaStore.delete(oldId)
      changed = true
      continue
    }
    try {
      const body = payload({ ...meta, pictures: refs, videos })
      const b = await connect(api.http).createVideo(body)
      if (!validVid(b.id)) throw Error('Tela 返回了无法识别的任务 ID')
      next.id = b.id
      next.state = 'active'
      next.phase = 'queued'
      next.progress = 0
      next.date = Date.now()
      delete next.pending
      mediaStore.delete(oldId)
      return true
    } catch (e) {
      next.state = 'failed'
      next.note = describe(e).slice(0, 400)
      delete next.pending
      mediaStore.delete(oldId)
      api.ui.toast.warning('队列任务提交失败', next.label ? next.label + '：' + next.note : next.note)
      changed = true
    }
  }
  return changed
}

export function enqueue(
  api: PluginApi,
  appId: string,
  inputs: Input[],
  autoDispatch = true,
  root = '',
) {
  return locked(appId, async () => {
    if (!inputs.length) return []
    const prepared = inputs.map((i, idx) => {
      const refs = normalizeRefs(i)
      const videos = normalizeVideos(i.videos)
      const refmods = normalizeRefmods(i.refmods)
      const loras = normalizeLoras(i.loras, i.lora)
      const audio = normalizeAudio(i.audio)
      payload({ ...i, pictures: refs, videos, refmods, loras, audio })
      const id = makePendingId()
      const tag = safeTag(i.label)
      const proj = safeTag(i.project)
      const meta: PendingMeta = {
        prompt: i.prompt.trim(),
        promptNeg: i.promptNeg?.trim() || undefined,
        seed: i.seed,
        size: i.size,
        frames: i.frames,
        model: i.model,
        audio,
        scaler: i.scaler,
        steps: i.steps,
        cfg: i.cfg,
        sampler: i.sampler,
        shift: i.shift,
        loras: loras.length ? loras : undefined,
        clearStartupLora: i.clearStartupLora || undefined,
        motionMimic: i.motionMimic || undefined,
        refmods: refmods.length ? refmods : undefined,
        characterIds: i.characterIds?.length ? [...i.characterIds] : undefined,
        label: tag || undefined,
        project: proj || undefined,
        refCount: refs.length,
        videoCount: videos.length || undefined,
      }
      const job: Job = {
        id,
        date: Date.now() + idx,
        size: i.size,
        seed: i.seed,
        model: i.model,
        frames: i.frames,
        state: 'pending',
        progress: 0,
        label: tag || undefined,
        project: proj || undefined,
        prompt: i.prompt.trim().slice(0, 4000),
        promptNeg: meta.promptNeg,
        audio,
        dual: !!i.scaler,
        steps: i.steps,
        cfg: i.cfg,
        sampler: i.sampler,
        shift: i.shift,
        loras: meta.loras,
        clearStartupLora: meta.clearStartupLora,
        motionMimic: meta.motionMimic,
        refmods: meta.refmods,
        characterIds: meta.characterIds,
        refCount: refs.length,
        videoCount: videos.length || undefined,
        pending: meta,
      }
      return { job, refs, videos }
    })

    for (const p of prepared) {
      if (p.refs.length || p.videos.length) {
        mediaStore.set(p.job.id, { refs: p.refs, videos: p.videos })
      }
    }
    const existing = await list(api, appId)
    const jobs = trimJobs([...prepared.map(p => p.job).reverse(), ...existing])
    if (autoDispatch) await tryDispatch(api, appId, jobs, root)
    await api.storage.set(key(appId), jobs)
    return jobs
  })
}

export function submit(api: PluginApi, id: string, i: Input) {
  return locked(id, async () => {
    const refs = normalizeRefs(i)
    const videos = normalizeVideos(i.videos)
    const refmods = normalizeRefmods(i.refmods)
    const loras = normalizeLoras(i.loras, i.lora)
    const audio = normalizeAudio(i.audio)
    const body = payload({ ...i, pictures: refs, videos, refmods, loras, audio })
    const jobs = await list(api, id)
    const tag = safeTag(i.label)
    const proj = safeTag(i.project)

    if (jobs.some(j => j.state === 'active')) {
      const pid = makePendingId()
      const meta: PendingMeta = {
        prompt: i.prompt.trim(),
        promptNeg: i.promptNeg?.trim() || undefined,
        seed: i.seed,
        size: i.size,
        frames: i.frames,
        model: i.model,
        audio,
        scaler: i.scaler,
        steps: i.steps,
        cfg: i.cfg,
        sampler: i.sampler,
        shift: i.shift,
        loras: loras.length ? loras : undefined,
        clearStartupLora: i.clearStartupLora || undefined,
        motionMimic: i.motionMimic || undefined,
        refmods: refmods.length ? refmods : undefined,
        characterIds: i.characterIds?.length ? [...i.characterIds] : undefined,
        label: tag || undefined,
        project: proj || undefined,
        refCount: refs.length,
        videoCount: videos.length || undefined,
      }
      const item: Job = {
        id: pid,
        date: Date.now(),
        size: i.size,
        seed: i.seed,
        model: i.model,
        frames: i.frames,
        state: 'pending',
        progress: 0,
        label: tag || undefined,
        project: proj || undefined,
        prompt: i.prompt.trim().slice(0, 4000),
        promptNeg: meta.promptNeg,
        audio,
        dual: !!i.scaler,
        steps: i.steps,
        cfg: i.cfg,
        sampler: i.sampler,
        shift: i.shift,
        loras: meta.loras,
        clearStartupLora: meta.clearStartupLora,
        motionMimic: meta.motionMimic,
        refmods: meta.refmods,
        characterIds: meta.characterIds,
        refCount: refs.length,
        videoCount: videos.length || undefined,
        pending: meta,
      }
      if (refs.length || videos.length) mediaStore.set(pid, { refs, videos })
      await api.storage.set(key(id), trimJobs([item, ...jobs]))
      return item
    }

    const b = await connect(api.http).createVideo(body)
    if (!validVid(b.id)) throw Error('Tela 返回了无法识别的任务 ID')
    const item: Job = {
      id: b.id,
      date: Date.now(),
      size: i.size,
      seed: i.seed,
      model: i.model,
      frames: i.frames,
      state: 'active',
      progress: 0,
      phase: 'queued',
      label: tag || undefined,
      project: proj || undefined,
      prompt: i.prompt.trim().slice(0, 4000),
      promptNeg: i.promptNeg?.trim() || undefined,
      audio,
      dual: !!i.scaler,
      steps: i.steps,
      cfg: i.cfg,
      sampler: i.sampler,
      shift: i.shift,
      loras: loras.length ? loras : undefined,
      clearStartupLora: i.clearStartupLora || undefined,
      motionMimic: i.motionMimic || undefined,
      refmods: refmods.length ? refmods : undefined,
      characterIds: i.characterIds?.length ? [...i.characterIds] : undefined,
      refCount: refs.length,
      videoCount: videos.length || undefined,
    }
    await api.storage.set(key(id), trimJobs([item, ...jobs]))
    return item
  })
}

export function tick(api: PluginApi, appId: string, root: string) {
  return locked(appId, async () => {
    const jobs = await list(api, appId)
    const item = jobs.find(x => x.state === 'active')
    let changed = false

    if (item) {
      const rel = item.file || archiveRelPath(item.id, item.label, item.project)
      const out = join(root, 'output', rel)
      const src = join(root, 'jobs', item.id + '.mp4')
      const r = await connect(api.http).raw('video', { id: item.id, timeout: 6 })
      if (r.status_code === 404 && !(await api.fs.exists(out))) {
        item.state = 'failed'
        item.phase = 'failed'
        item.note = '服务已重启或任务过期，请检查 jobs 目录。'
        changed = true
      } else {
        const b = typeof r.body === 'string' && r.status_code === 200 ? JSON.parse(r.body) : {}
        if (b.status === 'completed' || (await api.fs.exists(out))) {
          if (!(await api.fs.exists(out))) {
            if (!(await api.fs.exists(src))) {
              throw Error('视频已完成但文件未找到，请检查当前服务的工作目录。')
            }
            const proj = safeTag(item.project)
            if (proj) {
              const pDir = join(root, 'output', proj)
              if (!(await api.fs.exists(pDir))) await api.fs.mkdir(pDir)
            }
            try {
              await api.fs.rename(src, out)
            } catch (e) {
              throw Error('成片暂存于 jobs，移动失败。' + describe(e))
            }
          }
          item.state = 'done'
          item.phase = 'completed'
          item.progress = 100
          item.file = rel
          item.elapsed = Math.round((Date.now() - item.date) / 1000)
          changed = true
          api.ui.toast.success('Tela 成片已保存', rel)
        } else if (b.status === 'failed' || b.status === 'cancelled' || b.status === 'canceled') {
          item.state = 'failed'
          item.phase = 'failed'
          item.note = String(b.error?.message || '任务已结束').slice(0, 400)
          changed = true
        } else if (r.status_code !== 200) {
          throw Error('查询任务失败 ' + r.status_code)
        } else {
          const seq = b.preview_available ? Number(b.preview_seq || 1) : 0
          if (item.progress !== Number(b.progress || 0) || item.previewSeq !== seq || item.phase !== b.status) {
            item.progress = Number(b.progress || 0)
            item.previewSeq = seq
            item.phase = b.status
            changed = true
          }
        }
      }
    }

    if (!jobs.some(x => x.state === 'active') && jobs.some(x => x.state === 'pending')) {
      if (await tryDispatch(api, appId, jobs, root)) changed = true
    }
    if (changed) await api.storage.set(key(appId), jobs)
    return jobs
  })
}

export async function cancelQueued(api: PluginApi, appId: string, jobId: string) {
  return locked(appId, async () => {
    const jobs = await list(api, appId)
    const item = jobs.find(j => j.id === jobId && (j.state === 'active' || j.state === 'pending'))
    if (!item) return jobs
    if (item.state === 'pending') {
      item.state = 'cancelled'
      item.phase = 'cancelled'
      item.note = '已移出待发队列'
      delete item.pending
      mediaStore.delete(item.id)
      await api.storage.set(key(appId), jobs)
      return jobs
    }
    const client = connect(api.http)
    if ((await client.video(jobId)).status !== 'queued') {
      throw Error('任务已经离开队列，未执行删除。')
    }
    await client.deleteVideo(jobId)
    item.state = 'cancelled'
    item.phase = 'cancelled'
    item.note = '已取消排队'
    await api.storage.set(key(appId), jobs)
    return jobs
  })
}

export function clearHistory(api: PluginApi, appId: string) {
  return locked(appId, async () => {
    const jobs = (await list(api, appId)).filter(j => j.state === 'active' || j.state === 'pending')
    await api.storage.set(key(appId), jobs)
    return jobs
  })
}

export function monitor(api: PluginApi) {
  let busy = false
  const handle = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      for (const a of api.apps?.list() || []) {
        if (a.pluginId === 'tela-h3' && a.status === 'running') {
          await tick(api, a.id, a.path)
        }
      }
    } catch (e) {
      api.logger?.warn('Tela 任务状态', describe(e))
    } finally {
      busy = false
    }
  }, 3000)
  api.onDispose(() => clearInterval(handle))
}

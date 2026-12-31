import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRenderer, nextTick } from 'vue'
import plugin from '../dist/entry.js'

globalThis.Document ??= class {}
globalThis.ShadowRoot ??= class {}

const node = tag => ({
  tag,
  props: {},
  children: [],
  text: '',
  value: '',
  checked: false,
  options: [],
  style: {},
  addEventListener() {},
  removeEventListener() {},
  setAttribute() {},
  removeAttribute() {},
  getRootNode() {
    return { activeElement: null }
  },
})

const renderer = createRenderer({
  createElement: node,
  createText: t => ({ ...node('#text'), text: t }),
  createComment: () => node('#comment'),
  patchProp(n, k, prev, value) {
    n.props[k] = value
    if (k === 'value') n.value = value
  },
  insert(n, p, anchor) {
    n.parent = p
    p.children.splice(anchor ? p.children.indexOf(anchor) : p.children.length, 0, n)
  },
  remove(n) {
    if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1)
  },
  setText(n, t) {
    n.text = t
  },
  setElementText(n, t) {
    n.text = t
    n.children = []
  },
  parentNode: n => n.parent,
  nextSibling: n => n.parent?.children[n.parent.children.indexOf(n) + 1],
  insertStaticContent(t, p) {
    const n = node('html')
    n.text = t
    p.children.push(n)
    n.parent = p
    return [n, n]
  },
})

const flat = n => [n, ...n.children.flatMap(flat)]
const text = n => flat(n).map(x => x.text).join(' ')
const settle = async (ms = 25) => {
  await new Promise(r => setTimeout(r, ms))
  await nextTick()
}

// 1. Official INT4 lightweight preset compile & startOptions ordering
{
  const root = 'C:\\MockTela'
  const strategy = plugin.app.launchProvider.strategy
  const cpOpts = plugin.app.launchProvider.params.find(x => x.id === 'checkpoint').options
  assert.equal(cpOpts.length, 4, 'Checkpoint options should have 3 legacy + 1 official INT4')
  assert.equal(cpOpts[1].value, 'FeiHou_MiniMax-H3_Remix_v0.6_int8_convrot_v2.safetensors')
  assert.equal(cpOpts[3].value, 'minimax-h3-ref2va-int4.safetensors')
  assert(plugin.app.launchProvider.startOptions.some(o => o.id === 'int4-once'))

  const files = new Map()
  const add = (rel, size = 1024) => files.set(root + '\\' + rel, size)
  for (const p of ['bin\\tela.exe', 'bin\\tela.dll', 'bin\\ffmpeg.exe', 'bin\\ffprobe.exe']) add(p)
  add('models\\diffusion_models\\minimax-h3-ref2va-int4.safetensors', 11773627872)
  add('models\\text_encoders\\qwen3vl_32b_minimax_h3_int4.safetensors', 14725124160)
  add('models\\vae\\minimax_h3_video_vae_int8_convrot.safetensors', 2811065184)
  add('models\\vae\\minimax_h3_audio_vae_fp32.safetensors', 605254808)
  add('models\\loras\\minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors', 1956193000)

  const params = {
    ...plugin.recipes[0].install.result.params,
    checkpoint: 'minimax-h3-ref2va-int4.safetensors',
    encoder: 'w4a8',
    vaeMode: 'auto',
  }
  const host = { gpus: [{ vendor: 'nvidia', name: 'RTX 4070', memoryTotal: 12 * 2 ** 30 }], memory: { total: 32 * 2 ** 30 } }
  const app = { id: 'int4app', path: root, pluginId: 'tela-h3', params }
  const api = {
    system: { getSnapshot: () => host },
    services: { list: () => [] },
    launch: { checkHttpPort: async () => [] },
    fs: {
      exists: async p => files.has(p),
      stat: async p => ({ size: files.get(p), is_dir: false }),
      mkdir: async () => {},
      isDir: async () => false,
      listDir: async () => [],
    },
  }

  const errs = (await strategy.preflight({ app, host, params }, api)).filter(x => x.severity === 'error')
  assert.deepEqual(errs, [], 'Official INT4 stack should pass preflight cleanly')
  const plan = await strategy.compile({ app, host, params }, api)
  assert(plan.args.includes('dit=w4a8'), 'INT4 DiT must compile with dit=w4a8')
  assert(plan.args.includes('text=w4a8'), 'INT4 text encoder must compile with text=w4a8')
  assert(plan.args.includes('vae-video-enc=fp16'), 'INT8 convrot video VAE keeps fp16 encoder')
  assert(plan.args.includes('vae-video-dec=int8'), 'INT4 preset auto-selects vae-video-dec=int8')
}

// 2. Setup.vue VRAM tier switch + HF mirror toggle + hf-mirror enqueue URL
{
  const root = 'C:\\MockTela'
  const files = new Map()
  for (const p of ['bin\\tela.exe', 'bin\\tela.dll', 'bin\\ffmpeg.exe', 'bin\\ffprobe.exe']) {
    files.set(root + '\\' + p, 1024)
  }
  const enqueued = []
  const confirms = []
  const params = { ...plugin.recipes[0].install.result.params }
  const appInst = { id: 'setup26', path: root, pluginId: 'tela-h3', status: 'stopped', params }
  const host = { gpus: [{ vendor: 'nvidia', name: 'RTX 4060 Ti', memoryTotal: 8 * 2 ** 30 }], memory: { total: 32 * 2 ** 30 } }
  const api = {
    app: {
      id: appInst.id,
      getInstance: () => appInst,
      getParams: () => appInst.params,
      setParam: async (k, v) => {
        appInst.params[k] = v
      },
      switchTab: () => {},
    },
    system: { getSnapshot: () => host },
    services: { list: () => [] },
    downloads: {
      list: () => [],
      observe: () => ({ dispose() {} }),
      enqueue: async item => {
        enqueued.push(item)
      },
    },
    fs: {
      exists: async p => files.has(p),
      mkdir: async () => {},
      stat: async p => ({ size: files.get(p) || 0, is_dir: false }),
      isDir: async () => false,
      listDir: async () => [],
    },
    shell: { openFolder: async () => {} },
    ui: {
      openPage: async () => {},
      openDirectory: async () => null,
      confirm: async opts => {
        confirms.push(opts)
        return true
      },
    },
  }

  const setupTab = plugin.app.tabs.find(t => t.id === 'environment')
  const tree = node('root')
  const mounted = renderer.createApp(setupTab.component, { api, app: appInst })
  mounted.mount(tree)
  await settle(40)

  const int4Btn = flat(tree).find(n => n.tag === 'button' && text(n).includes('8~12 GB 官方 INT4 轻量档'))
  assert(int4Btn, 'VRAM tier quick-switch button for INT4 not found')
  await int4Btn.props.onClick({})
  await settle()
  assert.equal(params.checkpoint, 'minimax-h3-ref2va-int4.safetensors')
  assert.equal(params.encoder, 'w4a8')
  assert.equal(params.vaeMode, 'int8')

  const mirrorSel = flat(tree).find(n => n.tag === 'select' && n.props['aria-label'] === '模型下载源')
  assert(mirrorSel, 'Download mirror select not found')
  await mirrorSel.props.onChange({ target: { value: 'hf-mirror' } })
  await settle()
  assert.equal(params.downloadMirror, 'hf-mirror')

  const fetchBtn = flat(tree).find(n => n.tag === 'button' && text(n).includes('补齐可下载模型'))
  assert(fetchBtn && !fetchBtn.props.disabled, 'Fetch missing button should be enabled')
  await fetchBtn.props.onClick({})
  await settle()

  assert.equal(confirms.length, 1)
  assert(confirms[0].message.includes('hf-mirror.com'), 'Confirm dialog should display mirror host')
  assert(enqueued.length >= 4, 'Should enqueue INT4 DiT, encoder, video VAE, audio VAE (and turbo/upscaler)')
  assert(enqueued.every(item => item.url.startsWith('https://hf-mirror.com/')), 'All HF URLs must be rewritten to hf-mirror.com')
  assert(enqueued.some(item => item.filename === 'minimax-h3-ref2va-int4.safetensors'))
  assert(enqueued.some(item => item.filename === 'qwen3vl_32b_minimax_h3_int4.safetensors'))
  assert(enqueued.some(item => item.filename === 'minimax_h3_video_vae_int8_convrot.safetensors'))

  mounted.unmount()
}

// 3. Studio.vue shows running-job stop hint only when active.phase !== 'queued'
{
  const root = 'C:\\MockTela'
  const storage = new Map()
  const activeId = 'vid_20261231_00000099'
  const jobList = [{
    id: activeId,
    date: Date.now(),
    size: '1152x640',
    seed: 42,
    model: 'minimax-h3-ref2va-int4.safetensors',
    frames: 73,
    state: 'active',
    phase: 'in_progress',
    progress: 33,
    prompt: 'test running hint',
  }]
  storage.set('studio-jobs-v1-studio26', jobList)
  let phase = 'in_progress'
  const appInst = {
    id: 'studio26',
    path: root,
    pluginId: 'tela-h3',
    status: 'running',
    params: { ...plugin.recipes[0].install.result.params },
  }
  const host = { gpus: [{ vendor: 'nvidia', name: 'RTX 5060 Ti', memoryTotal: 16 * 2 ** 30 }], memory: { total: 32 * 2 ** 30 } }
  const api = {
    app: { id: appInst.id, getInstance: () => appInst, getParams: () => appInst.params, start: async () => {}, switchTab: () => {}, setParam: async () => {} },
    apps: { list: () => [appInst] },
    system: { getSnapshot: () => host },
    services: { list: () => [] },
    storage: { get: async k => storage.get(k), set: async (k, v) => storage.set(k, structuredClone(v)) },
    fs: {
      exists: async () => false,
      mkdir: async () => {},
      isDir: async () => false,
      stat: async () => ({ size: 0, is_dir: false }),
      listDir: async () => [],
      readFile: async () => '[]',
      mediaFileUrl: p => 'file:///' + p,
    },
    shell: { openFolder: async () => {} },
    ui: { confirm: async () => true, toast: { success() {}, warning() {}, info() {} } },
    http: {
      get: async url => {
        if (url.endsWith('/health')) return { status_code: 200, body: JSON.stringify({ ok: true, ready: true, version: '0.6.3', abi_version: 5, vram_loaded: true, jobs_in_progress: 1, jobs_queued: 0 }) }
        if (url.endsWith('/v1/models/default')) return { status_code: 200, body: JSON.stringify({ id: 'minimax-h3-ref2va-int4.safetensors', family: 'h3' }) }
        if (url.includes(activeId)) return { status_code: 200, body: JSON.stringify({ id: activeId, status: phase, progress: 33 }) }
        return { status_code: 404, body: '{}' }
      },
      postJson: async () => ({ status_code: 500, body: '{}' }),
    },
  }
  const studioTab = plugin.app.tabs.find(t => t.id === 'studio')
  const tree = node('root')
  const mounted = renderer.createApp(studioTab.component, { api, app: appInst })
  mounted.mount(tree)
  await settle(40)
  assert(text(tree).includes('推理进行中引擎不支持单独取消'), 'Stop hint must show while job is running')

  phase = 'queued'
  const refreshBtn = flat(tree).find(n => n.tag === 'button' && text(n).trim() === '刷新')
  await refreshBtn.props.onClick({})
  await settle()
  assert(!text(tree).includes('推理进行中引擎不支持单独取消'), 'Stop hint must hide while job is still queued')
  assert(text(tree).includes('取消排队'), 'Cancel queued button should show while queued')
  mounted.unmount()
}

// 4. Open-source release readiness metadata & repository files check
{
  const cwd = process.cwd()
  const pluginJson = JSON.parse(fs.readFileSync(path.join(cwd, 'plugin.json'), 'utf8'))
  const packageJson = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))
  assert.equal(pluginJson.version, '2.6.0')
  assert.equal(pluginJson.author, 'Lucky0624')
  assert.equal(pluginJson.homepage, 'https://github.com/Lucky0624/kano-plugin-tela-h3')
  assert.equal(pluginJson.license, undefined, 'plugin.json schema disallows license field')
  assert.equal(pluginJson.repository, undefined, 'plugin.json schema disallows repository field')
  assert.equal(packageJson.version, '2.6.0')
  assert.equal(packageJson.license, 'MIT')
  assert(packageJson.repository?.url?.includes('Lucky0624/kano-plugin-tela-h3'))
  assert(packageJson.files.includes('LICENSE'))
  for (const rel of ['LICENSE', 'CHANGELOG.md', 'README.md', '.github/workflows/ci.yml']) {
    assert(fs.existsSync(path.join(cwd, rel)), 'Missing required open-source file: ' + rel)
  }
  const readme = fs.readFileSync(path.join(cwd, 'README.md'), 'utf8')
  assert(!readme.includes('本地测试包'), 'README should reflect open-source release wording')
  assert(readme.includes('hf-mirror.com'))
  assert(readme.includes('INT4'))
}

console.log('PASS v2.6.0: INT4 lightweight preset, HF mirror rewrite & enqueue, running-job stop hint & open-source release metadata')

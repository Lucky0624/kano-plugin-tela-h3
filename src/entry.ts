import './style.css'
import { definePlugin } from '@syncshio/kano-plugin-sdk'
import type { PluginApi, AppPluginApi } from '@syncshio/kano-plugin-sdk'
import {
  labels,
  labelOf,
  main,
  hybrid,
  fusion,
  int4,
  compile,
  inspect,
  ensure,
  status,
  recipe,
  join,
  shared,
  describe,
} from './engine'
import { registerLibrary, models, pendingArgs } from './manager'
import Native from './Native.vue'
import { monitor } from './jobs'
import { nativeService, nativeToken, connect } from './kano-native'
import Studio from './Studio.vue'
import Setup from './Setup.vue'
import Library from './Library.vue'
import { probe, key } from './discovery'

const external = { and: [{ param: 'checkpoint', notEquals: fusion }, { param: 'preset', equals: '' }] }
const tune = { and: [external, { param: 'turbo', equals: true }] }
const hasCustomLora = { param: 'customLora', notEquals: '' }

const num = (id: string, label: string, value: number, min: number, max: number, step = 1) => ({
  id,
  label,
  group: 'main',
  type: 'number' as const,
  min,
  max,
  step,
  integer: step === 1,
  default: value,
})

const library = (api: PluginApi) => api.ui.openPage('engines')
const setup = (api: AppPluginApi) => api.app.switchTab('environment')

export default definePlugin({
  recipes: [recipe],
  pages: [
    {
      id: 'engines',
      label: 'Tela H3 · 引擎管理',
      entry: 'tools',
      icon: 'i-lucide-folder-search',
      component: Library,
    },
  ],
  commands: [
    {
      id: 'install-tela',
      label: '添加或查找本地 Tela',
      keywords: ['tela', '安装', '视频', '下载', '导入', '扫描'],
      icon: 'i-lucide-folder-search',
      run: library,
    },
  ],
  activate(api) {
    api.services.provide(nativeToken, nativeService)
    registerLibrary(api)
    monitor(api)
    const firstRun = setTimeout(async () => {
      try {
        if (api.apps.list().some(a => a.pluginId === 'tela-h3') || (await api.storage.get('library-shown-v21'))) {
          return
        }
        await library(api)
        await api.storage.set('library-shown-v21', true)
      } catch (e) {
        api.ui.toast.warning('未打开引擎管理', '按 Ctrl+K 搜索「添加或查找本地 Tela」。' + describe(e))
      }
    }, 1500)
    api.onDispose(() => clearTimeout(firstRun))
  },
  app: {
    icon: 'i-lucide-video',
    color: '#0d9488',
    identifiers: [
      { type: 'file', pattern: 'bin/tela.exe' },
      { type: 'file', pattern: 'tela.exe' },
    ],
    async detect(path, api) {
      return !!(await probe(path, api).catch(() => null))
    },
    async discoverImport(path, api) {
      const local = await probe(path, api).catch(() => null)
      if (!local) return null
      const params = {
        ...recipe.install!.result.params,
        engineRoot: key(path) === key(local.root) ? '' : local.root,
      }
      return { suggestedName: 'Tela H3', binaryPath: local.exe, initialParams: params }
    },
    async onInstalled({ app, api }) {
      await ensure(app.path, api)
      const scan = await inspect(app.path, app.params, api)
      if (!app.params.sharedRoot && scan.extra) await api.app.setParam('sharedRoot', scan.extra)
      const missing = scan.parts.filter(x => x.issue && !x.optional)
      api.ui.toast.info(
        'Tela H3 · 环境已配置',
        missing.length ? '需要补齐 ' + missing.length + ' 个文件' : '模型已就绪，可进入创作台',
        { action: { label: '查看环境', onClick: () => setup(api) } },
      )
    },
    modelProvider: models,
    tabs: [
      { id: 'studio', label: '创作台', icon: 'i-lucide-clapperboard', order: 5, component: Studio, keepAlive: true },
      { id: 'environment', label: '环境与模型', icon: 'i-lucide-box', order: 25, component: Setup, keepAlive: false },
      { id: 'native', label: '原生与调试', icon: 'i-lucide-sliders-horizontal', order: 45, component: Native, keepAlive: true },
    ],
    launchProvider: {
      entry: { type: 'binary', path: 'bin/tela.exe' },
      dependencies: false,
      persistentParams: [
        'library',
        'sharedRoot',
        'encoder',
        'vaeMode',
        'downloadMirror',
        'engineRoot',
        'mediaRoot',
        'preset',
        'customCheckpoint',
        'customLora',
        'customLoraStrength',
        'customLoraMode',
      ],
      groups: [
        { id: 'main', label: 'H3 服务 · 修改后重启生效', order: 1 },
        { id: 'files', label: '模型目录、量化与下载源', order: 2 },
      ],
      params: [
        {
          id: 'checkpoint',
          group: 'main',
          type: 'select',
          label: 'H3 主模型（可在环境与模型页选择任意目录权重）',
          default: fusion,
          options: Object.entries(labels).map(([value, label]) => ({
            label: value === fusion ? label + ' · 已融合 Turbo' : label,
            value,
          })),
        },
        {
          id: 'customCheckpoint',
          group: 'main',
          type: 'string',
          label: '自定义 H3 权重文件名（留空则使用上方选择）',
          default: '',
        },
        {
          id: 'preset',
          group: 'main',
          type: 'select',
          label: 'Tela 运行预设',
          default: '',
          options: [
            { label: '插件默认 · 8 步 Euler / Shift 12/3', value: '' },
            { label: 'anyflow2-ref2va · 4 步参考图', value: 'anyflow2-ref2va' },
            { label: 'anyflow2-t2va · 4 步纯文字', value: 'anyflow2-t2va' },
            { label: 'viggle-remake · 重制预设', value: 'viggle-remake' },
            { label: 'default · Tela 官方默认', value: 'default' },
          ],
        },
        {
          id: 'turbo',
          showWhen: external,
          group: 'main',
          type: 'boolean',
          label: '外挂 Turbo 8 步 LoRA',
          default: true,
        },
        {
          id: 'loraMode',
          showWhen: tune,
          group: 'main',
          type: 'select',
          label: 'Turbo LoRA 计算方式',
          default: 'branch',
          options: [
            { label: '独立计算 · Branch', value: 'branch' },
            { label: '合并计算 · Fold', value: 'fold' },
          ],
        },
        { ...num('strength', 'Turbo 强度', 0.75, 0, 1.5, 0.05), showWhen: tune },
        {
          id: 'customLora',
          group: 'main',
          type: 'string',
          label: '自定义外挂 LoRA 文件名（留空不挂载）',
          default: '',
        },
        {
          id: 'customLoraMode',
          showWhen: hasCustomLora,
          group: 'main',
          type: 'select',
          label: '自定义 LoRA 计算方式',
          default: 'branch',
          options: [
            { label: '独立计算 · Branch', value: 'branch' },
            { label: '合并计算 · Fold', value: 'fold' },
          ],
        },
        { ...num('customLoraStrength', '自定义 LoRA 强度', 0.75, 0, 2, 0.05), showWhen: hasCustomLora },
        num('vram', '显存预算 GiB · 0 自动', 0, 0, 96),
        num('ram', '内存预算 GiB · 0 自动', 0, 0, 256),
        num('idle', '空闲卸载秒数 · 0 不卸载', 120, 0, 3600),
        {
          id: 'spark',
          group: 'main',
          type: 'boolean',
          label: 'Spark 稀疏注意力（可能影响细节）',
          default: false,
        },
        {
          id: 'engineRoot',
          group: 'files',
          type: 'path',
          pathKind: 'directory',
          label: '本地 Tela 目录 · 留空使用应用自带引擎',
          default: '',
        },
        {
          id: 'mediaRoot',
          group: 'files',
          type: 'path',
          pathKind: 'directory',
          label: 'FFmpeg 目录 · 留空自动查找',
          default: '',
        },
        {
          id: 'library',
          group: 'files',
          type: 'select',
          label: '模型搜索',
          default: 'auto',
          options: [
            { label: '自带目录 + 共享模型', value: 'auto' },
            { label: '仅本应用 models', value: 'local' },
          ],
        },
        {
          id: 'sharedRoot',
          group: 'files',
          type: 'path',
          pathKind: 'directory',
          label: '额外 models 目录 · 留空自动探测',
          default: '',
          showWhen: { param: 'library', notEquals: 'local' },
        },
        {
          id: 'encoder',
          group: 'files',
          type: 'select',
          label: '文本编码器',
          default: 'auto',
          options: [
            { label: '自动 · RTX 50 优先 NVFP4', value: 'auto' },
            { label: 'NVFP4 AWQ · Blackwell', value: 'nvfp4' },
            { label: 'W4A8 INT4 · 轻量省显存', value: 'w4a8' },
            { label: 'INT8 · 兼容模式', value: 'int8' },
          ],
        },
        {
          id: 'vaeMode',
          group: 'files',
          type: 'select',
          label: '视频 VAE',
          default: 'auto',
          options: [
            { label: '自动 · INT4 轻量档优先 INT8', value: 'auto' },
            { label: 'FP16 · 标准画质', value: 'fp16' },
            { label: 'INT8 ConvRot · 轻量省显存', value: 'int8' },
          ],
        },
        {
          id: 'downloadMirror',
          group: 'files',
          type: 'select',
          label: '模型下载源',
          default: 'official',
          options: [
            { label: 'Hugging Face 官方源', value: 'official' },
            { label: 'hf-mirror 国内镜像', value: 'hf-mirror' },
          ],
        },
      ],
      startOptions: [
        { id: 'fusion-once', label: '本次用 TurboFusion 8s · 内置加速', params: { checkpoint: fusion, customCheckpoint: '' } },
        { id: 'feihou-once', label: '本次用 FeiHou Remix', params: { checkpoint: main, customCheckpoint: '' } },
        { id: 'hybrid-once', label: '本次用 Hybrid', params: { checkpoint: hybrid, customCheckpoint: '' } },
        { id: 'int4-once', label: '本次用官方 INT4 轻量档', params: { checkpoint: int4, customCheckpoint: '', encoder: 'w4a8', vaeMode: 'int8' } },
        { id: 'spark-once', label: '本次开启 Spark · 对比用', params: { spark: true } },
      ],
      strategy: {
        async compile(facts, api) {
          const plan = await compile(facts, api)
          const once = pendingArgs(facts.app.id)
          if (!once) return plan
          const env: Record<string, string> = { ...plan.env }
          if (once[0] === 'pull') delete env.TELA_OFFLINE
          const args =
            once[0] === 'serve'
              ? ['serve', '--listen', '127.0.0.1:18766', '--work-dir', join(facts.app.path, 'jobs'), '--start-free', ...once.slice(1)]
              : [...once]
          return { ...plan, env, args }
        },
        async preflight(facts, api) {
          const once = pendingArgs(facts.app.id)
          const checks = once && once[0] !== 'serve' ? [] : await api.launch.checkHttpPort(18766, 'tela-port', '127.0.0.1')
          const gpu = facts.host?.gpus?.find(g => g.vendor === 'nvidia')
          const s = await inspect(facts.app.path, facts.params, api, gpu?.name)
          if (once) {
            return checks.concat(
              s.parts
                .slice(0, 2)
                .filter(x => x.issue)
                .map((x, i) => ({
                  id: 'engine-' + i,
                  stage: 'runtime' as const,
                  passed: false,
                  severity: 'error' as const,
                  message: x.key + ' · ' + x.issue,
                })),
            )
          }
          if (!gpu && !s.gpu) {
            checks.push({
              id: 'gpu',
              stage: 'host',
              passed: false,
              severity: 'warning',
              message: '未检测到 NVIDIA 显卡，请核实驱动。',
            })
          }
          if (s.gpu && !s.blackwell && s.encoder.includes('nvfp4')) {
            checks.push({
              id: 'quant',
              stage: 'runtime',
              passed: false,
              severity: 'warning',
              message: '当前显卡可能不支持 NVFP4，请使用自动、W4A8 或 INT8。',
            })
          }
          for (const [i, x] of s.parts.entries()) {
            if (x.issue) {
              checks.push({
                id: 'missing-' + i,
                stage: 'runtime',
                passed: false,
                severity: x.optional ? 'warning' : 'error',
                message: x.key + ' · ' + x.issue + ' ' + x.name,
                suggestion: x.optional ? '可以使用单阶段 8 步。' : '打开「环境与模型」复用或补齐文件。',
              })
            }
          }
          return checks
        },
      },
    },
    actions: [
      { id: 'engines-open', label: '引擎管理', icon: 'i-lucide-folder-search', order: 3, async run(_, api) { await library(api) } },
      { id: 'studio-open', label: '打开创作台', icon: 'i-lucide-clapperboard', order: 1, async run(_, api) { api.app.switchTab('studio') } },
      { id: 'env-open', label: '环境与模型', icon: 'i-lucide-package-check', order: 2, async run(_, api) { setup(api) } },
      {
        id: 'health',
        label: '检查服务',
        icon: 'i-lucide-activity',
        async run(_, api) {
          try {
            const h = await status(api)
            api.ui.toast.success(
              'Tela ' + h.version + ' · ' + labelOf(h.model),
              (h.vram_loaded ? '显存已加载' : '待命，首次生成时加载') + ' · 执行中 ' + h.jobs_in_progress + ' · 排队 ' + h.jobs_queued,
            )
          } catch (e) {
            api.ui.toast.warning('未连接到 Tela', describe(e))
          }
        },
      },
      {
        id: 'free',
        label: '释放显存',
        icon: 'i-lucide-memory-stick',
        async run(_, api) {
          try {
            const h = await status(api)
            if (h.jobs_in_progress !== 0 || h.jobs_queued !== 0) {
              api.ui.toast.warning('任务尚未完成')
              return
            }
            await connect(api.http).free()
            api.ui.toast.success('已请求释放 Tela 显存')
          } catch (e) {
            api.ui.toast.warning('未能释放显存', describe(e))
          }
        },
      },
      {
        id: 'studio-output',
        label: '创作台成片',
        icon: 'i-lucide-folder-open',
        async run(_, api) {
          const app = api.app.getInstance()
          if (app && 'path' in app) {
            await ensure(app.path, api)
            await api.shell.openFolder(join(app.path, 'output'))
          }
        },
      },
      ...['output', 'user'].map((key, i) => ({
        id: i ? 'flow' : 'comfy-output',
        label: i ? 'ComfyUI 工作流' : 'ComfyUI 成片',
        icon: 'i-lucide-folder-open',
        async run(_: unknown, api: AppPluginApi) {
          const a = api.app.getInstance()
          if (!a || !('path' in a)) return
          const modelsDir = await shared(a.path, api.app.getParams(), api)
          const folder = join(modelsDir.replace(/[\\/]models$/i, ''), key, i ? 'default/workflows/Tela-H3' : 'Tela-H3')
          if (!modelsDir || !(await api.fs.isDir(folder).catch(() => false))) {
            api.ui.toast.info('没有检测到对应的 ComfyUI 目录', '独立生成请使用「创作台」。')
            return
          }
          await api.shell.openFolder(folder)
        },
      })),
    ],
  },
})

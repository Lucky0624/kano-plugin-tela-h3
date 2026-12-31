<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { AppInstance, AppPluginApi } from '@syncshio/kano-plugin-sdk'
import {
  inspect,
  ensure,
  scanModels,
  labels,
  labelOf,
  describe,
  join,
  gib,
  resolveDownloadUrl,
  main,
  hybrid,
  fusion,
  int4,
  type ModelInventory,
} from './engine'

const { app, api } = defineProps<{ app: AppInstance; api: AppPluginApi }>()
const report = ref<Awaited<ReturnType<typeof inspect>>>()
const inventory = ref<ModelInventory>({ checkpoints: [], loras: [], presets: [], refmods: [] })
const busy = ref(false)
const msg = ref('')
const downloads = ref(api.downloads.list())
let refreshTimer: ReturnType<typeof setTimeout>

const watch = api.downloads.observe(v => {
  const before = downloads.value
  downloads.value = v.map(d => ({ ...d }))
  if (
    v.some(
      d =>
        d.status === 'completed' &&
        before.find(b => b.id === d.id)?.status !== 'completed' &&
        report.value?.parts.some(x => x.name === d.name || d.filePath?.endsWith(x.name)),
    )
  ) {
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(detect, 500)
  }
})
onUnmounted(() => {
  clearTimeout(refreshTimer)
  watch.dispose()
})

const missing = computed(() => report.value?.parts.filter(x => !x.optional && x.issue) ?? [])
const fetchable = computed(
  () => report.value?.parts.filter(x => x.asset && x.issue && !x.file && !active(x.name)) ?? [],
)
const size = computed(() => fetchable.value.reduce((sum, x) => sum + (x.asset?.size ?? 0), 0))
const customCheckpoints = computed(() => inventory.value.checkpoints.filter(x => !x.known))
const h3CustomCheckpoints = computed(() => customCheckpoints.value.filter(x => x.h3Likely))
const otherCheckpoints = computed(() => customCheckpoints.value.filter(x => !x.h3Likely))
const h3Loras = computed(() => inventory.value.loras.filter(x => x.h3Likely))
const otherLoras = computed(() => inventory.value.loras.filter(x => !x.h3Likely))
const presetList = computed(() => {
  const known = ['anyflow2-ref2va', 'anyflow2-t2va', 'viggle-remake', 'default']
  return [...new Set([...inventory.value.presets, ...known])]
})
const currentMirror = ref<'official' | 'hf-mirror'>('official')
const isInt4Tier = computed(() => report.value?.model === int4)

function active(name: string) {
  return downloads.value.find(
    x =>
      (x.name === name || x.filePath?.endsWith(name)) &&
      ['downloading', 'pending', 'paused'].includes(x.status),
  )
}

const root = app.path
async function detect() {
  busy.value = true
  msg.value = ''
  try {
    await ensure(root, api)
    const params = api.app.getParams()
    currentMirror.value = params.downloadMirror === 'hf-mirror' ? 'hf-mirror' : 'official'
    const [rep, inv] = await Promise.all([inspect(root, params, api), scanModels(root, params, api)])
    report.value = rep
    inventory.value = inv
  } catch (e) {
    report.value = undefined
    msg.value = describe(e)
  } finally {
    busy.value = false
  }
}
onMounted(detect)

async function change(key: string, value: string | number | boolean) {
  try {
    await api.app.setParam(key, value)
    await detect()
    if (app.status === 'running') msg.value = '设置已保存，待任务结束后重启 Tela 生效。'
  } catch (e) {
    msg.value = describe(e)
  }
}

async function applyTier(tier: 'int4' | 'standard') {
  try {
    if (tier === 'int4') {
      await api.app.setParam('checkpoint', int4)
      await api.app.setParam('customCheckpoint', '')
      await api.app.setParam('encoder', 'w4a8')
      await api.app.setParam('vaeMode', 'int8')
      await api.app.setParam('preset', '')
      await api.app.setParam('turbo', true)
      msg.value = '已切换为 8~12 GB 官方 INT4 轻量档（W4A8 主模型与编码器 + INT8 视频 VAE）。'
    } else {
      await api.app.setParam('checkpoint', fusion)
      await api.app.setParam('customCheckpoint', '')
      await api.app.setParam('encoder', 'auto')
      await api.app.setParam('vaeMode', 'fp16')
      await api.app.setParam('preset', '')
      await api.app.setParam('turbo', true)
      msg.value = '已切换为 16 GB+ 标准档 TurboFusion 8s（自动匹配编码器 + FP16 视频 VAE）。'
    }
    await detect()
    if (app.status === 'running') msg.value += ' 重启 Tela 后生效。'
  } catch (e) {
    msg.value = describe(e)
  }
}

async function selectModel(file: string) {
  try {
    if (Object.hasOwn(labels, file)) {
      await api.app.setParam('checkpoint', file)
      await api.app.setParam('customCheckpoint', '')
    } else {
      await api.app.setParam('customCheckpoint', file)
    }
    await detect()
    if (app.status === 'running') msg.value = '主模型已切换为 ' + labelOf(file) + '，重启 Tela 生效。'
  } catch (e) {
    msg.value = describe(e)
  }
}

async function choose() {
  let path = await api.ui.openDirectory({ title: '选择含 diffusion_models、vae 等目录的 models 文件夹' })
  if (!path) return
  if (await api.fs.exists(join(path, 'models', 'diffusion_models'))) path = join(path, 'models')
  if (
    !(await Promise.all(['diffusion_models', 'vae', 'text_encoders'].map(x => api.fs.exists(join(path!, x))))).some(
      Boolean,
    )
  ) {
    msg.value = '请选择标准模型根目录，至少要有 diffusion_models、vae 或 text_encoders 之一。'
    return
  }
  await api.app.setParam('library', 'auto')
  await change('sharedRoot', path)
}

async function fetchMissing() {
  if (busy.value) return
  await detect()
  const files = fetchable.value
  if (!files.length) return
  const mirror = currentMirror.value
  const hostLabel = mirror === 'hf-mirror' ? 'hf-mirror.com（国内镜像）' : 'huggingface.co（官方源）'
  const yes = await api.ui.confirm({
    title: '下载缺少的模型 · ' + gib(size.value),
    message:
      '将从 ' +
      hostLabel +
      ' 下载到 ' +
      join(root, 'models') +
      '。请预留模型容量和额外的缓存空间，使用须遵守模型许可。\n\n' +
      files.map(x => x.key + '  ' + gib(x.asset!.size)).join('\n') +
      '\n\n不会覆盖已有文件。',
    confirmText: '加入下载队列',
    cancelText: '取消',
  })
  if (!yes) return
  busy.value = true
  try {
    for (const x of files) {
      const a = x.asset!
      if (!active(x.name) && !(await api.fs.exists(join(root, 'models', a.dir, x.name)))) {
        await api.downloads.enqueue({
          url: resolveDownloadUrl(a.url, mirror),
          directory: join(root, 'models', a.dir),
          filename: a.name,
          appId: app.id,
        })
      }
    }
    msg.value = '已从 ' + (mirror === 'hf-mirror' ? 'hf-mirror.com' : 'huggingface.co') + ' 加入 Kano 下载队列。完成后点击「重新检测」。'
  } catch (e) {
    msg.value = describe(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="th-root">
    <div class="th-wrap">
      <header>
        <div>
          <small>TELA　/　SETUP</small>
          <h1>环境与模型</h1>
          <p>{{ report?.gpu || '等待检测 NVIDIA 显卡' }}　·　Windows x64　·　仅本机</p>
        </div>
        <div class="th-bar">
          <button @click="api.ui.openPage('engines')">引擎管理</button>
          <button @click="detect" :disabled="busy">{{ busy ? '检测中…' : '重新检测' }}</button>
          <button class="th-primary" @click="api.app.switchTab('studio')">进入创作台 →</button>
        </div>
      </header>
      <div class="th-grid">
        <section>
          <div class="th-row">
            <h2>文件检测</h2>
            <strong>{{ report ? (missing.length ? '需处理 ' + missing.length + ' 项' : '必需文件就绪') : '检测中' }}</strong>
          </div>
          <div v-for="x in report?.parts" :key="x.key + x.name" class="th-line" :title="x.file || x.name">
            <div>
              <b>{{ x.key }}<small v-if="x.optional">　可选</small></b>
              <p class="th-path">{{ x.file || x.name }}</p>
            </div>
            <span :class="x.issue ? 'th-warn' : 'th-ok'">{{ active(x.name) ? '下载队列中' : x.issue || '已检测' }}</span>
          </div>
          <p>检测路径和已知模型的字节数，自定义 H3 权重和外挂 LoRA 只校验文件存在与非空。双阶段放大器可选，缺少时仍能使用单阶段。</p>
          <label>模型下载源<select aria-label="模型下载源" :value="currentMirror" @change="change('downloadMirror', ($event.target as HTMLSelectElement).value)">
            <option value="official">Hugging Face 官方源 (huggingface.co)</option>
            <option value="hf-mirror">国内镜像 (hf-mirror.com)</option>
          </select></label>
          <div class="th-bar">
            <button class="th-primary" @click="fetchMissing" :disabled="busy || !fetchable.length">
              {{ fetchable.length ? (missing.length ? '补齐可下载模型 · ' : '下载可选放大器 · ') + gib(size) : missing.length ? '暂无可新增下载' : '无需新增下载' }}
            </button>
            <button @click="api.shell.openFolder(join(root, 'models'))">打开模型目录</button>
          </div>
          <p v-if="report?.model === main || report?.model === hybrid">FeiHou 和 Hybrid 支持复用已有权重，需自行提供主模型。没有主模型时请选择 TurboFusion 8s 或官方 INT4 轻量档。</p>
        </section>
        <aside>
          <section>
            <h2>推理设置</h2>
            <div class="th-tier">
              <h3>显存档位快切</h3>
              <div class="th-bar">
                <button type="button" :class="{ 'th-primary': isInt4Tier }" @click="applyTier('int4')">8~12 GB 官方 INT4 轻量档</button>
                <button type="button" :class="{ 'th-primary': report?.model === fusion }" @click="applyTier('standard')">16 GB+ 标准档 TurboFusion 8s</button>
              </div>
              <p>轻量档自动选择 W4A8 主模型与编码器 + INT8 视频 VAE（编码仍保留 FP16），总下载量约 29.7 GiB。</p>
            </div>
            <div class="th-tier">
              <h3>1. 主模型</h3>
              <label>H3 基础权重<select :value="report?.model || fusion" @change="selectModel(($event.target as HTMLSelectElement).value)">
                <optgroup label="内置 H3 预设">
                  <option v-for="(name, file) in labels" :key="file" :value="file">{{ name }}</option>
                </optgroup>
                <optgroup v-if="h3CustomCheckpoints.length" label="目录中发现的其他 H3 权重">
                  <option v-for="c in h3CustomCheckpoints" :key="c.name" :value="c.name">{{ c.label }} ({{ c.source === 'shared' ? '共享' : '本地' }})</option>
                </optgroup>
                <optgroup v-if="otherCheckpoints.length" label="目录中其他 safetensors（需确认兼容 H3）">
                  <option v-for="c in otherCheckpoints" :key="c.name" :value="c.name">{{ c.label }} ({{ c.source === 'shared' ? '共享' : '本地' }})</option>
                </optgroup>
                <option v-if="report?.model && !Object.hasOwn(labels, report.model) && !customCheckpoints.some(c => c.name === report?.model)" :value="report.model">{{ labelOf(report.model) }}（自定义）</option>
              </select></label>
              <p>DiT 量化：{{ report?.ditQuant || 'int8' }}　·　修改后重启服务生效。</p>
            </div>
            <div class="th-tier">
              <h3>2. 加速方案</h3>
              <label>运行预设 / 步数方案<select :value="String(api.app.getParams().preset || '')" @change="change('preset', ($event.target as HTMLSelectElement).value)">
                <option value="">插件默认 · 8 步 Euler / Shift 12/3</option>
                <option v-for="pr in presetList" :key="pr" :value="pr">{{ pr }}{{ inventory.presets.includes(pr) ? '' : '（未检测到文件）' }}</option>
              </select></label>
              <p>{{ report?.preset ? '已使用原生预设 ' + report.preset + '，不重复挂内置 Turbo。' : report?.attach ? '非融合主模型将自动附加 Turbo 8 步 LoRA。' : '当前主模型已融合加速，不附加内置 Turbo。' }}</p>
            </div>
            <div class="th-tier">
              <h3>3. 创作与风格 LoRA</h3>
              <label>启动外挂 LoRA（独立于加速方案）<select :value="String(api.app.getParams().customLora || '')" @change="change('customLora', ($event.target as HTMLSelectElement).value)">
                <option value="">不挂载额外 LoRA</option>
                <optgroup v-if="h3Loras.length" label="H3 相关 LoRA">
                  <option v-for="l in h3Loras" :key="l.name" :value="l.name">{{ l.label }} ({{ l.source === 'shared' ? '共享' : '本地' }})</option>
                </optgroup>
                <optgroup v-if="otherLoras.length" label="其他 LoRA">
                  <option v-for="l in otherLoras" :key="l.name" :value="l.name">{{ l.label }} ({{ l.source === 'shared' ? '共享' : '本地' }})</option>
                </optgroup>
                <option v-if="report?.customLora && !inventory.loras.some(l => l.name === report?.customLora)" :value="report.customLora">{{ labelOf(report.customLora) }}（自定义）</option>
              </select></label>
              <div v-if="api.app.getParams().customLora" class="th-two">
                <label>LoRA 强度<input type="number" min="0" max="2" step="0.05" :value="Number(api.app.getParams().customLoraStrength ?? 0.75)" @change="change('customLoraStrength', Number(($event.target as HTMLInputElement).value) || 0.75)" /></label>
                <label>计算方式<select :value="String(api.app.getParams().customLoraMode || 'branch')" @change="change('customLoraMode', ($event.target as HTMLSelectElement).value)">
                  <option value="branch">Branch</option>
                  <option value="fold">Fold</option>
                </select></label>
              </div>
            </div>
            <div class="th-tier">
              <h3>4. 编码器、视频 VAE 与角色参考包</h3>
              <label>文本编码器<select :value="api.app.getParams().encoder || 'auto'" @change="change('encoder', ($event.target as HTMLSelectElement).value)">
                <option value="auto">自动 · RTX 50 优先 NVFP4</option>
                <option value="nvfp4">NVFP4 AWQ</option>
                <option value="w4a8">W4A8 INT4 · 轻量省显存</option>
                <option value="int8">INT8</option>
              </select></label>
              <label>视频 VAE<select aria-label="视频 VAE" :value="api.app.getParams().vaeMode || 'auto'" @change="change('vaeMode', ($event.target as HTMLSelectElement).value)">
                <option value="auto">自动 · INT4 轻量档优先 INT8</option>
                <option value="fp16">FP16 · 标准画质</option>
                <option value="int8">INT8 ConvRot · 省显存（编码 FP16 / 解码 INT8）</option>
              </select></label>
              <p>已检测到 RefMod 参考包：<strong>{{ inventory.refmods.length }}</strong> 个（可在「创作台 → 角色库」绑定）。</p>
            </div>
            <h3>共享模型目录</h3>
            <p class="th-path">{{ report?.extra || '当前仅使用本应用的 models。已有权重可直接复用。' }}</p>
            <div class="th-bar">
              <button @click="choose">选择已有目录</button>
              <button @click="change('library', 'local')">仅用本地</button>
              <button @click="async () => { await api.app.setParam('sharedRoot', ''); await change('library', 'auto') }">自动探测</button>
            </div>
          </section>
          <section>
            <h2>本地引擎</h2>
            <p class="th-path">{{ report?.engine || root }}</p>
            <p>可查找已有 Tela、手动选择目录或按需下载。FFmpeg 可在「配置」中单独指定。</p>
            <button @click="api.ui.openPage('engines')">选择 Tela 引擎</button>
          </section>
        </aside>
      </div>
      <div v-if="msg" class="th-alert">{{ msg }}</div>
    </div>
  </div>
</template>

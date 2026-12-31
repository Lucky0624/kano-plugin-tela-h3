<script setup lang="ts">
import {onMounted,onUnmounted,ref,computed} from 'vue'
import type {PluginApi} from '@syncshio/kano-plugin-sdk'
import {describe,recipe,engineHome} from './engine'
import {apps,scan,probe,remember,saved,key,useEngine,type Local} from './discovery'
const {api}=defineProps<{api:PluginApi}>()
const pathInput=ref(''),scanning=ref(false)
const target=ref(''),items=ref<Local[]>([]),message=ref(''),busy=ref(false),guide=ref(''),bookmarks=ref<string[]>([])
const registered=ref(apps(api).map(a=>({...a})))
const active=computed(()=>registered.value.find(a=>a.id===target.value))
function update(){
 registered.value=apps(api).map(a=>({...a,params:api.apps.getParams(a.id)}))
 if(!active.value)target.value=registered.value[0]?.id||''
}
const selected=(i:Local)=>active.value&&key(engineHome(active.value.path,active.value.params))===key(i.root)
const known=(i:Local)=>registered.value.find(a=>key(a.path)===key(i.root))
const pinned=(i:Local)=>bookmarks.value.some(p=>key(p)===key(i.root))
let cancelled=false
function cancel(){cancelled=true}
onUnmounted(()=>cancelled=true)
async function run(f:()=>Promise<void>){
 if(busy.value)return
 busy.value=true;message.value=''
 try{
  if(api.meta.isRemoteServer())throw Error('请切回本机工作区管理 Tela。')
  update();await f()
 }catch(e){message.value=describe(e)}
 finally{busy.value=false;scanning.value=false}
}
async function search(scope:'known'|'common'|'folder'){
 await run(async()=>{
  const folder=scope==='folder'?await api.ui.openDirectory({title:'选择包含 Tela 的上级目录'}):''
  if(folder===null)return
  cancelled=false;guide.value='';scanning.value=true
  bookmarks.value=await saved(api)
  const list=await scan(api,scope,folder,()=>cancelled)
  if(cancelled){message.value='已停止查找。';return}
  items.value=list
  if(scope!=='known')message.value=list.length?'找到 '+list.length+' 个本地引擎。请核对路径和文件来源。':'在所选范围没有找到 Tela，可直接选择目录或 tela.exe。'
  else if(!list.length&&(registered.value.length||bookmarks.value.length))message.value='原有路径不可用，请重新选择本地引擎。'
 })
}
onMounted(()=>search('known'))
async function manual(exe:boolean,pasted=''){
 await run(async()=>{
  const path=pasted.trim()||(exe?await api.ui.openFile({title:'选择 tela.exe',filters:[{name:'Tela',extensions:['exe']}]}):await api.ui.openDirectory({title:'选择 Tela 根目录或 bin 目录'}))
  if(!path)return
  if(exe&&!/[\\/]tela\.exe$/i.test(path))throw Error('请选择名为 tela.exe 的文件。')
  const i=await probe(path,api,'手动添加')
  if(!i)throw Error('未找到有效的 tela.exe。请先解压，选择包含 bin/tela.exe 的目录。')
  if(!known(i))await remember(api,i.root)
  bookmarks.value=await saved(api)
  items.value=[i,...items.value.filter(o=>key(o.root)!==key(i.root))]
  guide.value=active.value?'':i.root
  pathInput.value=''
  message.value=known(i)?'该目录已经登记，无需重复添加。':'已保存本地位置。未启动程序或下载文件。'
 })
}
function toggle(i:Local){
 return run(async()=>{
  await remember(api,i.root,!pinned(i))
  bookmarks.value=await saved(api)
  message.value=pinned(i)?'已收藏，下次打开时会自动检测此目录。':'已取消收藏，磁盘文件保持不变。'
 })
}
function switchTo(i:Local){
 return run(async()=>{
  if(!active.value)return
  if(await useEngine(api,active.value.id,i)){
   update()
   message.value='已保存。请在「环境与模型」核对文件，下次启动使用新引擎。'
  }
 })
}
function showGuide(i:Local){
 return run(async()=>{
  await remember(api,i.root)
  bookmarks.value=await saved(api)
  guide.value=i.root
 })
}
function selectText(e:Event){(e.target as HTMLInputElement).select()}
</script>
<template>
<div class="th-root"><div class="th-wrap th-library">
<header><div><small>TELA　/　H3</small><h1>选择 Tela 引擎</h1><p>直接使用已解压的本地程序，或按需下载。选择前不会下载或运行任何程序。</p></div>
<button v-if="active" @click="api.apps.openTab(active.id,'environment')">环境与模型 →</button></header>
<div class="th-options">
<section><h2>自动查找</h2><p>检查 C 至 F 盘常见安装目录与已登记位置。其他盘可指定搜索范围。</p>
<div class="th-bar"><button class="th-primary" :disabled="busy" @click="search('common')">查找本机 Tela</button><button :disabled="busy" @click="search('folder')">指定范围</button></div></section>
<section><h2>手动添加</h2><div class="th-pathbox"><input aria-label="本地 Tela 路径" placeholder="粘贴目录或 tela.exe 路径" :value="pathInput" @input="pathInput=($event.target as HTMLInputElement).value" @keydown.enter="pathInput.trim()&&!busy&&manual(false,pathInput)"/><button :disabled="busy||!pathInput.trim()" @click="manual(false,pathInput)">添加</button></div>
<div class="th-bar"><button :disabled="busy" @click="manual(false)">选择目录</button><button :disabled="busy" @click="manual(true)">选择 tela.exe</button></div></section>
<section><h2>下载新环境</h2><p>原版 Tela 0.6.3 与 FFmpeg。进入安装预览后，确认版本和位置才会下载。</p>
<div class="th-bar"><button :disabled="busy" @click="run(()=>api.ui.previewRecipe(recipe,'Tela H3'))">查看下载方案 ↗</button></div></section>
</div>
<section>
<div class="th-row"><h2>本地引擎</h2><div class="th-bar"><select v-if="registered.length>1" aria-label="目标应用" v-model="target"><option v-for="a in registered" :key="a.id" :value="a.id">{{a.name}} · {{a.path}}</option></select>
<button v-if="scanning" @click="cancel">停止查找</button><button v-else :disabled="busy" @click="search('known')">刷新已保存位置</button></div></div>
<p v-if="active">{{active.name}}　·　应用目录 {{active.path}}　·　切换引擎保留本应用模型和成片。</p>
<p v-if="message" role="status" class="th-alert">{{message}}</p>
<div v-if="guide" class="th-guide">
<strong>在 Kano 确认添加本地应用</strong>
<p>单击下方路径并按 Ctrl+C，点 Kano 左侧的「＋ 安装新应用」，选择「从本地目录导入」，将路径粘贴到目录选择框并确认。插件会自动识别并配置 Tela。</p>
<input aria-label="待导入的 Tela 根目录" readonly :value="guide" @click="selectText" @focus="selectText"/>
</div>
<p v-if="!items.length">{{busy?'正在检查本地目录…':'还没有可用的本地引擎。可先查找本机 Tela，或手动添加。'}}</p>
<div v-for="i in items" :key="i.root" class="th-line">
<div><strong>{{selected(i)?'当前引擎':known(i)?'已登记':pinned(i)?'已收藏':'本地发现'}}</strong>　<span :class="i.missing.length?'th-warn':'th-ok'">{{i.missing.length?'目录内缺少 '+i.missing.join('、'):'引擎与媒体工具齐全'}}</span>
<p class="th-path">{{i.exe}}</p></div>
<div class="th-bar">
<button v-if="!known(i)" :disabled="busy" @click="toggle(i)">{{pinned(i)?'取消收藏':'收藏'}}</button>
<button v-if="known(i)&&!selected(i)" @click="api.apps.openTab(known(i)!.id,'environment')">打开应用</button>
<button v-if="active&&selected(i)" class="th-primary" @click="api.apps.openTab(active.id,'studio')">打开创作台</button>
<button v-else-if="active" :disabled="busy||i.missing.includes('tela.dll')" class="th-primary" @click="switchTo(i)">{{key(active.path)===key(i.root)?'恢复自带引擎':'使用此引擎'}}</button>
<button v-else :disabled="busy||i.missing.includes('tela.dll')" class="th-primary" @click="showGuide(i)">准备导入</button>
</div></div>
<p v-if="items.some(i=>i.missing.length)">缺少 tela.dll 时请检查是否完整解压。FFmpeg 可复用应用自带工具，也可在「配置」单独指定目录。</p>
</section>
</div></div>
</template>

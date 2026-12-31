<script setup lang="ts">
import {computed,ref,onUnmounted} from 'vue'
import type {AppPluginApi,AppInstance} from '@syncshio/kano-plugin-sdk'
import {describe,join,ensure} from './engine'
import {runOnce} from './manager'
import {routes,cliCommands,describeRequest,type Operation,type Job,type Fields,type Options} from './native'
import {connect} from './kano-native'
import {archivedClip} from './jobs'
const archived=ref(new Set<string>())
const {app,api}=defineProps<{app:AppInstance,api:AppPluginApi}>()
const client=connect(api.http)
const names:Record<Operation,string>={
 live:'进程状态',ready:'就绪检查',health:'服务信息',metrics:'运行指标',models:'模型列表',model:'模型详情',refmods:'参考包',free:'释放显存',
 generateImage:'文生图',editImage:'编辑图片',imageContent:'读取图片',createVideo:'生成视频',videos:'任务列表',video:'查询任务',remix:'视频再创作',
 preview:'实时预览帧',events:'订阅进度',videoContent:'读取视频',deleteVideo:'取消排队或删除',legacyRender:'旧版渲染'
}
const tabs=['图片创作','视频任务','高级接口','命令行']
const tab=ref(0),op=ref<Operation>('health'),id=ref(''),input=ref('{}'),msg=ref(''),output=ref(''),busy=ref(false),picture=ref(''),prompt=ref(''),size=ref('1024x1024')
const url=ref(''),isVideo=ref(false),saveUrl=ref(''),file=ref(''),jobs=ref<Job[]>([]),remix=ref('')
const cmd=ref<typeof cliCommands[number]>('doctor'),args=ref('["--json"]')
const cmds:Record<typeof cmd.value,string>={render:'渲染',decode:'解码',refmod:'预编码参考素材',serve:'自定义服务',doctor:'环境诊断',quantize:'量化',pull:'模型下载',version:'版本信息','--help':'命令帮助'}
const cmdDefaults:Partial<Record<typeof cmd.value,string>>={doctor:'["--json"]',refmod:'["--ref","<定妆图路径.png>","-o","character"]'}
let ctl:AbortController|undefined
const method=computed(()=>routes[op.value].split(' ')[0])
function clear(){
 if(url.value.startsWith('blob:'))URL.revokeObjectURL(url.value)
 url.value='';saveUrl.value='';file.value=''
}
onUnmounted(()=>{ctl?.abort();clear()})
function setTab(i:number){tab.value=i;msg.value='';output.value='';clear();if(i===1&&api.app.getInstance()?.status==='running')void loadJobs()}
async function run(fn:()=>Promise<void>){
 if(busy.value)return
 busy.value=true;msg.value=''
 try{await fn()}catch(e){msg.value=describe(e)}
 finally{busy.value=false;ctl=undefined}
}
function show(data:unknown){
 const text=typeof data==='string'?data:JSON.stringify(data,null,2)||''
 output.value=text.length>80000?text.slice(0,80000)+'\n… 已截断':text
}
async function start(){
 const a=api.app.getInstance()
 if(a?.status==='stopped'||a?.status==='error')await api.app.start()
 for(let i=0;i<45;i++){
  if((await client.health().catch(()=>null))?.ready)return
  await new Promise(r=>setTimeout(r,600))
 }
 throw Error('服务未就绪，请检查环境与模型、启动日志。')
}
async function media(op:Operation,key:string,bytes:Uint8Array){
 clear()
 const video=op==='videoContent',jpg=bytes[0]===255,webp=bytes[0]===82
 const ext=video?'mp4':jpg?'jpg':webp?'webp':'png'
 isVideo.value=video
 url.value=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:video?'video/mp4':jpg?'image/jpeg':'image/'+ext}))
 if(/^(img|vid)_[a-zA-Z0-9_-]+$/.test(key)){
  saveUrl.value=describeRequest(op,{id:key}).url
  file.value=key+(op==='preview'?'-preview':'')+'.'+ext
 }
}
async function save(){
 if(!file.value||!saveUrl.value)return
 await ensure(app.path,api)
 const directory=join(app.path,'output')
 if(await api.fs.exists(join(directory,file.value)))throw Error('成片目录中已有同名文件。')
 await api.downloads.enqueue({url:saveUrl.value,filename:file.value,directory,appId:app.id})
 msg.value='已交给 Kano 保存，完成后可在资产库查看。'
}
function selectImg(e:Event){
 const el=e.target as HTMLInputElement,f=el.files?.[0];el.value=''
 if(!f)return
 if(!/^image\/(png|jpeg|webp)$/.test(f.type)||f.size>12*1024*1024){msg.value='请选择不超过 12 MB 的 PNG、JPEG 或 WebP。';return}
 const reader=new FileReader()
 reader.onload=()=>{picture.value=String(reader.result)}
 reader.readAsDataURL(f)
}
async function image(){
 if(!prompt.value.trim())throw Error('请先填写画面描述。')
 clear()
 await start()
 const body:Fields={prompt:prompt.value.trim(),size:size.value,response_format:'url',steps:8,cfg:1}
 const result=picture.value?await client.editImage({...body,image:picture.value}):await client.generateImage(body)
 const key=(result.data as {url:string}[])?.[0]?.url?.match(/\/v1\/images\/(img_[a-z0-9_-]+)\/content/i)?.[1]
 if(!key)throw Error('服务没有返回图片编号。')
 await media('imageContent',key,await client.imageContent(key))
}
async function refreshJobs(){
 const all=(await client.videos({limit:50})).data
 const ids=new Set<string>()
 await Promise.all(all.filter(j=>j.status==='completed').map(async j=>{
  if(await archivedClip(api,app.path,j.id).catch(()=>''))ids.add(j.id)
 }))
 archived.value=ids
 jobs.value=all
}
function loadJobs(){return run(async()=>{await start();await refreshJobs()})}
async function jobAction(j:Job,action:Operation){
 if(action==='deleteVideo'){
  if(!await api.ui.confirm({title:j.status==='queued'?'取消排队？':'删除服务端任务及临时文件？',message:j.id+'。已另存到 output 的文件会保留。',confirmText:'确认',cancelText:'返回'}))return
  if((await client.video(j.id)).status!==j.status)throw Error('任务状态已更新，请刷新列表。')
  await client.deleteVideo(j.id);clear();await refreshJobs();return
 }
 if(action==='videoContent'||action==='remix'){
  const path=await archivedClip(api,app.path,j.id).catch(()=>'')
  if(path){
   archived.value.add(j.id)
   if(action==='remix')throw Error('原片已移入资产库，服务端没有可再创作的临时文件。')
   clear();isVideo.value=true;url.value=api.fs.mediaFileUrl(path);return
  }
  archived.value.delete(j.id)
 }
 if(action==='remix'){
  if(!remix.value.trim())throw Error('先填写再创作描述。')
  const result=await client.remix(j.id,{prompt:remix.value.trim(),preview:'linear'})
  msg.value='已提交 '+result.id;await refreshJobs();return
 }
 const bytes=action==='preview'?await client.preview(j.id):await client.videoContent(j.id)
 await media(action,j.id,bytes)
}
function template(){
 const examples:Partial<Record<Operation,Fields>>={
  createVideo:{prompt:'',size:'1152x640',frames:73,steps:8,cfg:1,audio:'generate',preview:'linear'},
  generateImage:{prompt:'',size:'1024x1024',steps:8,response_format:'url'},editImage:{prompt:'',image:'',response_format:'url'},
  videos:{limit:20,order:'desc'},remix:{prompt:''},legacyRender:{prompt:'',out:''}
 }
 id.value=op.value==='model'?'default':''
 input.value=JSON.stringify(examples[op.value]||{},null,2)
 output.value='';msg.value='';clear()
}
async function send(options=false){
 const operation=op.value
 const key=id.value.trim()
 if(routes[operation].includes('{id}')&&!key)throw Error('请填写编号。')
 if(!options&&['deleteVideo','free','legacyRender'].includes(operation)){
  if(!await api.ui.confirm({title:names[operation],message:routes[operation]+' '+key+'。该操作会改变服务状态或写入、删除文件。',confirmText:'确认执行',cancelText:'取消'}))return
 }
 const o:Options={id:key,optionsOnly:options}
 if(!options&&(method.value==='POST'||operation==='videos')){
  const data=JSON.parse(input.value)
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('需要 JSON 对象。')
  if(operation==='videos')o.query=data
  else if(data.multipart===true)o.form={fields:data.fields,files:data.files}
  else o.body=data
 }
 clear();output.value=''
 await start()
 ctl=new AbortController()
 o.signal=ctl.signal
 o.onData=s=>output.value=(output.value+s).slice(-80000)
 const res=await client.raw(operation,o)
 if(res.body instanceof Uint8Array)await media(operation,key,res.body)
 else if(options)show({status:res.status_code,headers:res.headers})
 else if(res.body){try{show(JSON.parse(res.body))}catch{show(res.body)}}
 msg.value='HTTP '+res.status_code
}
async function command(){
 if(await runOnce(api,cmd.value,args.value))msg.value='已提交本次启动。请在 Kano 运行日志中查看命令输出。'
}
</script>
<template>
<div class="th-root"><div class="th-wrap">
<header><div><small>TELA　/　NATIVE &amp; DEBUG</small><h1>原生与调试</h1></div>
<div class="th-bar"><button @click="api.app.switchTab('studio')">返回创作台</button><button @click="api.shell.openFolder(join(app.path,'output'))">打开成片目录 ↗</button></div></header>
<div class="th-bar th-tabs"><button v-for="(item,i) in tabs" :key="item" :disabled="busy" :class="{'th-primary':tab===i}" @click="setTab(i)">{{item}}</button></div>
<div v-if="msg" role="status" class="th-alert">{{msg}}</div>
<div class="th-grid">
<main>
<section v-if="tab===0||tab===1||url">
<div class="th-row"><h2>{{isVideo&&url?'视频预览':'画面预览'}}</h2><button v-if="saveUrl" :disabled="busy" @click="run(save)">保存到资产库</button></div>
<div class="th-view"><video v-if="url&&isVideo" :src="url" controls/><img v-else-if="url" :src="url" alt="原生画面"/><div v-else class="th-blank">{{busy?'正在处理…':tab===0?'图片生成后在这里预览':'选择右侧任务查看预览'}}</div></div>
<p v-if="url">{{saveUrl?'服务端文件会过期，请及时保存。':'正在播放资产库中的本地成片。'}}</p></section>
<section v-if="tab===2"><div class="th-row"><h2>返回结果</h2><button v-if="busy&&ctl" @click="ctl.abort()">断开请求</button></div>
<pre class="th-result">{{output||(busy?'请求中…':'运行后显示 JSON、文本、媒体或事件流。')}}</pre></section>
<section v-if="tab===3"><h2>原版 Tela 命令</h2>
<p>命令行使用当前应用选择的 tela.exe。先停止服务，再选择命令和参数。本次运行结束后，普通启动仍打开原服务。</p>
<p>参数按 JSON 字符串数组填写。例如诊断使用 ["--json"]，查看命令用法可填 ["--help"]。不需要填写程序路径或命令名称。</p>
<p>下载、量化、渲染可能写入文件。旧接口 /render 默认关闭，仅在明确需要时用 serve 的 --allow-legacy-render 参数启用。</p></section>
</main>
<aside>
<section v-if="tab===0"><h2>{{picture?'图片编辑':'文字生成图片'}}</h2>
<label>画面描述<textarea v-model="prompt" placeholder="描述想要的画面或修改…" rows="6"/></label>
<div class="th-bar"><label class="th-file"><input type="file" accept="image/png,image/jpeg,image/webp" @change="selectImg"/>＋ 参考图</label><template v-if="picture"><img :src="picture" alt="参考图"/><button @click="picture=''">移除</button></template></div>
<label>分辨率<select v-model="size"><option v-for="v in ['1024x1024','1152x640','640x1152','1280x704','704x1280']" :key="v">{{v}}</option></select></label>
<button class="th-primary th-go" :disabled="busy" @click="run(image)">{{busy?'处理中…':'生成图片'}}</button></section>
<section v-if="tab===1"><div class="th-row"><h2>服务端任务</h2><button :disabled="busy" @click="loadJobs">连接并刷新</button></div>
<label>再创作描述<textarea rows="2" v-model="remix" placeholder="填写对原片的改动…"/></label>
<p v-if="!jobs.length">服务运行后可查看最近 50 项任务。WebUI 已归档的成片请去资产库查看。</p>
<div v-for="j in jobs" :key="j.id" class="th-task"><b>{{j.id}}</b><p>{{j.status}} · {{j.progress||0}}%</p>
<div class="th-bar"><button v-if="j.preview_available" :disabled="busy" @click="run(()=>jobAction(j,'preview'))">预览帧</button>
<template v-if="j.status==='completed'"><button :disabled="busy" @click="run(()=>jobAction(j,'videoContent'))">播放</button><span v-if="archived.has(j.id)">已归档 · 无临时原片</span><button v-else :disabled="busy" @click="run(()=>jobAction(j,'remix'))">再创作</button></template>
<button v-if="j.status!=='in_progress'" :disabled="busy" @click="run(()=>jobAction(j,'deleteVideo'))">{{j.status==='queued'?'取消排队':'删除记录'}}</button>
</div></div></section>
<section v-if="tab===2"><h2>原生 HTTP</h2>
<label>功能<select v-model="op" @change="template" :disabled="busy"><option v-for="(name,key) in names" :key="key" :value="key">{{name}}</option></select></label>
<p>{{routes[op]}}</p>
<label v-if="routes[op].includes('{id}')">编号或模型文件名<input v-model="id" :disabled="busy" /></label>
<label v-if="method==='POST'||op==='videos'">请求参数 · JSON<textarea v-model="input" rows="10" :disabled="busy" spellcheck="false"/></label>
<div class="th-bar"><button class="th-primary" :disabled="busy" @click="run(()=>send())">{{busy?'处理中…':'执行请求'}}</button><button :disabled="busy" @click="run(()=>send(true))">OPTIONS</button></div></section>
<section v-if="tab===3"><h2>运行一次</h2>
<label>命令<select v-model="cmd" @change="args=cmdDefaults[cmd]||'[]'"><option v-for="c in cliCommands" :key="c" :value="c">{{cmds[c]}} · {{c}}</option></select></label>
<label>参数<textarea rows="7" v-model="args" spellcheck="false"/></label>
<button class="th-primary th-go" :disabled="busy" @click="run(command)">检查并运行</button></section>
</aside></div>
</div></div>
</template>

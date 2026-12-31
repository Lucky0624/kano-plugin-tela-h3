import {connectOutputGallery} from '@syncshio/kano-plugin-sdk'
import type {PluginApi,ModelProvider,AppPluginApi} from '@syncshio/kano-plugin-sdk'
import {join,labels,labelOf,isSafeFile,shared} from './engine'
import {cliArgs,cliCommands} from './native'
const extras=new Map<string,string>()
export function registerLibrary(api:PluginApi){
 if(typeof api.services.watch==='function'){
  const sub=connectOutputGallery(api,(getApp,ctx)=>{
   const app=getApp()
   return {root:join(app.path,'output'),appId:app.id,appName:app.name,pluginId:'tela-h3',
    describe:metadata=>({sourceFormat:'other',rawMetadata:metadata}),
    openModelMarket:q=>ctx.models.openMarket(q,app.id)}
  })
  api.onDispose(()=>sub.dispose())
 }
 for(const a of api.apps?.list()||[])if(a.pluginId==='tela-h3'&&a.path){
  void shared(a.path,{library:'auto'},api).then(p=>extras.set(a.path,p)).catch(()=>{})
 }
}
export const models:ModelProvider={
 categories:[
  ['diffusion_models','主模型','checkpoint'],['text_encoders','文本编码器','other'],['vae','VAE','vae'],
  ['loras','LoRA','lora'],['latent_upscale_models','潜空间放大','upscaler'],['upscale_models','超分辨率','upscaler'],
  ['controlnet','ControlNet','controlnet'],['refmods','参考包','other']
 ].map(([id,label,type])=>({id,label,paths:['models/'+id],icon:'i-lucide-box',extensions:['.safetensors'],marketTypes:[type as 'checkpoint'|'other'|'vae'|'lora'|'upscaler'|'controlnet']})),
 resolveCategoryLocation(app,category){
  const external=app.params.library==='local'?'':String(app.params.sharedRoot||extras.get(app.path)||'')
  return {basePath:app.path,paths:category.paths,sharedPaths:external&&join(external).toLowerCase()!==join(app.path,'models').toLowerCase()?[join(external,category.id)]:[]}
 },
 getActions:()=>[
  {id:'set-default',label:'设为 H3 默认主模型',icon:'i-lucide-check'},
  {id:'set-lora',label:'设为启动外挂 LoRA',icon:'i-lucide-sparkles'}
 ],
 async executeAction(ctx,model,action,api){
  if(action==='set-default'){
   if(model.categoryId!=='diffusion_models'||!isSafeFile(model.fileName)){
    api.ui.toast.info('请选择 diffusion_models 中的 .safetensors 权重');return
   }
   const isKnown=Object.hasOwn(labels,model.fileName)
   if(isKnown){
    await api.apps.setParam(ctx.id,'checkpoint',model.fileName)
    await api.apps.setParam(ctx.id,'customCheckpoint','')
   }else{
    await api.apps.setParam(ctx.id,'customCheckpoint',model.fileName)
   }
   api.ui.toast.success('默认主模型已修改',labelOf(model.fileName)+(isKnown?'':'（自定义 H3 权重）')+'，下次启动生效。')
   return
  }
  if(action==='set-lora'){
   if(model.categoryId!=='loras'||!isSafeFile(model.fileName)){
    api.ui.toast.info('请选择 loras 目录中的 .safetensors 文件');return
   }
   await api.apps.setParam(ctx.id,'customLora',model.fileName)
   api.ui.toast.success('启动外挂 LoRA 已修改',labelOf(model.fileName)+'，下次启动生效。')
  }
 }
}

type Command=typeof cliCommands[number]
const runs=new Map<string,string[]>()
export function pendingArgs(id:string){return runs.get(id)}
export function parseArgs(cmd:Command,text:string){
 const argv:unknown=JSON.parse(text.trim()||'[]')
 if(!Array.isArray(argv)||argv.some(i=>typeof i!=='string'))throw Error('请填写 JSON 字符串数组，每个参数单独一项。')
 if(cmd==='serve'&&argv.some(a=>/^--(?:listen|port|cors-origin|allow-local-paths|api-key|api-key-file)(?:=|$)/i.test(a)))throw Error('插件使用固定的本机地址和原有访问设置。')
 return cliArgs(cmd,argv)
}
// Keep one-shot CLI arguments in memory for this launch only.
export async function runOnce(api:AppPluginApi,cmd:Command,text:string){
 const id=api.app.id
 const args=parseArgs(cmd,text)
 const check=()=>{
  if(runs.has(id)||!['stopped','error'].includes(api.app.getInstance()?.status||''))throw Error('先停止当前应用，再执行一次性命令。')
 }
 check()
 const detail=cmd==='pull'?'可能下载模型并占用磁盘。':cmd==='serve'?'本次使用独立的服务参数。开启旧接口会允许本机文件写入。':'请检查输入和输出路径，避免覆盖已有文件。'
 if(!await api.ui.confirm({title:'运行原版 Tela · '+cmd,message:detail+'\n\n'+JSON.stringify(args)+'\n\n只对本次启动生效。',confirmText:'运行一次',cancelText:'取消'}))return false
 check()
 runs.set(id,args)
 let release:()=>void=()=>{}
 const submitted=new Promise<void>(resolve=>release=resolve)
 const done=(e:{appId:string})=>{if(e.appId===id)release()}
 const subs=[api.appLifecycle.on('launch:started',done),api.appLifecycle.on('launch:failed',done),api.appLifecycle.on('launch:stopped',done)]
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  await api.app.start()
  await Promise.race([submitted,new Promise<void>((_,reject)=>{timer=setTimeout(()=>reject(Error('启动状态未确认，请检查运行日志。')),30000)})])
  return true
 }finally{
  clearTimeout(timer);runs.delete(id)
  for(const sub of subs)sub.dispose()
 }
}

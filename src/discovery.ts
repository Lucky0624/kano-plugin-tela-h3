import type {PluginApi} from '@syncshio/kano-plugin-sdk'
import {join,engineHome,locateEngine} from './engine'

export const key=(path:string)=>join(path).toLowerCase()
export function normalizeDir(input:string){
 const path=input.trim().replace(/^"(.+)"$/,'$1').replaceAll('/','\\').replace(/\\+$/,'')
 if(!/^[a-z]:\\/i.test(path)||/(?:^|\\)\.{1,2}(?:\\|$)|[<>|"*?]/.test(path)||path.slice(2).includes(':'))throw Error('请选择本地的 Tela 目录或 tela.exe。')
 return path.replace(/\\tela\.exe$/i,'').replace(/\\bin$/i,'')
}
export type Local={root:string,exe:string,missing:string[],source:string}
export async function probe(path:string,api:PluginApi,source='本地'){
 const root=normalizeDir(path)
 if(!root.includes('\\'))return
 const binary=await locateEngine(root,api)
 if(!binary)return
 return {root,exe:binary.exe,missing:binary.missing,source}
}
const savedKey='local-tela-folders-v1'
export async function saved(api:PluginApi){
 const v=await api.storage.get<string[]>(savedKey)
 return Array.isArray(v)?v.filter(p=>typeof p==='string').slice(0,30):[]
}
export async function remember(api:PluginApi,path:string,add=true){
 const others=(await saved(api)).filter(p=>key(p)!==key(path))
 await api.storage.set(savedKey,add?[path,...others].slice(0,30):others)
}
export function apps(api:PluginApi){return api.apps.list().filter(a=>a.pluginId==='tela-h3')}
export async function scan(api:PluginApi,scope:'known'|'common'|'folder',folder='',stop=()=>false){
 if(api.meta.isRemoteServer())throw Error('请切回 Kano 本机工作区后查找 Tela。')
 const roots=new Map<string,{path:string,source:string}>()
 function add(path:string,source:string){
  try{
   const p=normalizeDir(path)
   if(!roots.has(key(p)))roots.set(key(p),{path:p,source})
  }catch{}
 }
 const parents=new Set<string>()
 for(const app of apps(api)){
  add(app.path,'Kano 应用')
  add(engineHome(app.path,app.params),'已配置')
  if(/^[a-z]:\\/i.test(app.path))parents.add(app.path.replace(/\\[^\\]+$/,''))
 }
 for(const p of await saved(api))add(p,'已收藏')
 if(scope==='common'){
  for(const drive of ['C:','D:','E:','F:']){
   for(const sub of ['','AI','Apps','Tools','Kano\\apps','Program Files','Downloads','Software','软件','下载']){
    parents.add(drive+'\\'+sub)
   }
  }
 }
 const children=async(path:string)=>{
  try{
   if(!await api.fs.isDir(path))return []
   return (await api.fs.listDir(path)).filter(e=>e.is_dir&&e.name&&!/[\\/:]/.test(e.name)&&!e.name.startsWith('.')&&!e.name.startsWith('$'))
  }catch{return []}
 }
 if(scope==='folder'){
  if(!/^[a-z]:\\/i.test(folder))throw Error('请选择本地搜索目录。')
  add(folder,'指定范围')
  parents.clear()
  for(const item of (await children(folder)).slice(0,180)){
   const next=join(folder,item.name)
   add(next,'指定范围')
   if(!/^(bin|models|windows|users|cache|node_modules|output|jobs|\.git)$/i.test(item.name))parents.add(next)
  }
 }
 if(scope!=='known'){
  for(const parent of parents){
   if(stop())break
   for(const item of await children(parent)){
    if(/tela/i.test(item.name))add(join(parent,item.name),'自动找到')
   }
  }
 }
 const found:Local[]=[]
 const dirs=Array.from(roots.values())
 for(let i=0;i<dirs.length&&!stop();i+=5){
  const batch=await Promise.all(dirs.slice(i,i+5).map(d=>probe(d.path,api,d.source).catch(()=>undefined)))
  for(const entry of batch)if(entry)found.push(entry)
 }
 return found
}
export async function useEngine(api:PluginApi,id:string,candidate:Local){
 const app=apps(api).find(a=>a.id===id)
 if(!app||!['stopped','error'].includes(app.status))throw Error('请先停止目标 Tela 应用，再切换引擎。')
 const current=await probe(candidate.root,api)
 if(!current||key(current.exe)!==key(candidate.exe)||current.missing.includes('tela.dll'))throw Error('引擎文件缺失或已变更，请重新检测。')
 const reset=key(current.root)===key(app.path)
 if(!await api.ui.confirm({title:reset?'恢复应用自带引擎':'确认使用本地引擎',message:app.name+' 将在下次启动时使用\n'+current.exe+'\n\n保留原有模型、任务和成片目录。请只使用可信来源的程序。',confirmText:reset?'恢复默认':'使用此引擎',cancelText:'取消'}))return false
 if(!['stopped','error'].includes(apps(api).find(a=>a.id===id)?.status||''))throw Error('应用已启动，未切换引擎。')
 await api.apps.setParam(id,'engineRoot',reset?'':current.root)
 return true
}

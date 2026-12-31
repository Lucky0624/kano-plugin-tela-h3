import assert from 'node:assert/strict'
import {createRenderer,nextTick} from 'vue'
import plugin from '../dist/entry.js'
globalThis.Document??=class{}
globalThis.ShadowRoot??=class{}

const node=tag=>({tag,props:{},children:[],text:'',value:'',checked:false,options:[],style:{},addEventListener(){},removeEventListener(){},setAttribute(){},removeAttribute(){},getRootNode(){return {activeElement:null}}})
const renderer=createRenderer({
 createElement:node,createText:t=>({...node('#text'),text:t}),createComment:()=>node('#comment'),
 patchProp(n,k,prev,value){n.props[k]=value;if(k==='value')n.value=value},
 insert(n,p,anchor){n.parent=p;p.children.splice(anchor?p.children.indexOf(anchor):p.children.length,0,n)},
 remove(n){if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1)},
 setText(n,t){n.text=t},setElementText(n,t){n.text=t;n.children=[]},
 parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1],
 insertStaticContent(t,p){const n=node('html');n.text=t;p.children.push(n);n.parent=p;return [n,n]}
})

const root='C:\\MockTela'
const host={gpus:[{vendor:'nvidia',name:'RTX 5060 Ti',memoryTotal:16*2**30}],memory:{total:32*2**30}}
const storage=new Map()
const files=new Map()
const dirs=new Set([
 root+'\\models',root+'\\models\\refmods',root+'\\models\\loras',root+'\\models\\diffusion_models',
 root+'\\output',root+'\\jobs',root+'\\workflows',root+'\\characters'
])
const sizes=new Map()
const putBin=(rel,size)=>{const p=root+'\\'+rel;files.set(p,'BIN');sizes.set(p,size)}
for(const p of ['bin\\tela.exe','bin\\tela.dll','bin\\ffmpeg.exe','bin\\ffprobe.exe'])putBin(p,1024)
putBin('models\\vae\\minimax_h3_audio_vae_fp32.safetensors',605254808)
putBin('models\\vae\\minimax_h3_video_vae_fp16.safetensors',5207808496)
putBin('models\\text_encoders\\qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',15687142551)
putBin('models\\diffusion_models\\Minimax-h3_SingularityV3_x_10ErosMaxRaw_ref2va_TurboFusion8s_pruned_int8_convrot.safetensors',21054892728)
putBin('models\\loras\\MMH3-RealismSlider-V1.safetensors',120000000)
putBin('models\\loras\\DetailSlider-V1.safetensors',90000000)

// Seed character linxia for incremental cache & workflow fallback test
const charData={
 id:'linxia-1',name:'林夏',role:'主角',traits:'26yo woman, wavy black hair',
 refmod:'',refmodStrength:0.9,keepFace:true,keepHair:true,keepOutfit:true,
 imageCount:1,updatedAt:1000,images:['data:image/png;base64,LX_IMG']
}
files.set(root+'\\characters\\index.json',JSON.stringify([{
 id:charData.id,name:charData.name,role:charData.role,traits:charData.traits,
 refmod:'',refmodStrength:0.9,keepFace:true,keepHair:true,keepOutfit:true,
 imageCount:1,updatedAt:1000
}]))
files.set(root+'\\characters\\linxia-1.json',JSON.stringify(charData))

// Seed workflow containing its own cast[]
files.set(root+'\\workflows\\wf-with-cast.json',JSON.stringify({
 format:'tela-h3/2',prompt:'林夏在雨夜窗边微笑。',reference:true,dual:false,size:'1152x640',frames:73,seed:300,random:false,
 audio:'forced',useSixPart:true,cast:[{characterId:'linxia-1',mode:'image',strength:1,keepFace:true,keepHair:true,keepOutfit:true}]
}))

const readCounts=new Map()
const openedFolders=[]
const posted=[]
const statuses=new Map()
let nextVid=1
const appInst={id:'v251app',path:root,pluginId:'tela-h3',status:'running',params:{...plugin.recipes[0].install.result.params}}
const api={
 app:{id:appInst.id,getInstance:()=>appInst,getParams:()=>appInst.params,start:async()=>{},switchTab:()=>{},setParam:async(k,v)=>{appInst.params[k]=v}},
 apps:{list:()=>[appInst]},
 system:{getSnapshot:()=>host},services:{list:()=>[]},
 storage:{get:async k=>storage.get(k),set:async(k,v)=>storage.set(k,structuredClone(v))},
 fs:{
  exists:async p=>files.has(p)||dirs.has(p),
  mkdir:async p=>{dirs.add(p)},
  isDir:async p=>dirs.has(p),
  stat:async p=>({size:sizes.get(p)??(files.get(p)?.length||0),is_dir:dirs.has(p)}),
  listDir:async p=>{
   const prefix=p.replace(/[\\/]$/,'')+'\\'
   const seen=new Map()
   for(const k of files.keys()){
    if(!k.startsWith(prefix))continue
    const rest=k.slice(prefix.length)
    const seg=rest.split('\\')[0]
    if(rest.includes('\\'))seen.set(seg,true)
    else if(!seen.has(seg))seen.set(seg,false)
   }
   return Array.from(seen.entries()).map(([name,is_dir])=>({name,is_dir}))
  },
  readFile:async p=>{
   readCounts.set(p,(readCounts.get(p)||0)+1)
   if(!files.has(p))throw Error('ENOENT '+p)
   return files.get(p)
  },
  writeFile:async(p,c)=>{files.set(p,c)},
  readTextFile:async p=>({content:files.get(p)||'',version:'1'}),
  saveTextFile:async(p,c)=>{files.set(p,c);return {content:c,version:'2'}},
  removeFile:async p=>{files.delete(p)},
  rename:async(a,b)=>{const v=files.get(a);files.delete(a);files.set(b,v||'MP4')},
  mediaFileUrl:p=>'file:///'+p.replaceAll('\\','/')
 },
 shell:{openFolder:async p=>{openedFolders.push(p)}},
 ui:{confirm:async()=>true,openFile:async()=>null,downloadTextFile(){},toast:{success(){},warning(){},info(){}}},
 http:{
  get:async url=>{
   if(url.endsWith('/health'))return {status_code:200,body:JSON.stringify({ok:true,ready:true,version:'0.6.3',abi_version:5,vram_loaded:true,jobs_in_progress:0,jobs_queued:0})}
   if(url.endsWith('/v1/models/default'))return {status_code:200,body:JSON.stringify({id:appInst.params.checkpoint,family:'h3'})}
   const m=url.match(/\/v1\/videos\/(vid_[0-9a-f_]+)$/i)
   if(m)return {status_code:200,body:JSON.stringify(statuses.get(m[1])||{id:m[1],status:'in_progress',progress:40})}
   return {status_code:404,body:'{}'}
  },
  postJson:async(url,body)=>{
   posted.push(body)
   const vid='vid_20261231_0000002'+(nextVid++)
   statuses.set(vid,{id:vid,status:'in_progress',progress:10})
   return {status_code:200,body:JSON.stringify({id:vid,status:'queued',progress:0})}
  }
 }
}

const studioTab=plugin.app.tabs.find(t=>t.id==='studio')
const tree=node('root')
const mounted=renderer.createApp(studioTab.component,{api,app:appInst})
mounted.mount(tree)
const settle=async(ms=25)=>{await new Promise(r=>setTimeout(r,ms));await nextTick()}
const flat=n=>[n,...n.children.flatMap(flat)]
const text=n=>flat(n).map(x=>x.text).join(' ')
const click=async(pred,label)=>{
 const btn=flat(tree).find(n=>n.tag==='button'&&pred(text(n).trim(),n))
 assert(btn,'Button not found: '+label)
 assert(!btn.props.disabled,'Button disabled: '+label)
 await btn.props.onClick({})
 await settle()
}
await settle(50)

const origFR=globalThis.FileReader
let frQueue=[]
globalThis.FileReader=class{readAsDataURL(){this.result=frQueue.shift();this.onload?.()}}

try{
 // 1. Incremental character cache: initial mount read linxia-1.json once; refreshing unchanged list must NOT re-read it
 assert.equal(readCounts.get(root+'\\characters\\linxia-1.json'),1)
 await click(t=>t.startsWith('角色库'),'角色库 tab')
 assert.equal(readCounts.get(root+'\\characters\\linxia-1.json'),1,'Unchanged character should stay cached without re-reading JSON')

 // 2. Output folder button fallback when project dir does not exist yet
 await click(t=>t.startsWith('拍镜头'),'拍镜头 tab')
 const projIn=flat(tree).find(n=>n.tag==='input'&&n.props.placeholder==='如 ep01')
 projIn.props['onUpdate:modelValue']('ep99-new')
 await settle()
 await click(t=>t.includes('成片目录'),'成片目录 button')
 assert.equal(openedFolders.at(-1),root+'\\output','Missing project dir should fall back to output root')

 // 3. Workflow fallback to its own cast[] when shoot view has no cast selected
 await click(t=>t.startsWith('工作流'),'工作流 tab')
 const flowCheck=flat(tree).find(n=>n.tag==='input'&&n.props.type==='checkbox')
 await flowCheck.props.onChange({})
 await settle()
 await click(t=>t.includes('批量入队连跑（1 条）'),'入队带自带角色工作流')
 assert.equal(posted.length,1)
 assert.equal(posted[0].input_reference,'data:image/png;base64,LX_IMG','Should fall back to workflow cast[] image')
 assert.equal(posted[0].audio,'forced','Should preserve audio=forced from workflow')
 assert(posted[0].prompt.includes('<Subject 1>'))

 // Complete job 1 so we can submit a new one immediately
 const vid1='vid_20261231_00000021'
 files.set(root+'\\jobs\\'+vid1+'.mp4','MP4')
 statuses.set(vid1,{id:vid1,status:'completed',progress:100})
 await click(t=>t.trim()==='刷新','刷新完成第1条')

 // 4. Multi-ref images + 2 reference videos + swap <Video 1>/<Video 2> + out-of-range check + CFG>1 guard + multi-LoRA options[]
 const fileInputs=flat(tree).filter(n=>n.tag==='input'&&n.props.type==='file')
 assert.equal(fileInputs.length,2,'Expected image input and video input in Shoot view')
 // Add 1 image
 frQueue=['data:image/png;base64,BASE_PIC']
 fileInputs[0].props.onChange({target:{files:[{type:'image/png',size:100}],value:'x'}})
 await settle()
 // Add 2 MP4 motion videos
 frQueue=['data:video/mp4;base64,VID_A','data:video/mp4;base64,VID_B']
 fileInputs[1].props.onChange({target:{files:[{type:'video/mp4',name:'dance1.mp4',size:2000},{type:'video/mp4',name:'dance2.mp4',size:2500}],value:'x'}})
 await settle()
 assert(text(tree).includes('添加动作参考视频 (2/3)'))

 // Swap Video 1 & Video 2 and verify two-phase tag remap
 const promptArea=flat(tree).find(n=>n.tag==='textarea'&&String(n.props.placeholder||'').includes('<Picture 1>'))
 promptArea.props['onUpdate:modelValue']('动作跟 <Video 1>，运镜跟 <Video 2>')
 await settle()
 const vidRows=flat(tree).filter(n=>String(n.props.class||'').includes('th-vidrow'))
 assert.equal(vidRows.length,2)
 const swapDown=flat(vidRows[0]).find(n=>n.tag==='button'&&text(n).trim()==='↓')
 await swapDown.props.onClick({});await settle()
 assert.equal(promptArea.value,'动作跟 <Video 2>，运镜跟 <Video 1>')

 // Check out-of-range <Video 3> rejected cleanly
 promptArea.props['onUpdate:modelValue']('参考 <Video 3> 动作')
 await settle()
 const submitBtn=flat(tree).find(n=>n.tag==='button'&&String(n.props.class||'').includes('th-go')&&String(n.props.class||'').includes('th-primary'))
 await submitBtn.props.onClick({});await settle()
 assert(text(tree).includes('仅添加了 2 段参考视频'))

 // Check CFG > 1 without promptNeg rejected cleanly
 promptArea.props['onUpdate:modelValue']('按照 <Video 1> 复刻拉伸丝袜的动作')
 const cfgInput=flat(tree).find(n=>n.tag==='input'&&n.props.type==='number'&&n.props.step==='0.5')
 cfgInput.props['onUpdate:modelValue'](2)
 await settle()
 await submitBtn.props.onClick({});await settle()
 assert(text(tree).includes('CFG 大于 1 时必须填写负向提示词'))

 // Fill negative prompt + clearStartupLora + add 2 stacked LoRAs!
 const negArea=flat(tree).find(n=>n.tag==='textarea'&&String(n.props.placeholder||'').includes('不希望出现'))
 negArea.props['onUpdate:modelValue']('blurry, distorted')
 const clearChk=flat(tree).find(n=>n.tag==='input'&&n.props.type==='checkbox'&&text(n.parent).includes('先清除启动默认 LoRA'))
 clearChk.props['onUpdate:modelValue'](true)
 const loraSel=flat(tree).find(n=>n.tag==='select'&&n.props['aria-label']==='选择任务 LoRA')
 loraSel.props['onUpdate:modelValue']('MMH3-RealismSlider-V1.safetensors');await settle()
 await click(t=>t==='＋ 添加','添加第1个 LoRA')
 loraSel.props['onUpdate:modelValue']('DetailSlider-V1.safetensors');await settle()
 await click(t=>t==='＋ 添加','添加第2个 LoRA')

 // Submit and inspect exact official Tela 0.6.3 HTTP payload!
 await submitBtn.props.onClick({});await settle()
 assert.equal(posted.length,2)
 const req=posted[1]
 assert.equal(req.lora,undefined,'No top-level lora field allowed')
 assert.equal(req.prompt_neg,undefined,'No top-level prompt_neg field allowed')
 assert.deepEqual(req.options,[
  'lora=none',
  'lora=MMH3-RealismSlider-V1.safetensors:0.75:branch',
  'lora=DetailSlider-V1.safetensors:0.75:branch',
  'prompt-neg=blurry, distorted'
 ])
 // refs[] should contain [base image, swapped vidB, swapped vidA]
 assert.deepEqual(req.refs,['data:image/png;base64,BASE_PIC','data:video/mp4;base64,VID_B','data:video/mp4;base64,VID_A'])
 // Motion mimic 6-section prompt should include <MotionGuide 1> and do NOT inherit instruction
 assert(req.prompt.includes('subject_definitions:'))
 assert(req.prompt.includes('<MotionGuide 1>'))
 assert(req.prompt.includes('do NOT inherit'))
 assert(req.prompt.includes('<Subject 1>'))
}finally{
 globalThis.FileReader=origFR
 mounted.unmount()
}

console.log('PASS v2.5.1: options[] LoRA/RefMod/prompt-neg, multi-LoRA stack, CFG>1 guard, <Video N> motion mimic + remap, output fallback, workflow cast fallback & char cache')

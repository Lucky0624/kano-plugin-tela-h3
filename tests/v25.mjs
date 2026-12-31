import assert from 'node:assert/strict'
import {createRenderer,nextTick} from 'vue'
import plugin from '../dist/entry.js'
globalThis.Document??=class{}
globalThis.ShadowRoot??=class{}

// 1. Plan B 3-Tab layout verification
{
 const tabs=plugin.app.tabs.map(t=>({id:t.id,label:t.label,order:t.order})).sort((a,b)=>a.order-b.order)
 assert.deepEqual(tabs,[
  {id:'studio',label:'创作台',order:5},
  {id:'environment',label:'环境与模型',order:25},
  {id:'native',label:'原生与调试',order:45}
 ],'Expected exact 3-tab Plan B layout without standalone flows tab')
 assert.equal(plugin.recipes[0].version,'2.5.1')
}

// 2. Studio end-to-end: Character Library CRUD, multi-character cast ordering + tag remap,
//    H3 6-part prompt assembly, project-scoped archive, refmod payload, 9-image cap,
//    and Workflow multi-select batch enqueue with active cast!
{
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

 const root='E:\\AI\\Tela'
 const host={gpus:[{vendor:'nvidia',name:'RTX 5060 Ti',memoryTotal:16*2**30}],memory:{total:32*2**30}}
 const storage=new Map()
 const files=new Map()
 const dirs=new Set([
  root+'\\models',root+'\\models\\refmods',root+'\\models\\loras',root+'\\models\\diffusion_models',
  root+'\\output',root+'\\jobs',root+'\\workflows',root+'\\characters'
 ])
 const putFile=(p,content)=>{
  files.set(p,typeof content==='string'?content:String(content))
 }
 const sizes=new Map()
 const putBin=(rel,size)=>{const p=root+'\\'+rel;files.set(p,'BIN');sizes.set(p,size)}
 for(const p of ['bin\\tela.exe','bin\\tela.dll','bin\\ffmpeg.exe','bin\\ffprobe.exe'])putBin(p,1024)
 putBin('models\\vae\\minimax_h3_audio_vae_fp32.safetensors',605254808)
 putBin('models\\vae\\minimax_h3_video_vae_fp16.safetensors',5207808496)
 putBin('models\\text_encoders\\qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',15687142551)
 putBin('models\\diffusion_models\\Minimax-h3_SingularityV3_x_10ErosMaxRaw_ref2va_TurboFusion8s_pruned_int8_convrot.safetensors',21054892728)
 putBin('models\\refmods\\chenyu.safetensors',512000)

 // Seed 2 saved workflows (1 legacy tela-h3/1 + 1 tela-h3/2)
 putFile(root+'\\workflows\\01-靠窗等人.json',JSON.stringify({
  format:'tela-h3/1',prompt:'林夏靠在窗边等待，看向咖啡杯。',reference:true,dual:false,size:'1152x640',frames:73,seed:100,random:false,audio:true
 }))
 putFile(root+'\\workflows\\02-推门入场.json',JSON.stringify({
  format:'tela-h3/2',project:'ep01',label:'s02',prompt:'林夏抬头，陈宇推门走进来微笑挥手。',reference:true,dual:false,size:'1152x640',frames:73,seed:200,random:false,audio:true,useSixPart:true,soundscape:'Door chime and cafe chatter.'
 }))

 const posted=[]
 const statuses=new Map()
 const renamed=[]
 let nextVid=1
 const appInst={id:'v25app',path:root,pluginId:'tela-h3',status:'running',params:{...plugin.recipes[0].install.result.params}}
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
   readFile:async p=>{if(!files.has(p))throw Error('ENOENT '+p);return files.get(p)},
   writeFile:async(p,c)=>{files.set(p,c)},
   readTextFile:async p=>({content:files.get(p)||'',version:'1'}),
   saveTextFile:async(p,c)=>{files.set(p,c);return {content:c,version:'2'}},
   removeFile:async p=>{files.delete(p)},
   rename:async(a,b)=>{renamed.push([a,b]);const v=files.get(a);files.delete(a);files.set(b,v||'MP4')},
   mediaFileUrl:p=>'file:///'+p.replaceAll('\\','/')
  },
  shell:{openFolder:async()=>{}},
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
    const vid='vid_20261231_0000001'+(nextVid++)
    statuses.set(vid,{id:vid,status:'in_progress',progress:10})
    return {status_code:200,body:JSON.stringify({id:vid,status:'queued',progress:0})}
   }
  }
 }

 const studioTab=plugin.app.tabs.find(t=>t.id==='studio')
 const tree=node('root')
 const mounted=renderer.createApp(studioTab.component,{api,app:appInst})
 mounted.mount(tree)
 const settle=async(ms=20)=>{await new Promise(r=>setTimeout(r,ms));await nextTick()}
 const flat=n=>[n,...n.children.flatMap(flat)]
 const text=n=>flat(n).map(x=>x.text).join(' ')
 const click=async(pred,label)=>{
  const btn=flat(tree).find(n=>n.tag==='button'&&pred(text(n).trim(),n))
  assert(btn,'Button not found: '+label)
  assert(!btn.props.disabled,'Button disabled: '+label)
  await btn.props.onClick({})
  await settle()
 }
 await settle(40)

 const origFR=globalThis.FileReader
 let frQueue=[]
 globalThis.FileReader=class{readAsDataURL(){this.result=frQueue.shift();this.onload?.()}}

 try{
  // Switch to Character Library sub-view and create Character 1 (林夏, image mode)
  await click(t=>t.startsWith('角色库'),'角色库 tab')
  assert(text(tree).includes('我的角色库'))
  const nameIn=flat(tree).find(n=>n.tag==='input'&&n.props.placeholder==='如 林夏')
  const traitsIn=flat(tree).find(n=>n.tag==='textarea'&&String(n.props.placeholder||'').includes('26岁'))
  const charFile=flat(tree).find(n=>n.tag==='input'&&n.props.type==='file')
  nameIn.props['onUpdate:modelValue']('林夏')
  traitsIn.props['onUpdate:modelValue']('26yo East Asian woman, wavy black hair')
  frQueue=['data:image/png;base64,LX01']
  charFile.props.onChange({target:{files:[{type:'image/png',size:120}],value:'x'}})
  await settle()
  await click(t=>t==='保存角色','保存角色 林夏')
  assert(text(tree).includes('已保存角色「林夏」'))

  // Create Character 2 (陈宇, bound to refmod chenyu.safetensors)
  await click(t=>t.includes('新建角色'),'新建角色')
  const nameIn2=flat(tree).find(n=>n.tag==='input'&&n.props.placeholder==='如 林夏')
  const traitsIn2=flat(tree).find(n=>n.tag==='textarea'&&String(n.props.placeholder||'').includes('26岁'))
  const rmSel=flat(tree).find(n=>n.tag==='select'&&text(n).includes('不绑定'))
  assert(text(rmSel).includes('chenyu'),'Scanned RefMod should appear in dropdown')
  nameIn2.props['onUpdate:modelValue']('陈宇')
  traitsIn2.props['onUpdate:modelValue']('28yo East Asian man, grey coat')
  rmSel.props['onUpdate:modelValue']('chenyu.safetensors')
  await settle()
  await click(t=>t==='保存角色','保存角色 陈宇')
  assert(text(tree).includes('已保存角色「陈宇」'))
  assert(files.has(root+'\\characters\\index.json'),'Character index should persist on disk')

  // Add both characters to current shot
  const addBtns=flat(tree).filter(n=>n.tag==='button'&&text(n).trim()==='加入当前镜头')
  assert.equal(addBtns.length,2)
  await addBtns[0].props.onClick({});await settle()
  await click(t=>t.startsWith('角色库'),'角色库 tab 2')
  const addBtns2=flat(tree).filter(n=>n.tag==='button'&&text(n).trim()==='加入当前镜头')
  await addBtns2[1].props.onClick({});await settle()
  // Both cast slots visible in Shoot view
  assert(text(tree).includes('出场人物（2/4）'))

  // Add 2 extra reference images and swap their order to test <Picture N> auto-remapping!
  // Note: 1 char image is already slot <Picture 1>, so extra images are <Picture 2> and <Picture 3>.
  const extraFile=flat(tree).find(n=>n.tag==='input'&&n.props.type==='file')
  frQueue=['data:image/png;base64,EX_A','data:image/png;base64,EX_B']
  extraFile.props.onChange({target:{files:[{type:'image/png',size:80},{type:'image/png',size:80}],value:'x'}})
  await settle()
  assert(text(tree).includes('添加参考图 (3/9)'))

  const promptArea=flat(tree).find(n=>n.tag==='textarea'&&String(n.props.placeholder||'').includes('<Picture 1>'))
  promptArea.props['onUpdate:modelValue']('比较 <Picture 2> 和 <Picture 3> 的场景灯光')
  await settle()
  // Move extra image #1 (slot 2) down -> swaps <Picture 2> and <Picture 3> without collision!
  const refCards=flat(tree).filter(n=>String(n.props.class||'').includes('th-refcard'))
  assert.equal(refCards.length,2)
  const moveDownBtn=flat(refCards[0]).find(n=>n.tag==='button'&&text(n).trim()==='↓')
  await moveDownBtn.props.onClick({});await settle()
  assert.equal(promptArea.value,'比较 <Picture 3> 和 <Picture 2> 的场景灯光','Swapping refs should cleanly remap <Picture N> tags')

  // Test Workflows sub-view: multi-select both saved workflows and batch-enqueue with active cast!
  await click(t=>t.startsWith('工作流'),'工作流 tab')
  assert(text(tree).includes('我的工作流 · 2'))
  const flowChecks=flat(tree).filter(n=>n.tag==='input'&&n.props.type==='checkbox')
  assert.equal(flowChecks.length,2)
  await flowChecks[0].props.onChange({})
  await flowChecks[1].props.onChange({})
  await settle()
  await click(t=>t.includes('批量入队连跑（2 条）'),'多选工作流批量入队')

  assert.equal(posted.length,1,'Only first workflow job should dispatch immediately')
  // Verify H3 6-part prompt assembled with BOTH Subject 1 and Subject 2 + RefMod!
  assert(posted[0].prompt.includes('subject_definitions:'),'Should auto-assemble H3 6-part prompt')
  assert(posted[0].prompt.includes('<Subject 1>'),'Should bind first cast slot')
  assert(posted[0].prompt.includes('<Subject 2>'),'Should bind second cast slot')
  assert.equal(posted[0].refmod,undefined,'refmod must be sent inside options[], not top-level')
  assert(Array.isArray(posted[0].options)&&posted[0].options.includes('refmod=chenyu.safetensors:0.9'),'Should send refmod via official options[] contract')
  assert.equal(posted[0].refs.length,3,'Should send 1 character image + 2 extra images')

  // Complete first job -> verify archive into project? No project on first job, check phase === 'completed'
  const vid1='vid_20261231_00000011'
  files.set(root+'\\jobs\\'+vid1+'.mp4','MP4')
  statuses.set(vid1,{id:vid1,status:'completed',progress:100})
  await click(t=>t.trim()==='刷新','刷新完成第1条')
  const stored1=storage.get('studio-jobs-v1-v25app')
  const j1=stored1.find(j=>j.id===vid1)
  assert.equal(j1.state,'done')
  assert.equal(j1.phase,'completed','Completed job should set phase=completed')

  // Job 2 (from 02-推门入场.json with project='ep01', label='s02') should auto-dispatch!
  assert.equal(posted.length,2,'Second workflow job should auto-dispatch')
  const vid2='vid_20261231_00000012'
  files.set(root+'\\jobs\\'+vid2+'.mp4','MP4')
  statuses.set(vid2,{id:vid2,status:'completed',progress:100})
  await click(t=>t.trim()==='刷新','刷新完成第2条')
  assert(renamed.some(([,dst])=>dst===root+'\\output\\ep01\\s02-'+vid2+'.mp4'),'Should archive into project subdirectory output/ep01/s02-<vid>.mp4')
  assert(files.has(root+'\\output\\ep01\\s02-'+vid2+'.mp4'))

  // Ensure deleting character cleans index.json
  await click(t=>t.startsWith('角色库'),'角色库 tab delete')
  const delBtn=flat(tree).find(n=>n.tag==='button'&&text(n).trim()==='删除')
  await delBtn.props.onClick({});await settle()
  assert.equal(JSON.parse(files.get(root+'\\characters\\index.json')).length,1)
 }finally{
  globalThis.FileReader=origFR
  mounted.unmount()
 }
}

console.log('PASS v2.5.0: 3-tab Plan B layout, character library CRUD, tag auto-remap, H3 6-part multi-cast + RefMod, project archive & multi-workflow batch')

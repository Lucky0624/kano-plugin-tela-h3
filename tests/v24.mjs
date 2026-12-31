import assert from 'node:assert/strict'
import {createRenderer,nextTick} from 'vue'
import plugin from '../dist/entry.js'
globalThis.Document??=class{}
globalThis.ShadowRoot??=class{}

const strategy=plugin.app.launchProvider.strategy
const root='E:\\AI\\Tela'
const gpu={vendor:'nvidia',name:'RTX 5060 Ti',memoryTotal:16*2**30}
const host={gpus:[gpu],memory:{total:32*2**30}}

// 1. Custom H3 checkpoint + auto DiT quant (int4->w4a8, nvfp4->nvfp4, bf16->bf16) + custom LoRA + preset
{
 const files=new Map()
 const file=(rel,size=1024)=>files.set(root+'\\'+rel,size)
 for(const p of ['bin\\tela.exe','bin\\tela.dll','bin\\ffmpeg.exe','bin\\ffprobe.exe'])file(p)
 file('models\\vae\\minimax_h3_audio_vae_fp32.safetensors',605254808)
 file('models\\vae\\minimax_h3_video_vae_fp16.safetensors',5207808496)
 file('models\\text_encoders\\qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',15687142551)
 file('models\\diffusion_models\\minimax_h3_singularity_v4_int4.safetensors',11773627872)
 file('models\\loras\\minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',1956193000)
 file('models\\loras\\KungFu_MiniMaxH3_LoRA_step4500.safetensors',150000000)
 file('presets\\anyflow2-ref2va.txt',256)

 const params={...plugin.recipes[0].install.result.params,customCheckpoint:'minimax_h3_singularity_v4_int4.safetensors',customLora:'KungFu_MiniMaxH3_LoRA_step4500.safetensors',customLoraStrength:0.8,customLoraMode:'fold'}
 const app={id:'v24',path:root,pluginId:'tela-h3',params}
 const api={
  system:{getSnapshot:()=>host},services:{list:()=>[]},launch:{checkHttpPort:async()=>[]},
  fs:{exists:async p=>files.has(p),stat:async p=>({size:files.get(p),is_dir:false}),mkdir:async()=>{},isDir:async()=>false,listDir:async()=>[]}
 }

 const errs=await strategy.preflight({app,host,params},api)
 assert.deepEqual(errs.filter(x=>x.severity==='error'),[])
 const plan=await strategy.compile({app,host,params},api)
 assert(plan.args.includes('minimax_h3_singularity_v4_int4.safetensors'))
 assert(plan.args.includes('dit=w4a8'),'INT4 checkpoint should auto-select dit=w4a8')
 assert(plan.args.includes('minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors:0.75:branch'))
 assert(plan.args.includes('KungFu_MiniMaxH3_LoRA_step4500.safetensors:0.8:fold'))

 // Preset mode should pass --preset and skip hardcoded --steps/--sampler
 params.preset='anyflow2-ref2va'
 const presetPlan=await strategy.compile({app,host,params},api)
 assert(presetPlan.args.includes('--preset')&&presetPlan.args.includes('anyflow2-ref2va'))
 assert(!presetPlan.args.includes('--steps'))
 assert(presetPlan.args.includes('KungFu_MiniMaxH3_LoRA_step4500.safetensors:0.8:fold'))
 assert(!presetPlan.args.some(a=>a.includes('turbo_8step')),'Preset mode should not force Turbo LoRA')

 // Missing custom LoRA should fail preflight
 params.customLora='missing_lora.safetensors'
 const errs2=(await strategy.preflight({app,host,params},api)).filter(x=>x.severity==='error')
 assert(errs2.some(x=>x.message.includes('外挂 LoRA')))
}

// 2. ModelProvider set-default allows arbitrary H3 .safetensors + set-lora works
{
 const written=[]
 const toast=[]
 const mp=plugin.app.modelProvider
 assert(mp.getActions().some(a=>a.id==='set-lora'))
 const api={
  apps:{setParam:async(id,k,v)=>written.push([id,k,v])},
  ui:{toast:{info:(...a)=>toast.push(['info',...a]),success:(...a)=>toast.push(['success',...a])}}
 }
 await mp.executeAction({id:'app1'},{categoryId:'diffusion_models',fileName:'custom_h3_v2.safetensors'},'set-default',api)
 assert.deepEqual(written,[['app1','customCheckpoint','custom_h3_v2.safetensors']])
 await mp.executeAction({id:'app1'},{categoryId:'loras',fileName:'style_h3.safetensors'},'set-lora',api)
 assert.deepEqual(written.at(-1),['app1','customLora','style_h3.safetensors'])
}

// 3. Studio batch queue + multi-ref + label archive naming + auto-dispatch next pending + unknown H3 model status
{
 const node=tag=>({tag,props:{},children:[],text:'',value:'',checked:false,options:[],style:{},addEventListener(){},removeEventListener(){},setAttribute(){},removeAttribute(){},getRootNode(){return {activeElement:null}}})
 const renderer=createRenderer({
  createElement:node,createText:t=>({...node('#text'),text:t}),createComment:()=>node('#comment'),
  patchProp(n,k,prev,value){n.props[k]=value;if(k==='value')n.value=value},insert(n,p,anchor){n.parent=p;p.children.splice(anchor?p.children.indexOf(anchor):p.children.length,0,n)},
  remove(n){if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1)},
  setText(n,t){n.text=t},setElementText(n,t){n.text=t;n.children=[]},
  parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1],
  insertStaticContent(t,p){const n=node('html');n.text=t;p.children.push(n);n.parent=p;return [n,n]}
 })
 const storage=new Map()
 const fsFiles=new Map()
 for(const p of ['bin\\tela.exe','bin\\tela.dll','bin\\ffmpeg.exe','bin\\ffprobe.exe',
  'models\\vae\\minimax_h3_audio_vae_fp32.safetensors',
  'models\\vae\\minimax_h3_video_vae_fp16.safetensors',
  'models\\text_encoders\\qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
  'models\\diffusion_models\\custom_h3_v2.safetensors'])fsFiles.set(root+'\\'+p,15687142551)
 fsFiles.set(root+'\\models\\vae\\minimax_h3_audio_vae_fp32.safetensors',605254808)
 fsFiles.set(root+'\\models\\vae\\minimax_h3_video_vae_fp16.safetensors',5207808496)

 const posted=[]
 let nextVid=1
 const statuses=new Map()
 const renamed=[]
 const appInst={id:'studio1',path:root,pluginId:'tela-h3',status:'running',params:{...plugin.recipes[0].install.result.params,customCheckpoint:'custom_h3_v2.safetensors'}}
 const api={
  app:{
   id:'studio1',getInstance:()=>appInst,getParams:()=>appInst.params,start:async()=>{},switchTab:()=>{},
   setParam:async(k,v)=>{appInst.params[k]=v}
  },
  apps:{list:()=>[appInst]},
  system:{getSnapshot:()=>host},services:{list:()=>[]},
  storage:{get:async k=>storage.get(k),set:async(k,v)=>storage.set(k,structuredClone(v))},
  fs:{
   exists:async p=>fsFiles.has(p),mkdir:async()=>{},stat:async p=>({size:fsFiles.get(p)||0,is_dir:false}),
   isDir:async p=>p.endsWith('loras')||p.endsWith('diffusion_models')||p.endsWith('output'),
   listDir:async p=>p.endsWith('loras')?[{name:'KungFu_H3.safetensors',is_dir:false}]:[],
   rename:async(a,b)=>{renamed.push([a,b]);fsFiles.delete(a);fsFiles.set(b,999)},
   mediaFileUrl:p=>'file:///'+p.replaceAll('\\','/')
  },
  shell:{openFolder:async()=>{}},
  ui:{confirm:async()=>true,toast:{success(){},warning(){},info(){}}},
  http:{
   get:async url=>{
    if(url.endsWith('/health'))return {status_code:200,body:JSON.stringify({ok:true,ready:true,version:'0.6.3',abi_version:5,vram_loaded:true,jobs_in_progress:0,jobs_queued:0})}
    if(url.endsWith('/v1/models/default'))return {status_code:200,body:JSON.stringify({id:'custom_h3_v2.safetensors',family:'h3'})}
    const m=url.match(/\/v1\/videos\/(vid_[0-9a-f_]+)$/i)
    if(m)return {status_code:200,body:JSON.stringify(statuses.get(m[1])||{id:m[1],status:'in_progress',progress:35})}
    return {status_code:404,body:'{}'}
   },
   postJson:async(url,body)=>{
    posted.push(body)
    const vid='vid_20261231_0000000'+(nextVid++)
    statuses.set(vid,{id:vid,status:'in_progress',progress:10})
    return {status_code:200,body:JSON.stringify({id:vid,status:'queued',progress:0})}
   }
  }
 }

 const studioTab=plugin.app.tabs.find(t=>t.id==='studio')
 const tree=node('root')
 const mounted=renderer.createApp(studioTab.component,{api,app:appInst})
 mounted.mount(tree)
 const settle=async()=>{await new Promise(r=>setTimeout(r,20));await nextTick()}
 const flat=n=>[n,...n.children.flatMap(flat)]
 const text=n=>flat(n).map(x=>x.text).join(' ')
 await settle()
 assert(text(tree).includes('custom_h3_v2'),'Studio should display arbitrary H3 model name')

 // Paste 2 storyboard lines into batch textarea and enqueue
 const batchArea=flat(tree).find(n=>n.tag==='textarea'&&String(n.props.placeholder||'').includes('ep01-s01'))
 assert(batchArea,'Batch storyboard textarea not found')
 batchArea.props['onUpdate:modelValue']('ep01-s01 | 女孩靠窗看雨\nep01-s02 | 门铃响起转身走去')
 await settle()
 const batchBtn=flat(tree).find(n=>n.tag==='button'&&text(n).includes('入队连跑（2 条）'))
 assert(batchBtn&&!batchBtn.props.disabled,'Batch enqueue button should be enabled for 2 items')
 await batchBtn.props.onClick({})
 await settle()

 assert.equal(posted.length,1,'Only first job should be dispatched immediately')
 assert.equal(posted[0].prompt,'女孩靠窗看雨')
 assert(text(tree).includes('待发队列 1 条'))

 // Complete first job and refresh -> should archive with label prefix AND auto-dispatch second job!
 const firstId='vid_20261231_00000001'
 fsFiles.set(root+'\\jobs\\'+firstId+'.mp4',1000)
 statuses.set(firstId,{id:firstId,status:'completed',progress:100})
 const refreshBtn=flat(tree).find(n=>n.tag==='button'&&text(n).trim()==='刷新')
 await refreshBtn.props.onClick({})
 await settle()

 assert.equal(renamed.length,1)
 assert(renamed[0][1].endsWith('\\output\\ep01-s01-'+firstId+'.mp4'),'Archive should include shot label prefix')
 assert.equal(posted.length,2,'Second pending job should auto-dispatch right after first completes')
 assert.equal(posted[1].prompt,'门铃响起转身走去')

 // Verify batch count + custom LoRA can still be enqueued WHILE job #2 is active
 const promptArea=flat(tree).find(n=>n.tag==='textarea'&&String(n.props.placeholder||'').includes('<Picture 1>'))
 promptArea.props['onUpdate:modelValue']('镜头三：窗外霓虹闪烁')
 await settle()
 const goBtn=flat(tree).find(n=>n.tag==='button'&&text(n).includes('加入待发队列'))
 assert(goBtn&&!goBtn.props.disabled,'Submit button must stay enabled while active job is running')
 await goBtn.props.onClick({})
 await settle()
 assert(text(tree).includes('待发队列 1 条'))

 // Test pause / resume queue button
 const pauseBtn=flat(tree).find(n=>n.tag==='button'&&text(n).trim()==='暂停派发')
 assert(pauseBtn,'Pause button should be visible when pending jobs exist')
 await pauseBtn.props.onClick({})
 await settle()
 assert(text(tree).includes('已暂停自动派发'))
 const resumeBtn=flat(tree).find(n=>n.tag==='button'&&text(n).trim()==='继续派发')
 await resumeBtn.props.onClick({})
 await settle()

 // Test cancel pending job button
 const removePendingBtn=flat(tree).find(n=>n.tag==='button'&&text(n).includes('移出 #1'))
 assert(removePendingBtn,'Remove pending job button should be present')
 await removePendingBtn.props.onClick({})
 await settle()
 assert(!text(tree).includes('待发队列 1 条'))
 assert(text(tree).includes('已移出待发队列'))

 // Test multi-ref + <Picture N> validation via Studio DOM: add 2 pictures via FileReader mock and submit
 const origFR=globalThis.FileReader
 try{
  globalThis.FileReader=class{
   readAsDataURL(f){this.result='data:image/png;base64,'+f.mockB64;this.onload?.()}
  }
  const fileInput=flat(tree).find(n=>n.tag==='input'&&n.props.type==='file')
  assert(fileInput,'Multi-ref file input not found')
  fileInput.props.onChange({target:{files:[{type:'image/png',size:100,mockB64:'AAA='},{type:'image/png',size:100,mockB64:'BBB='}],value:'x'}})
  await settle()
  assert(text(tree).includes('添加参考图 (2/9)'))

  // Out-of-range <Picture 3> should show error alert and not enqueue
  promptArea.props['onUpdate:modelValue']('<Picture 3> 超出数量限制')
  await settle()
  await goBtn.props.onClick({})
  await settle()
  assert(text(tree).includes('仅添加了 2 张参考图'))

  // Valid <Picture 1> + <Picture 2> should enqueue and dispatch with refs[] once active job finishes
  promptArea.props['onUpdate:modelValue']('<Picture 1> 与 <Picture 2> 同框对话')
  await settle()
  await goBtn.props.onClick({})
  await settle()
  assert(text(tree).includes('待发队列 1 条'))

  // Complete job #2 so multi-ref job #3 auto-dispatches
  const secondId='vid_20261231_00000002'
  fsFiles.set(root+'\\jobs\\'+secondId+'.mp4',1000)
  statuses.set(secondId,{id:secondId,status:'completed',progress:100})
  await refreshBtn.props.onClick({})
  await settle()

  assert.equal(posted.length,3)
  assert.deepEqual(posted[2].refs,['data:image/png;base64,AAA=','data:image/png;base64,BBB='])
  assert.equal(posted[2].input_reference,undefined)
 }finally{globalThis.FileReader=origFR}

 mounted.unmount()
}

console.log('PASS v2.4.0: custom H3 checkpoints, auto quant, custom LoRA, presets, model provider, batch queue, multi-ref & auto-dispatch')

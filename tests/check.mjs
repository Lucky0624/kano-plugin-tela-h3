import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import plugin from '../dist/entry.js'
const root='D:\\测试 安装',id='sample'
const recipe=plugin.recipes[0],strategy=plugin.app.launchProvider.strategy
assert.equal(recipe.pluginId,'tela-h3')
const actions=plugin.app.actions.map(a=>a.id)
assert.equal(new Set(actions).size,actions.length)
assert(!actions.includes('output'),'output is registered by the Kano asset gallery')
for(const opt of recipe.variables[0].options){
 const steps=recipe.install.steps.filter(s=>!s.when||s.when.varEquals.value===opt.value).flatMap(s=>s.steps||[s])
 assert.deepEqual(steps.map(s=>s.type),['download','archive.extract','download','archive.extract'])
 for(const n of [0,2]){
  assert.equal(steps[n].params.path,steps[n+1].params.path)
  assert.match(steps[n].params.url,/^https:\/\//)
  assert.match(steps[n].params.sha256,/^[0-9a-f]{64}$/)
 }
 assert(steps[0].params.url.endsWith(opt.value+'.zip'))
 assert.equal(steps[3].params.strip_components,1)
}
const params={...recipe.install.result.params}
const app={id,path:root,pluginId:'tela-h3',params}
const gpu={vendor:'nvidia',name:'RTX 5060 Ti',memoryTotal:16*2**30}
const host={gpus:[gpu],memory:{total:32*2**30}}
const facts={app,host,params},data=new Map(),files=new Map(),hooks=[]
const file=(name,size=1)=>files.set(root+'\\'+name,size)
const api={
 system:{getSnapshot:()=>host},services:{list:()=>[],provide:(token,impl)=>{assert.equal(token.id,'tela-h3:native-v1');assert.equal(Object.keys(impl.routes).length,20)}},app:{setParam:(k,v)=>params[k]=v},
 fs:{exists:async p=>files.has(p),mkdir:async p=>files.set(p,0),stat:async p=>({size:files.get(p),is_dir:false})},
 launch:{checkHttpPort:async()=>[]},onDispose:f=>hooks.push(f),apps:{list:()=>[]},
 storage:{get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)},
 ui:{toast:{info(){},warning(){assert.fail('unexpected warning')}},openPage:async page=>{assert.equal(page,'engines');opened++},previewRecipe:async()=>assert.fail('automatic download preview')}
}
let opened=0
await plugin.activate(api)
await sleep(1650)
hooks.splice(0).forEach(f=>f())
assert.equal(opened,1)
await plugin.activate(api)
await sleep(1650)
hooks.splice(0).forEach(f=>f())
assert.equal(opened,1)
data.clear()
api.apps.list=()=>[app]
await plugin.activate(api)
await sleep(1650)
hooks.splice(0).forEach(f=>f())
assert.equal(opened,1)
file('bin\\tela.exe')
file('bin\\tela.dll')
for(const v of ['ffmpeg','ffprobe'])file('ffmpeg\\bin\\'+v+'.exe')
await plugin.app.onInstalled({api,app,mode:'install'})
assert(files.has(root+'\\output')&&files.has(root+'\\jobs'))
const errors=async()=>(await strategy.preflight(facts,api)).filter(c=>c.severity==='error')
assert.equal((await errors()).length,4)
assert((await strategy.preflight(facts,api)).some(c=>c.severity==='warning'&&/v1_bf16/.test(c.message)))
file('models\\diffusion_models\\'+params.checkpoint,21054892728)
file('models\\vae\\minimax_h3_audio_vae_fp32.safetensors',605254808)
file('models\\vae\\minimax_h3_video_vae_fp16.safetensors',5207808496)
file('models\\text_encoders\\qwen3vl_32b_minimax_h3_int8_convrot.safetensors',27141342152)
assert.deepEqual(await errors(),[])
const plan=()=>strategy.compile(facts,api)
assert((await plan()).args.includes('text=int8'))
const nv='models\\text_encoders\\qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'
file(nv,50)
assert.match((await errors())[0].message,/大小异常/)
file(nv,15687142551)
const p=await plan()
for(const v of ['text=nvfp4a8','13gb','16gb','--offline','127.0.0.1:18766','none'])assert(p.args.includes(v))
assert.equal(p.env.TELA_FFMPEG,root+'\\ffmpeg\\bin\\ffmpeg.exe')
assert.equal(p.env.COMFYUI_MODELS,root+'\\models')
gpu.name='RTX 4090'
assert((await plan()).args.includes('text=int8'))
params.checkpoint=plugin.app.launchProvider.params.find(x=>x.id==='checkpoint').options[1].value
assert((await plan()).args.some(s=>s.includes(':0.75:branch')))
params.turbo=false
assert((await plan()).args.includes('none'))
console.log('PASS onboarding, CUDA recipes, empty install, model validation, encoder fallback, budgets, LoRA')

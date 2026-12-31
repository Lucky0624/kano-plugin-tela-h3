<script setup lang="ts">
import {ref,computed,onMounted,onUnmounted,onActivated,watch} from 'vue'
import type {AppInstance,AppPluginApi} from '@syncshio/kano-plugin-sdk'
import {inspect,status,ensure,scanModels,describe,labelOf,join,type ModelInventory} from './engine'
import {enqueue,list,tick,cancelQueued,clearHistory,parseBatchText,isPaused,setPaused,archiveRelPath,normalizeAudio,type AudioMode,type Job,type Input} from './jobs'
import {opened,dimensions,samplers,preset,saveFlow,decodeFlow,filename,type Flow} from './flow'
import {
 listCharacters,loadCharacter,saveCharacter,deleteCharacter,
 remapPictureTags,remapVideoTags,buildStructuredPrompt,buildRefmodCliArgs,
 type CharacterMeta,type Character,type CastSlot,type StructuredEntry
} from './characters'
import {connect} from './kano-native'

const {api,app}=defineProps<{app:AppInstance,api:AppPluginApi}>()
const root=app.path,folder=join(root,'output'),flowsFolder=join(root,'workflows')

type SubView='shoot'|'cast'|'flows'
const view=ref<SubView>('shoot')

// Shoot & Queue state
const project=ref(''),label=ref(''),prompt=ref(''),promptNeg=ref(''),soundscape=ref(''),useSixPart=ref(true),motionMimic=ref(false)
const frames=ref(73),size=ref('1152x640'),seed=ref(1004329834),random=ref(true),audioMode=ref<AudioMode>('generate'),dual=ref(true)
const pictures=ref<string[]>([]),videoRefs=ref<{name:string;size:number;dataUrl:string}[]>([]),batchCount=ref(1),batchText=ref('')
const steps=ref(8),cfg=ref(1),sampler=ref('euler'),shift=ref('12/3')
const taskLoras=ref<{file:string;strength:number;mode:'branch'|'fold'}[]>([])
const clearStartupLora=ref(false),pickLoraFile=ref(''),pickLoraStrength=ref(0.75),pickLoraMode=ref<'branch'|'fold'>('branch')
const busy=ref(false),pending=ref(false),paused=ref(isPaused(app.id))
const error=ref(''),info=ref(''),network=ref(''),selected=ref(''),current=ref(''),scaler=ref(''),jobs=ref<Job[]>([]),progressError=ref('')
const inventory=ref<ModelInventory>({checkpoints:[],loras:[],presets:[],refmods:[]})
const sizes=dimensions,flowName=ref(''),wantRef=ref(false),saved=ref(''),live=ref('')

// Character library & Cast slots state
const characters=ref<CharacterMeta[]>([])
const charCache=ref<Record<string,Character>>({})
const castSlots=ref<CastSlot[]>([])
const pickCharId=ref('')

// Character editor state
const editCharId=ref('')
const editName=ref(''),editRole=ref('主角'),editTraits=ref(''),editRefmod=ref(''),editRefmodStrength=ref(0.9)
const editKeepFace=ref(true),editKeepHair=ref(true),editKeepOutfit=ref(true),editImages=ref<string[]>([])
const charMsg=ref('')

// Workflows sub-view state
const flowFiles=ref<string[]>([])
const flowQuery=ref('')
const selectedFlows=ref<string[]>([])
const flowMsg=ref('')
const flowPresets=[
 {name:'文生视频',flow:preset()},
 {name:'参考图生视频',flow:preset(true)},
 {name:'单阶段快速试拍',flow:{...preset(false,false),frames:39}}
]

const active=computed(()=>jobs.value.find(j=>j.state==='active'))
const queuedJobs=computed(()=>jobs.value.filter(j=>j.state==='pending').sort((a,b)=>a.date-b.date))
const queuePos=computed(()=>new Map(queuedJobs.value.map((j,i)=>[j.id,i+1])))
const preview=computed(()=>jobs.value.find(j=>j.id===selected.value&&j.state==='done'))
const clip=computed(()=>preview.value?api.fs.mediaFileUrl(join(folder,preview.value.file||archiveRelPath(preview.value.id,preview.value.label,preview.value.project))):'')
const server=computed(()=>current.value?labelOf(current.value):'待启动')
const durations=computed(()=>[...new Set([39,73,124,175,243,294,frames.value])].sort((a,b)=>a-b))
const parsedBatch=computed(()=>{try{return {items:parseBatchText(batchText.value),err:''}}catch(e){return {items:[],err:describe(e)}}})
const hasHistory=computed(()=>jobs.value.some(j=>j.state!=='active'&&j.state!=='pending'))
const filteredFlows=computed(()=>flowFiles.value.filter(f=>f.toLowerCase().includes(flowQuery.value.trim().toLowerCase())))
const availableChars=computed(()=>characters.value.filter(c=>!castSlots.value.some(s=>s.characterId===c.id)))

const castImageCount=computed(()=>{
 let n=0
 for(const s of castSlots.value){
  if(s.mode==='image'){
   const c=charCache.value[s.characterId]
   n+=c?.images?.length||0
  }
 }
 return n
})

const castPreviewSlots=computed(()=>{
 let picCursor=1
 return castSlots.value.map((s,idx)=>{
  const meta=characters.value.find(c=>c.id===s.characterId)
  const full=charCache.value[s.characterId]
  const pics:number[]=[]
  if(s.mode==='image'&&full?.images?.length){
   for(let i=0;i<full.images.length;i++)pics.push(picCursor++)
  }
  const refmodSpec=s.mode==='refmod'&&meta?.refmod?meta.refmod+':'+String(s.strength):''
  return {slot:s,idx,meta,full,pics,refmodSpec}
 })
})

const refmodHintArgs=computed(()=>{
 const sample=editImages.value.map((_,i)=>`<角色图${i+1}路径.png>`)
 if(!sample.length)sample.push('<定妆图路径.png>')
 return JSON.stringify(buildRefmodCliArgs(editName.value||'character',sample))
})

function charMetaOf(id:string){return characters.value.find(c=>c.id===id)}

async function refreshCharacters(){
 characters.value=await listCharacters(api,root)
 const validIds=new Set(characters.value.map(c=>c.id))
 const nextCache:Record<string,Character>={}
 for(const [id,c] of Object.entries(charCache.value)){
  if(validIds.has(id))nextCache[id]=c
 }
 await Promise.all(characters.value.map(async m=>{
  const hit=nextCache[m.id]
  if(hit&&hit.updatedAt===m.updatedAt)return
  const c=await loadCharacter(api,root,m.id)
  if(c)nextCache[m.id]=c
 }))
 charCache.value=nextCache
 castSlots.value=castSlots.value.filter(s=>validIds.has(s.characterId))
 if(!pickCharId.value||!availableChars.value.some(c=>c.id===pickCharId.value)){
  pickCharId.value=availableChars.value[0]?.id||''
 }
}

async function refreshFlows(){
 try{
  if(!await api.fs.exists(flowsFolder))await api.fs.mkdir(flowsFolder)
  flowFiles.value=(await api.fs.listDir(flowsFolder)).filter(f=>!f.is_dir&&/\.json$/i.test(f.name)).map(f=>f.name).sort()
  selectedFlows.value=selectedFlows.value.filter(name=>flowFiles.value.includes(name))
 }catch(e){flowMsg.value=describe(e)}
}

watch(()=>opened.get(app.id),async item=>{
 if(!item)return
 opened.delete(app.id)
 await applyFlow(item.name,item.flow)
},{immediate:true})

async function openOutputFolder(){
 const proj=project.value.trim()
 if(proj){
  const target=join(folder,proj)
  if(await api.fs.exists(target).catch(()=>false)){await api.shell.openFolder(target);return}
 }
 await api.shell.openFolder(folder)
}

function parseLoraSpecs(specs?:readonly string[]){
 return (specs||[]).map(s=>{
  const [file='',st='0.75',mode='branch']=String(s).split(':')
  const n=Number(st)
  return {file,strength:Number.isFinite(n)?n:0.75,mode:(mode==='fold'?'fold':'branch') as 'branch'|'fold'}
 }).filter(x=>x.file)
}

async function applyFlow(name:string,f:Flow){
 if((prompt.value||pictures.value.length)&&!await api.ui.confirm({title:'打开工作流？',message:'将替换当前描述、参考图和生成参数。',confirmText:'打开',cancelText:'保留草稿'}))return
 flowName.value=name.replace(/\.json$/i,'')
 prompt.value=f.prompt;promptNeg.value=f.promptNeg||'';pictures.value=[];wantRef.value=f.reference
 frames.value=f.frames;size.value=f.size;seed.value=f.seed;random.value=f.random;audioMode.value=normalizeAudio(f.audio);dual.value=f.dual
 steps.value=f.steps??8;cfg.value=f.cfg??1;sampler.value=f.sampler||'euler';shift.value=f.shift||'12/3';label.value=f.label||''
 if(f.project!==undefined)project.value=f.project
 if(f.useSixPart!==undefined)useSixPart.value=f.useSixPart
 if(f.motionMimic!==undefined)motionMimic.value=f.motionMimic
 if(f.soundscape!==undefined)soundscape.value=f.soundscape
 if(f.loras?.length)taskLoras.value=parseLoraSpecs(f.loras)
 if(f.clearStartupLora!==undefined)clearStartupLora.value=f.clearStartupLora
 if(f.cast?.length){
  await refreshCharacters()
  castSlots.value=f.cast.filter(s=>characters.value.some(c=>c.id===s.characterId)).map(s=>({...s}))
  wantRef.value=false
 }
 view.value='shoot'
 saved.value='';error.value=''
}

async function save(){
 try{
  const loras=currentTaskLoras()
  const hasV2=Boolean(project.value.trim()||soundscape.value.trim()||castSlots.value.length||loras.length||clearStartupLora.value||motionMimic.value||audioMode.value==='forced')
  if(await saveFlow(api,root,flowName.value,{
   format:hasV2?'tela-h3/2':'tela-h3/1',
   prompt:prompt.value,reference:!!pictures.value.length||!!castSlots.value.length||!!videoRefs.value.length||wantRef.value,frames:frames.value,seed:seed.value,size:size.value,
   random:random.value,audio:audioMode.value,dual:dual.value,
   ...(promptNeg.value.trim()?{promptNeg:promptNeg.value.trim()}:{}),
   ...(steps.value!==8?{steps:steps.value}:{}),...(cfg.value!==1?{cfg:cfg.value}:{}),
   ...(sampler.value!=='euler'?{sampler:sampler.value}:{}),...(shift.value!=='12/3'?{shift:shift.value}:{}),
   ...(label.value.trim()?{label:label.value.trim()}:{}),
   ...(project.value.trim()?{project:project.value.trim()}:{}),
   ...(soundscape.value.trim()?{soundscape:soundscape.value.trim()}:{}),
   ...(motionMimic.value?{motionMimic:true}:{}),
   ...(loras.length?{loras}:{}),
   ...(clearStartupLora.value?{clearStartupLora:true}:{}),
   ...(castSlots.value.length?{useSixPart:useSixPart.value,cast:castSlots.value.map(s=>({...s}))}:{})
  })){
   saved.value='已保存至工作流目录。'
   error.value=''
   await refreshFlows()
  }
 }catch(e){error.value=describe(e)}
}

let revision=0
watch(()=>[active.value?.id,active.value?.previewSeq] as const,async([id,seq],prior)=>{
 if(prior?.[0]===id&&prior?.[1]===seq)return
 const request=++revision
 if(!id||!seq){if(live.value)URL.revokeObjectURL(live.value);live.value='';return}
 try{
  const data=await connect(api.http).preview(id)
  if(request!==revision)return
  if(live.value)URL.revokeObjectURL(live.value)
  live.value=URL.createObjectURL(new Blob([new Uint8Array(data)],{type:'image/png'}))
 }catch{/* A preview can expire between polling and fetching. */}
})

// Snapshot mapping of current 1-based Picture slots before reordering cast or extra refs
function snapshotPicMap(){
 let cursor=1
 const byChar=new Map<string,number[]>()
 for(const s of castSlots.value){
  if(s.mode==='image'){
   const len=charCache.value[s.characterId]?.images?.length||0
   const arr:number[]=[]
   for(let i=0;i<len;i++)arr.push(cursor++)
   byChar.set(s.characterId,arr)
  }
 }
 const extras:number[]=[]
 for(let i=0;i<pictures.value.length;i++)extras.push(cursor++)
 return {byChar,extras}
}

function addCast(cid:string){
 const meta=charMetaOf(cid)
 if(!meta)return
 if(castSlots.value.some(s=>s.characterId===cid)){view.value='shoot';return}
 if(castSlots.value.length>=4){error.value='单镜头最多添加 4 名角色。';return}
 const mode:'image'|'refmod'=meta.refmod&&meta.imageCount===0?'refmod':'image'
 castSlots.value=[...castSlots.value,{characterId:cid,mode,strength:meta.refmodStrength||0.9,keepFace:meta.keepFace,keepHair:meta.keepHair,keepOutfit:meta.keepOutfit}]
 wantRef.value=false
 pickCharId.value=availableChars.value[0]?.id||''
 error.value=''
 view.value='shoot'
}

function reorderCastWithRemap(nextSlots:CastSlot[]){
 const before=snapshotPicMap()
 castSlots.value=nextSlots
 const after=snapshotPicMap()
 const map=new Map<number,number|null>()
 for(const [cid,oldNums] of before.byChar){
  const newNums=after.byChar.get(cid)||[]
  oldNums.forEach((oldN,i)=>map.set(oldN,newNums[i]??null))
 }
 before.extras.forEach((oldN,i)=>map.set(oldN,after.extras[i]??null))
 prompt.value=remapPictureTags(prompt.value,map)
}

function moveCast(idx:number,delta:number){
 const target=idx+delta
 if(target<0||target>=castSlots.value.length)return
 const copy=[...castSlots.value]
 const [item]=copy.splice(idx,1)
 copy.splice(target,0,item)
 reorderCastWithRemap(copy)
}

function removeCast(idx:number){
 const copy=castSlots.value.filter((_,i)=>i!==idx)
 reorderCastWithRemap(copy)
}

function toggleCastMode(slot:CastSlot,mode:'image'|'refmod'){
 const meta=charMetaOf(slot.characterId)
 if(mode==='refmod'&&!meta?.refmod){error.value='该角色尚未绑定 RefMod 文件，请先在「角色库」绑定。';return}
 const before=snapshotPicMap()
 slot.mode=mode
 const after=snapshotPicMap()
 const map=new Map<number,number|null>()
 for(const [cid,oldNums] of before.byChar){
  const newNums=after.byChar.get(cid)||[]
  oldNums.forEach((oldN,i)=>map.set(oldN,newNums[i]??null))
 }
 before.extras.forEach((oldN,i)=>map.set(oldN,after.extras[i]??null))
 prompt.value=remapPictureTags(prompt.value,map)
}

function assembleMediaAndPrompt(rawPrompt:string,opts:{useSixPart?:boolean;soundscape?:string;overrideCast?:CastSlot[];motionMimic?:boolean}={}){
 const activeCast=opts.overrideCast??castSlots.value
 const refs:string[]=[]
 const refmods:string[]=[]
 const characterIds:string[]=[]
 const entries:StructuredEntry[]=[]
 for(const s of activeCast){
  const meta=charMetaOf(s.characterId)
  const full=charCache.value[s.characterId]
  if(!meta)continue
  characterIds.push(s.characterId)
  const pictureIndices:number[]=[]
  let refmodSpec=''
  if(s.mode==='refmod'&&meta.refmod){
   refmodSpec=meta.refmod+':'+String(s.strength)
   refmods.push(refmodSpec)
  }else if(full?.images?.length){
   for(const img of full.images){
    if(refs.length<9){
     refs.push(img)
     pictureIndices.push(refs.length)
    }
   }
  }
  entries.push({name:meta.name,traits:meta.traits,mode:s.mode,pictureIndices,refmodSpec,keepFace:s.keepFace,keepHair:s.keepHair,keepOutfit:s.keepOutfit})
 }
 let extraAdded=0
 for(const pic of pictures.value){
  if(refs.length<9){refs.push(pic);extraAdded++}
 }
 const videos=videoRefs.value.map(v=>v.dataUrl)
 const finalPrompt=buildStructuredPrompt(rawPrompt,entries,{
  useSixPart:opts.useSixPart??useSixPart.value,
  soundscape:opts.soundscape??soundscape.value,
  extraPictureCount:extraAdded,
  videoCount:videos.length,
  motionMimic:opts.motionMimic??motionMimic.value
 })
 return {finalPrompt,refs,videos,refmods,characterIds}
}

function expandSixPart(){
 if(!prompt.value.trim()){error.value='请先填写镜头剧情描述。';return}
 if(!castSlots.value.length&&!(motionMimic.value&&videoRefs.value.length)){error.value='请先添加至少一名出场人物，或上传参考视频并开启「动作复刻模式」。';return}
 const res=assembleMediaAndPrompt(prompt.value,{useSixPart:true})
 prompt.value=res.finalPrompt
 saved.value='已展开 H3 六段式提示词，可直接微调。'
 error.value=''
}

async function cancel(item:Job){
 const isWait=item.state==='pending'
 if(!await api.ui.confirm({title:isWait?'移出待发队列？':'取消排队任务？',message:(item.label?item.label+' · ':'')+item.id,confirmText:'确认取消',cancelText:'保留'}))return
 try{await cancelQueued(api,app.id,item.id);await refresh()}catch(e){error.value=describe(e)}
}
async function togglePause(){
 paused.value=!paused.value
 setPaused(app.id,paused.value)
 if(!paused.value)await refresh()
}
async function wipeHistory(){
 if(!await api.ui.confirm({title:'清理已完成和失败的任务记录？',message:'仅清理列表显示，不会删除 output 目录中的已保存成片。',confirmText:'清理列表',cancelText:'取消'}))return
 jobs.value=await clearHistory(api,app.id)
}
function reuse(j:Job){
 if(j.prompt)prompt.value=j.prompt
 promptNeg.value=j.promptNeg||''
 size.value=j.size;frames.value=j.frames;seed.value=j.seed;random.value=false
 if(j.audio!==undefined)audioMode.value=normalizeAudio(j.audio)
 if(j.dual!==undefined)dual.value=j.dual&&!!scaler.value
 steps.value=j.steps??8;cfg.value=j.cfg??1;sampler.value=j.sampler||'euler';shift.value=j.shift||'12/3'
 if(j.loras?.length)taskLoras.value=parseLoraSpecs(j.loras)
 else if(j.lora)taskLoras.value=parseLoraSpecs([j.lora])
 if(j.clearStartupLora!==undefined)clearStartupLora.value=j.clearStartupLora
 if(j.motionMimic!==undefined)motionMimic.value=j.motionMimic
 if(j.label)label.value=j.label
 if(j.project)project.value=j.project
 error.value='';saved.value='已回填历史参数（参考图/视频/角色请自行确认）。'
 view.value='shoot'
}

const running=()=>api.app.getInstance()?.status==='running'
const openSetup=()=>api.app.switchTab('environment')

function imageInput(e:Event){
 const field=e.target as HTMLInputElement,selectedFiles=Array.from(field.files||[]);field.value=''
 if(!selectedFiles.length)return
 const maxExtra=Math.max(0,9-castImageCount.value-pictures.value.length)
 if(maxExtra<=0){error.value='单条任务最多支持 9 张参考图（含角色定妆图）。';return}
 for(const file of selectedFiles.slice(0,maxExtra)){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>6*1024*1024){error.value='请选择 6 MB 以内的 PNG、JPG 或 WebP 图片。';continue}
  const rd=new FileReader()
  rd.onload=()=>{if(pictures.value.length+castImageCount.value<9){pictures.value=[...pictures.value,String(rd.result)];error.value=''}}
  rd.onerror=()=>error.value='图片读取失败'
  rd.readAsDataURL(file)
 }
}
function movePic(idx:number,delta:number){
 const target=idx+delta
 if(target<0||target>=pictures.value.length)return
 const base=castImageCount.value
 const next=[...pictures.value]
 const [item]=next.splice(idx,1)
 next.splice(target,0,item)
 pictures.value=next
 const map=new Map<number,number|null>()
 map.set(base+idx+1,base+target+1)
 map.set(base+target+1,base+idx+1)
 prompt.value=remapPictureTags(prompt.value,map)
}
function removePic(idx:number){
 const base=castImageCount.value
 const oldLen=pictures.value.length
 pictures.value=pictures.value.filter((_,i)=>i!==idx)
 const map=new Map<number,number|null>()
 map.set(base+idx+1,null)
 for(let i=idx+1;i<oldLen;i++)map.set(base+i+1,base+i)
 prompt.value=remapPictureTags(prompt.value,map)
}
function insertPicTag(slotNum:number){
 const tag='<Picture '+slotNum+'>'
 prompt.value=prompt.value?(prompt.value.trimEnd()+' '+tag+' '):tag+' '
}

function videoInput(e:Event){
 const field=e.target as HTMLInputElement,selectedFiles=Array.from(field.files||[]);field.value=''
 if(!selectedFiles.length)return
 const remain=3-videoRefs.value.length
 if(remain<=0){error.value='单条任务最多支持 3 段参考视频。';return}
 for(const file of selectedFiles.slice(0,remain)){
  if(!/\.(mp4|webm|mov)$/i.test(file.name)&&!/^video\/(mp4|webm|quicktime)$/i.test(file.type)){error.value='请选择 MP4、WebM 或 MOV 格式的参考视频。';continue}
  if(file.size>30*1024*1024){error.value='单段参考视频请控制在 30 MB 以内。';continue}
  const rd=new FileReader()
  rd.onload=()=>{
   if(videoRefs.value.length<3){
    const wasEmpty=videoRefs.value.length===0
    videoRefs.value=[...videoRefs.value,{name:file.name,size:file.size,dataUrl:String(rd.result)}]
    if(wasEmpty)motionMimic.value=true
    error.value=''
   }
  }
  rd.onerror=()=>error.value='参考视频读取失败'
  rd.readAsDataURL(file)
 }
}
function moveVideo(idx:number,delta:number){
 const target=idx+delta
 if(target<0||target>=videoRefs.value.length)return
 const next=[...videoRefs.value]
 const [item]=next.splice(idx,1)
 next.splice(target,0,item)
 videoRefs.value=next
 const map=new Map<number,number|null>()
 map.set(idx+1,target+1)
 map.set(target+1,idx+1)
 prompt.value=remapVideoTags(prompt.value,map)
}
function removeVideo(idx:number){
 const oldLen=videoRefs.value.length
 videoRefs.value=videoRefs.value.filter((_,i)=>i!==idx)
 if(!videoRefs.value.length)motionMimic.value=false
 const map=new Map<number,number|null>()
 map.set(idx+1,null)
 for(let i=idx+1;i<oldLen;i++)map.set(i+1,i)
 prompt.value=remapVideoTags(prompt.value,map)
}
function insertVideoTag(slotNum:number){
 const tag='<Video '+slotNum+'>'
 prompt.value=prompt.value?(prompt.value.trimEnd()+' '+tag+' '):tag+' '
}

function addTaskLora(){
 const file=pickLoraFile.value.trim()
 if(!file)return
 if(taskLoras.value.length>=6){error.value='单次任务最多叠加 6 个 LoRA。';return}
 if(taskLoras.value.some(x=>x.file===file)){error.value='该 LoRA 已在叠加列表中，可直接调整强度。';return}
 taskLoras.value=[...taskLoras.value,{file,strength:Number(pickLoraStrength.value??0.75),mode:pickLoraMode.value}]
 pickLoraFile.value=''
 error.value=''
}
function removeTaskLora(idx:number){
 taskLoras.value=taskLoras.value.filter((_,i)=>i!==idx)
}
function currentTaskLoras(){
 return taskLoras.value.filter(x=>x.file).map(x=>x.file+':'+String(x.strength??0.75)+':'+x.mode)
}

// Character editor helpers
function resetCharEditor(){
 editCharId.value='';editName.value='';editRole.value='主角';editTraits.value=''
 editRefmod.value='';editRefmodStrength.value=0.9
 editKeepFace.value=true;editKeepHair.value=true;editKeepOutfit.value=true;editImages.value=[]
 charMsg.value=''
}
async function openCharEditor(meta:CharacterMeta){
 const full=await loadCharacter(api,root,meta.id)
 if(!full){charMsg.value='读取角色档案失败。';return}
 editCharId.value=full.id;editName.value=full.name;editRole.value=full.role;editTraits.value=full.traits
 editRefmod.value=full.refmod;editRefmodStrength.value=full.refmodStrength
 editKeepFace.value=full.keepFace;editKeepHair.value=full.keepHair;editKeepOutfit.value=full.keepOutfit
 editImages.value=[...full.images];charMsg.value=''
}
function charImageInput(e:Event){
 const field=e.target as HTMLInputElement,selectedFiles=Array.from(field.files||[]);field.value=''
 if(!selectedFiles.length)return
 const remain=4-editImages.value.length
 if(remain<=0){charMsg.value='每个角色最多保存 4 张定妆图。';return}
 for(const file of selectedFiles.slice(0,remain)){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>6*1024*1024){charMsg.value='请选择 6 MB 以内的 PNG、JPG 或 WebP 图片。';continue}
  const rd=new FileReader()
  rd.onload=()=>{if(editImages.value.length<4){editImages.value=[...editImages.value,String(rd.result)];charMsg.value=''}}
  rd.onerror=()=>charMsg.value='图片读取失败'
  rd.readAsDataURL(file)
 }
}
async function commitCharacter(){
 try{
  const savedChar=await saveCharacter(api,root,{
   id:editCharId.value||undefined,
   name:editName.value,
   role:editRole.value,
   traits:editTraits.value,
   refmod:editRefmod.value,
   refmodStrength:editRefmodStrength.value,
   keepFace:editKeepFace.value,
   keepHair:editKeepHair.value,
   keepOutfit:editKeepOutfit.value,
   images:editImages.value
  })
  editCharId.value=savedChar.id
  charCache.value={...charCache.value,[savedChar.id]:savedChar}
  await refreshCharacters()
  charMsg.value='已保存角色「'+savedChar.name+'」到 characters 目录。'
 }catch(e){charMsg.value=describe(e)}
}
async function removeCharacter(meta:CharacterMeta){
 if(!await api.ui.confirm({title:'删除角色？',message:'将删除「'+meta.name+'」的角色档案及内嵌定妆图。',confirmText:'删除',cancelText:'取消'}))return
 try{
  await deleteCharacter(api,root,meta.id)
  const copy={...charCache.value};delete copy[meta.id];charCache.value=copy
  await refreshCharacters()
  if(editCharId.value===meta.id)resetCharEditor()
  charMsg.value='已删除角色「'+meta.name+'」。'
 }catch(e){charMsg.value=describe(e)}
}

// Workflow sub-view actions
function toggleFlowSelect(name:string){
 selectedFlows.value=selectedFlows.value.includes(name)
  ?selectedFlows.value.filter(x=>x!==name)
  :[...selectedFlows.value,name]
}
async function readFlowFile(name:string,download=false){
 try{
  const path=join(flowsFolder,filename(name))
  if((await api.fs.stat(path)).size>2097152)throw Error('工作流文件超过 2 MB。')
  const f=decodeFlow(await api.fs.readFile(path))
  if(download)api.ui.downloadTextFile(name,JSON.stringify(f,null,2),'application/json')
  else await applyFlow(name,f)
 }catch(e){flowMsg.value=describe(e)}
}
async function importFlowFile(){
 try{
  const path=await api.ui.openFile({title:'导入 Tela H3 工作流',filters:[{name:'JSON',extensions:['json']}]})
  if(!path)return
  if((await api.fs.stat(path)).size>2097152)throw Error('工作流文件超过 2 MB。')
  const flow=decodeFlow(await api.fs.readFile(path))
  if(await saveFlow(api,root,path.split(/[\\/]/).at(-1)!,flow)){
   flowMsg.value='已导入。可在下方勾选多个工作流，绑定当前角色批量连跑。'
   await refreshFlows()
  }
 }catch(e){flowMsg.value=describe(e)}
}
async function importBatchFiles(){
 try{
  const path=await api.ui.openFile({title:'导入分镜 JSON（工作流或镜头数组）',filters:[{name:'JSON',extensions:['json']}]})
  if(!path)return
  if((await api.fs.stat(path)).size>2097152)throw Error('文件超过 2 MB。')
  const raw=await api.fs.readFile(path)
  const parsed=JSON.parse(raw.replace(/^\uFEFF/,''))
  if(Array.isArray(parsed)){
   batchText.value=JSON.stringify(parsed,null,2)
  }else{
   const f=decodeFlow(raw)
   const line=(f.label||path.split(/[\\/]/).at(-1)!.replace(/\.json$/i,''))+' | '+f.prompt.replace(/\r?\n+/g,' ')
   batchText.value=batchText.value.trim()?batchText.value.trim()+'\n'+line:line
  }
  error.value=''
 }catch(e){error.value=describe(e)}
}

async function refresh(){
 if(pending.value)return
 pending.value=true
 try{
  let h
  if(running()){
   try{h=await status(api);network.value='执行中 '+h.jobs_in_progress+'　排队 '+h.jobs_queued}
   catch{network.value='等待本机服务连接'}
  }else network.value='本机 · 按需加载'
  current.value=h?.model||''
  const old=active.value
  const all=h&&(old||queuedJobs.value.length)?await tick(api,app.id,root):await list(api,app.id)
  jobs.value=all;progressError.value=''
  if(!selected.value||old&&all.find(x=>x.id===old.id)?.state==='done')selected.value=all.find(x=>x.state==='done')?.id||''
 }catch(e){progressError.value=describe(e)}finally{pending.value=false}
}
async function check(){
 await ensure(root,api)
 const params=api.app.getParams()
 const [a,inv]=await Promise.all([inspect(root,params,api),scanModels(root,params,api)])
 inventory.value=inv
 scaler.value=a.scaler
 if(!a.scaler)dual.value=false
 const missing=a.parts.filter(x=>!x.optional&&x.issue)
 info.value=missing.length?'请前往「环境与模型」处理 '+missing.map(x=>x.key).join('、'):''
 return a
}
let timer:ReturnType<typeof setInterval>
onActivated(async()=>{
 if(timer)try{await Promise.all([check(),refresh(),refreshCharacters(),refreshFlows()])}catch(e){error.value=describe(e)}
})
onMounted(async()=>{
 try{await Promise.all([check(),refresh(),refreshCharacters(),refreshFlows()])}catch(e){error.value=describe(e)}
 timer=setInterval(refresh,2600)
})
onUnmounted(()=>{clearInterval(timer);revision++;if(live.value)URL.revokeObjectURL(live.value)})

async function ensureRunning(){
 const a=await check()
 if(!running()){
  if(info.value)throw Error(info.value)
  if(api.app.getInstance()?.status!=='starting')await api.app.start()
  for(let i=0;i<45;i++){
   if(running()&&await status(api).catch(()=>null))break
   await new Promise(r=>setTimeout(r,650))
  }
  if(!running())throw Error('请查看 Kano 的启动诊断。')
 }
 const h=await status(api);current.value=h.model
 if(h.model!==a.model&&!await api.ui.confirm({title:'本次主模型与默认配置不同',message:'正在运行 '+labelOf(h.model)+'，默认配置为 '+labelOf(a.model)+'。继续使用运行中的模型生成吗？',confirmText:'继续使用',cancelText:'取消'}))return null
 return h
}
function nextSeed(base:number,idx:number){
 if(random.value)return Math.floor(Math.random()*4294967296)
 return (base+idx)%4294967296
}

async function go(render:boolean){
 if(busy.value)return
 busy.value=true;error.value=''
 try{
  if(render&&!prompt.value.trim())throw Error('请先填写画面描述。')
  const assembled=render?assembleMediaAndPrompt(prompt.value):{finalPrompt:'',refs:[],videos:[],refmods:[],characterIds:[]}
  if(render&&wantRef.value&&!assembled.refs.length&&!assembled.videos.length&&!assembled.refmods.length)throw Error('请为工作流添加参考图或出场人物，或切换至纯文字。')
  const count=Math.max(1,Math.min(10,Math.floor(Number(batchCount.value)||1)))
  const h=await ensureRunning()
  if(!h||!render)return
  const baseSeed=seed.value
  const loras=currentTaskLoras()
  const inputs:Input[]=[]
  for(let i=0;i<count;i++){
   const s=nextSeed(baseSeed,i)
   if(i===0&&random.value)seed.value=s
   const tag=label.value.trim()?(count>1?label.value.trim()+'-'+(i+1):label.value.trim()):undefined
   inputs.push({
    prompt:assembled.finalPrompt,promptNeg:promptNeg.value.trim()||undefined,frames:frames.value,seed:s,size:size.value,model:h.model,
    audio:audioMode.value,pictures:[...assembled.refs],videos:[...assembled.videos],refmods:[...assembled.refmods],characterIds:[...assembled.characterIds],
    scaler:dual.value?scaler.value:'',
    steps:steps.value,cfg:cfg.value,sampler:sampler.value,shift:shift.value,
    loras,clearStartupLora:clearStartupLora.value||undefined,motionMimic:motionMimic.value&&assembled.videos.length>0||undefined,
    label:tag,project:project.value.trim()||undefined
   })
  }
  jobs.value=await enqueue(api,app.id,inputs,true,root)
 }catch(e){error.value=describe(e)}finally{busy.value=false;await refresh()}
}

async function goBatch(){
 if(busy.value)return
 busy.value=true;error.value=''
 try{
  if(parsedBatch.value.err)throw Error(parsedBatch.value.err)
  const rows=parsedBatch.value.items
  if(!rows.length)throw Error('请先在批量分镜栏输入至少一条镜头描述。')
  if(rows.length>30)throw Error('单次批量导入最多 30 条镜头。')
  const h=await ensureRunning()
  if(!h)return
  const baseSeed=seed.value
  const prefix=label.value.trim()
  const loras=currentTaskLoras()
  const inputs:Input[]=rows.map((row,i)=>{
   const assembled=assembleMediaAndPrompt(row.prompt)
   return {
    prompt:assembled.finalPrompt,promptNeg:row.promptNeg||promptNeg.value.trim()||undefined,
    frames:row.frames??frames.value,seed:row.seed??nextSeed(baseSeed,i),size:row.size||size.value,model:h.model,
    audio:audioMode.value,pictures:[...assembled.refs],videos:[...assembled.videos],refmods:[...assembled.refmods],characterIds:[...assembled.characterIds],
    scaler:dual.value?scaler.value:'',
    steps:steps.value,cfg:cfg.value,sampler:sampler.value,shift:shift.value,
    loras,clearStartupLora:clearStartupLora.value||undefined,motionMimic:motionMimic.value&&assembled.videos.length>0||undefined,
    label:row.label||(prefix?prefix+'-'+String(i+1).padStart(2,'0'):'shot-'+String(i+1).padStart(2,'0')),
    project:row.project||project.value.trim()||undefined
   }
  })
  jobs.value=await enqueue(api,app.id,inputs,true,root)
  saved.value='已将 '+inputs.length+' 条分镜加入批量队列，将连续自动生成。'
 }catch(e){error.value=describe(e)}finally{busy.value=false;await refresh()}
}

async function enqueueSelectedFlows(){
 if(busy.value)return
 if(!selectedFlows.value.length){flowMsg.value='请先勾选至少一个工作流。';return}
 busy.value=true;flowMsg.value='';error.value=''
 try{
  const h=await ensureRunning()
  if(!h)return
  await refreshCharacters()
  const inputs:Input[]=[]
  const names=[...selectedFlows.value].sort()
  const activeLoras=currentTaskLoras()
  for(let i=0;i<names.length;i++){
   const name=names[i]
   const path=join(flowsFolder,filename(name))
   const f=decodeFlow(await api.fs.readFile(path))
   const useCast=castSlots.value.length?castSlots.value:(f.cast||[])
   const assembled=assembleMediaAndPrompt(f.prompt,{
    useSixPart:f.useSixPart??useSixPart.value,
    soundscape:f.soundscape??soundscape.value,
    overrideCast:useCast,
    motionMimic:f.motionMimic??motionMimic.value
   })
   const loras=activeLoras.length?activeLoras:(f.loras||[])
   inputs.push({
    prompt:assembled.finalPrompt,promptNeg:f.promptNeg||promptNeg.value.trim()||undefined,
    frames:f.frames,seed:f.random?Math.floor(Math.random()*4294967296):f.seed,
    size:f.size,model:h.model,audio:normalizeAudio(f.audio),
    pictures:[...assembled.refs],videos:[...assembled.videos],refmods:[...assembled.refmods],characterIds:[...assembled.characterIds],
    scaler:f.dual&&scaler.value?scaler.value:'',
    steps:f.steps??steps.value,cfg:f.cfg??cfg.value,sampler:f.sampler||sampler.value,shift:f.shift||shift.value,
    loras,clearStartupLora:clearStartupLora.value||f.clearStartupLora||undefined,
    motionMimic:(f.motionMimic??motionMimic.value)&&assembled.videos.length>0||undefined,
    label:f.label||name.replace(/\.json$/i,''),
    project:project.value.trim()||f.project||undefined
   })
  }
  jobs.value=await enqueue(api,app.id,inputs,true,root)
  saved.value='已将 '+inputs.length+' 个工作流加入批量队列。'
  selectedFlows.value=[]
  view.value='shoot'
 }catch(e){flowMsg.value=describe(e)}finally{busy.value=false;await refresh()}
}
</script>
<template>
<div class="th-root"><div class="th-wrap">
 <header><div><small>MINIMAX H3　/　STUDIO</small><h1>创作台</h1>
 <p><span class="th-dot" :class="{live:current}"></span>{{server}}　·　{{network}}</p></div>
 <div class="th-bar"><button @click="openSetup">环境与模型</button><button @click="api.app.switchTab('native')">原生与调试</button><button @click="openOutputFolder">成片目录 ↗</button></div></header>

 <div class="th-bar th-subnav">
  <button :class="{'th-primary':view==='shoot'}" @click="view='shoot'">拍镜头{{queuedJobs.length?' ('+queuedJobs.length+')':''}}</button>
  <button :class="{'th-primary':view==='cast'}" @click="view='cast';refreshCharacters()">角色库{{characters.length?' ('+characters.length+')':''}}</button>
  <button :class="{'th-primary':view==='flows'}" @click="view='flows';refreshFlows()">工作流{{flowFiles.length?' ('+flowFiles.length+')':''}}</button>
 </div>

 <div v-if="error||progressError||info" class="th-alert">{{error||progressError||info}}　<button @click="async()=>{error='';await check();await refresh()}">复查</button></div>

 <!-- SUB-VIEW 1: SHOOT & QUEUE -->
 <div v-if="view==='shoot'" class="th-grid">
 <main>
 <section><div class="th-row"><h2>成片预览</h2><span v-if="preview">{{preview.project?preview.project+' / ':''}}{{preview.label?preview.label+' · ':''}}{{preview.size.replace('x',' × ')}}　·　{{preview.frames}} 帧</span></div>
 <div class="th-view">
 <img v-if="live&&active" :src="live" alt="生成中实时预览"/>
 <video v-else-if="clip&&!active" :key="clip" :src="clip" controls playsinline preload="metadata" @error="error='内嵌播放器无法解码或文件已移动。请打开成片目录查看原片。'"></video>
 <div v-else class="th-blank"><svg width="64" height="52" viewBox="0 0 64 52" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="6" width="54" height="40" rx="7"/><path d="M27 18l13 8-13 8z" fill="currentColor"/></svg><b>{{active?'正在生成视频':'在这里预览生成的视频'}}</b><p>本机推理　·　24 fps　·　MP4</p></div>
 </div>
 <div v-if="active" class="th-progress">{{active.project?active.project+' / ':''}}{{active.label?active.label+' · ':''}}{{active.phase==='queued'?'排队中':'生成中'}}　{{active.progress}}%　·　种子 {{active.seed}} <button v-if="active.phase==='queued'" @click="cancel(active)">取消排队</button><small v-if="active.phase!=='queued'" class="th-stop-hint">推理进行中引擎不支持单独取消；如需强行中止，请在 Kano 停止 Tela 服务。</small><progress :value="active.progress" max="100"/></div>
 <div v-if="queuedJobs.length" class="th-queuebar"><span>待发队列 {{queuedJobs.length}} 条{{paused?'（已暂停自动派发）':'（当前完成后自动连续生成）'}}</span><button @click="togglePause">{{paused?'继续派发':'暂停派发'}}</button></div>
 <p v-if="preview&&!active">{{labelOf(preview.model)}}　·　种子 {{preview.seed}}　·　约 {{preview.elapsed}} 秒{{preview.file?'　·　'+preview.file:''}}</p>
 </section>
 <section><div class="th-row"><h2>任务队列与记录 · {{jobs.length}}</h2><div class="th-bar"><button v-if="hasHistory" @click="wipeHistory">清理历史</button><button @click="refresh">刷新</button></div></div>
 <p v-if="!jobs.length">提交后会显示进度和结果，支持连续排队批量出片。请保持 Kano 和 Tela 运行。</p>
 <div v-for="j in jobs" :key="j.id" class="th-line">
 <div>
  <b><span v-if="j.project" class="th-proj">{{j.project}}</span><span v-if="j.label" class="th-tag">{{j.label}}</span>{{labelOf(j.model)}}　·　{{j.size}}　·　{{j.frames}} 帧<small v-if="j.refCount">　{{j.refCount}}图</small><small v-if="j.videoCount">　{{j.videoCount}}视频</small><small v-if="j.refmods?.length">　{{j.refmods.length}}RefMod</small><small v-if="j.loras?.length">　{{j.loras.length}}LoRA</small></b>
  <p>{{new Date(j.date).toLocaleString()}}　·　{{j.note||'种子 '+j.seed}}{{j.prompt?' · '+j.prompt.slice(0,42)+(j.prompt.length>42?'…':''):''}}</p>
 </div>
 <div class="th-bar">
  <button v-if="j.state==='pending'" @click="cancel(j)">移出 #{{queuePos.get(j.id)}}</button>
  <strong v-else-if="j.state==='active'">{{j.progress}}%</strong>
  <template v-else-if="j.state==='done'">
   <button @click="reuse(j)">复用</button>
   <button @click="selected=j.id">{{selected===j.id?'预览中':'播放'}}</button>
  </template>
  <template v-else>
   <button v-if="j.prompt" @click="reuse(j)">复用</button>
   <strong class="th-warn">{{j.state==='cancelled'?'已取消':'失败'}}</strong>
  </template>
 </div>
 </div></section></main>

 <aside><section><div class="th-row"><h2>{{castSlots.length||pictures.length||wantRef?'参考生成视频':'文字生成视频'}}</h2><small>H3 · 9图 / RefMod</small></div>
 <div class="th-two">
  <label>项目名（可选，子目录归档）<input v-model="project" maxlength="40" placeholder="如 ep01"/></label>
  <label>镜头标签（可选，成片前缀）<input v-model="label" maxlength="40" placeholder="如 ep01-s01"/></label>
 </div>

 <!-- Character cast panel -->
 <div class="th-castbox">
  <div class="th-row"><strong>出场人物（{{castSlots.length}}/4）</strong><button type="button" @click="view='cast'">管理角色库</button></div>
  <div v-if="castPreviewSlots.length" class="th-slotlist">
   <div v-for="entry in castPreviewSlots" :key="entry.slot.characterId" class="th-slot">
    <div class="th-slothead">
     <img v-if="entry.full?.images?.[0]" :src="entry.full.images[0]" :alt="entry.meta?.name||''"/>
     <div>
      <b>&lt;Subject {{entry.idx+1}}&gt; {{entry.meta?.name||'已删角色'}}</b>
      <small>{{entry.slot.mode==='refmod'?'RefMod: '+(entry.meta?.refmod||'未绑定'):(entry.pics.length?entry.pics.map(n=>'<Picture '+n+'>').join(' '):'无定妆图')}}</small>
     </div>
     <div class="th-bar">
      <button type="button" :disabled="entry.idx===0" @click="moveCast(entry.idx,-1)">↑</button>
      <button type="button" :disabled="entry.idx===castPreviewSlots.length-1" @click="moveCast(entry.idx,1)">↓</button>
      <button type="button" @click="removeCast(entry.idx)">×</button>
     </div>
    </div>
    <div class="th-slotopts">
     <select :value="entry.slot.mode" @change="toggleCastMode(entry.slot,($event.target as HTMLSelectElement).value as 'image'|'refmod')">
      <option value="image">定妆图 ({{entry.full?.images?.length||0}})</option>
      <option value="refmod" :disabled="!entry.meta?.refmod">RefMod{{entry.meta?.refmod?'':'（未绑定）'}}</option>
     </select>
     <label class="th-mini"><input type="checkbox" v-model="entry.slot.keepFace"/>五官</label>
     <label class="th-mini"><input type="checkbox" v-model="entry.slot.keepHair"/>发型</label>
     <label class="th-mini"><input type="checkbox" v-model="entry.slot.keepOutfit"/>服装</label>
    </div>
    <label v-if="entry.slot.mode==='refmod'" class="th-mini-row">强度 {{entry.slot.strength}}<input type="range" min="0" max="1" step="0.05" v-model.number="entry.slot.strength"/></label>
   </div>
  </div>
  <div v-if="availableChars.length" class="th-pathbox">
   <select aria-label="选择出场角色" v-model="pickCharId"><option v-for="c in availableChars" :key="c.id" :value="c.id">{{c.name}} · {{c.role}}（{{c.imageCount}}图{{c.refmod?' + RefMod':''}}）</option></select>
   <button type="button" @click="pickCharId&&addCast(pickCharId)">＋ 出场</button>
  </div>
  <p v-else-if="!characters.length" class="th-hint">还没有角色档案。点「管理角色库」创建一次，后续可多镜头一键复用。</p>
  <div v-if="castSlots.length" class="th-row th-sixrow">
   <label class="th-mini"><input type="checkbox" v-model="useSixPart"/>自动组装 H3 六段式（防多人物串脸）</label>
   <button type="button" @click="expandSixPart">展开预览</button>
  </div>
 </div>

 <p v-if="wantRef&&!pictures.length&&!castSlots.length">请重新选择参考图或添加角色。<button @click="wantRef=false">切换纯文字</button></p>
 <label>画面描述<textarea v-model="prompt" rows="4" maxlength="12000" placeholder="写下人物动作、环境、镜头变化与声音… 多图时可用 <Picture 1>、<Picture 2> 引用；有角色时直接写角色名"></textarea></label>
 <div class="th-bar">
  <label class="th-file"><input type="file" multiple accept="image/png,image/jpeg,image/webp" @change="imageInput"/>＋ 添加参考图 ({{castImageCount+pictures.length}}/9)</label>
  <button v-if="pictures.length" @click="pictures=[]">清空附图</button>
  <small v-else>可选 · 总上限 9 张 · 单张 ≤ 6 MB</small>
 </div>
 <div v-if="pictures.length" class="th-refs">
  <div v-for="(pic,idx) in pictures" :key="idx" class="th-refcard">
   <img :src="pic" :alt="'参考图 '+(castImageCount+idx+1)"/>
   <button type="button" @click="insertPicTag(castImageCount+idx+1)">&lt;Picture {{castImageCount+idx+1}}&gt;</button>
   <button type="button" :disabled="idx===0" @click="movePic(idx,-1)">↑</button>
   <button type="button" :disabled="idx===pictures.length-1" @click="movePic(idx,1)">↓</button>
   <button type="button" @click="removePic(idx)">×</button>
  </div>
 </div>
 <div class="th-bar" style="margin-top:8px">
  <label class="th-file"><input type="file" multiple accept="video/mp4,video/webm,video/quicktime" @change="videoInput"/>＋ 添加动作参考视频 ({{videoRefs.length}}/3)</label>
  <button v-if="videoRefs.length" @click="videoRefs=[];motionMimic=false">清空视频</button>
  <small v-else>可选 · MP4/WebM/MOV · 单段 ≤ 30 MB</small>
 </div>
 <div v-if="videoRefs.length" class="th-vidlist">
  <div v-for="(v,idx) in videoRefs" :key="idx" class="th-vidrow">
   <span class="th-vidname" :title="v.name">{{v.name}}（{{(v.size/1048576).toFixed(1)}} MB）</span>
   <div class="th-bar">
    <button type="button" @click="insertVideoTag(idx+1)">&lt;Video {{idx+1}}&gt;</button>
    <button type="button" :disabled="idx===0" @click="moveVideo(idx,-1)">↑</button>
    <button type="button" :disabled="idx===videoRefs.length-1" @click="moveVideo(idx,1)">↓</button>
    <button type="button" @click="removeVideo(idx)">×</button>
   </div>
  </div>
  <label class="th-mini"><input type="checkbox" v-model="motionMimic"/>动作复刻模式（锁定角色外貌，按 &lt;Video 1&gt; 复刻动作与运镜）</label>
 </div>
 <label>采样方式<select v-model="dual" @focus="check"><option :value="true" :disabled="!scaler">双阶段 4 + 4{{!scaler?' · 缺少放大器':''}}</option><option :value="false">单阶段 8 步</option></select></label>
 <div class="th-two"><label>分辨率<select v-model="size"><option v-for="s in sizes" :value="s">{{s.replace('x',' × ')}}</option></select></label>
 <label>时长<select v-model="frames"><option v-for="f in durations" :value="f">{{(f/24).toFixed(1)}} 秒 · {{f}} 帧</option></select></label></div>
 <div class="th-two"><label>生成数量（同词连抽）<input type="number" v-model.number="batchCount" min="1" max="10" step="1"/></label>
 <label>音频模式<select v-model="audioMode"><option value="generate">生成新音频 (generate)</option><option value="forced">保留参考视频原声 (forced)</option><option value="none">静音 (none)</option></select></label></div>
 <div class="th-two"><label>种子<input type="number" v-model.number="seed" :disabled="random" min="0" max="4294967295"/></label>
 <div><label class="th-check"><input type="checkbox" v-model="random"/>随机种子</label></div></div>
 <details class="th-fold"><summary>高级采样与多 LoRA 叠加（{{sampler}} · {{steps}}步 · CFG {{cfg}}{{taskLoras.length?' · '+taskLoras.length+'LoRA':''}}）</summary>
  <div class="th-two"><label>步数<input type="number" v-model.number="steps" min="1" max="60"/></label>
  <label>CFG（&gt;1 须填负向词）<input type="number" v-model.number="cfg" min="0" max="20" step="0.5"/></label></div>
  <div class="th-two"><label>采样器<select v-model="sampler"><option v-for="s in samplers" :key="s" :value="s">{{s}}</option></select></label>
  <label>Shift<input v-model="shift" placeholder="12/3"/></label></div>
  <label>环境声描述（六段式用，可选）<input v-model="soundscape" maxlength="1000" placeholder="如：柔和雨声与远处低语"/></label>
  <label>负向提示词（CFG &gt; 1 时必填，走 options prompt-neg）<textarea v-model="promptNeg" rows="2" maxlength="4000" placeholder="不希望出现的画面元素…"></textarea></label>
  <label class="th-mini" style="margin-top:10px"><input type="checkbox" v-model="clearStartupLora"/>先清除启动默认 LoRA（options 注入 lora=none）</label>
  <div class="th-lorabox">
   <strong>任务级 LoRA 叠加（{{taskLoras.length}}/6，走官方 options 协议）</strong>
   <div v-for="(lr,i) in taskLoras" :key="lr.file" class="th-lorarow">
    <span class="th-vidname" :title="lr.file">{{labelOf(lr.file)}}</span>
    <input type="number" min="0" max="2" step="0.05" v-model.number="lr.strength"/>
    <select v-model="lr.mode"><option value="branch">Branch</option><option value="fold">Fold</option></select>
    <button type="button" @click="removeTaskLora(i)">×</button>
   </div>
   <div class="th-pathbox">
    <select aria-label="选择任务 LoRA" v-model="pickLoraFile">
     <option value="">选择要叠加的 LoRA…</option>
     <option v-for="l in inventory.loras" :key="l.name" :value="l.name">{{l.label}} ({{l.source==='shared'?'共享':'本地'}})</option>
    </select>
    <button type="button" :disabled="!pickLoraFile||taskLoras.length>=6" @click="addTaskLora">＋ 添加</button>
   </div>
   <div v-if="pickLoraFile" class="th-two">
    <label>新 LoRA 强度<input type="number" v-model.number="pickLoraStrength" min="0" max="2" step="0.05"/></label>
    <label>计算方式<select v-model="pickLoraMode"><option value="branch">Branch</option><option value="fold">Fold</option></select></label>
   </div>
  </div>
 </details>
 <button v-if="info&&!running()" class="th-primary th-go" @click="openSetup">查看缺少的文件 →</button>
 <button v-else class="th-primary th-go" :disabled="busy" @click="go(true)">{{busy?'正在提交…':active?(batchCount>1?'加入批量队列（+'+batchCount+' 条）':'加入待发队列'):current?(batchCount>1?'加入队列并生成（'+batchCount+' 条）':'生成视频'):(batchCount>1?'启动 Tela 并批量生成（'+batchCount+' 条）':'启动 Tela 并生成')}}</button>
 <button v-if="!current" class="th-go" :disabled="busy" @click="go(false)">仅启动服务</button>
 <details class="th-fold"><summary>批量分镜导入（多行 / JSON 连跑）</summary>
  <p>每行一条镜头，可用 <code>镜号 | 提示词</code> 自动命名成片；也可直接粘贴 JSON 数组或导入工作流。将共用上方出场人物、参考图与项目目录。</p>
  <textarea v-model="batchText" rows="5" placeholder="ep01-s01 | 林夏靠在雨夜窗边抬头望向街灯&#10;ep01-s02 | 门铃响起，她转身走向玄关"></textarea>
  <p v-if="parsedBatch.err" class="th-warn">{{parsedBatch.err}}</p>
  <div class="th-bar">
   <button type="button" :disabled="busy" @click="importBatchFiles">导入 JSON…</button>
   <button type="button" class="th-primary" :disabled="busy||!parsedBatch.items.length" @click="goBatch">入队连跑（{{parsedBatch.items.length}} 条）</button>
  </div>
 </details>
 <div class="th-pathbox"><input aria-label="工作流名称" v-model="flowName" placeholder="工作流名称" @input="saved=''"/><button @click="save" :disabled="!flowName.trim()">保存工作流</button></div><p v-if="saved">{{saved}}</p>
 </section></aside>
 </div>

 <!-- SUB-VIEW 2: CHARACTER LIBRARY -->
 <div v-else-if="view==='cast'" class="th-grid">
  <main>
   <section>
    <div class="th-row"><h2>我的角色库 · {{characters.length}}</h2><div class="th-bar"><button @click="refreshCharacters">刷新</button><button class="th-primary" @click="resetCharEditor">＋ 新建角色</button></div></div>
    <p v-if="!characters.length">创建一次角色（定妆图或 RefMod），以后在「拍镜头」和「工作流」里可多人物反复组合复用。</p>
    <div class="th-chargrid">
     <div v-for="c in characters" :key="c.id" class="th-charcard">
      <div class="th-charthumb">
       <img v-if="charCache[c.id]?.images?.[0]" :src="charCache[c.id].images[0]" :alt="c.name"/>
       <span v-else>无图</span>
      </div>
      <b>{{c.name}} <small>{{c.role}}</small></b>
      <p>{{c.traits||'未填写外貌锚点'}}</p>
      <p>定妆图 {{c.imageCount}} 张　·　{{c.refmod?'已绑 RefMod':'未绑 RefMod'}}</p>
      <div class="th-bar">
       <button class="th-primary" @click="addCast(c.id)">加入当前镜头</button>
       <button @click="openCharEditor(c)">编辑</button>
       <button @click="removeCharacter(c)">删除</button>
      </div>
     </div>
    </div>
   </section>
  </main>
  <aside>
   <section>
    <h2>{{editCharId?'编辑角色':'新建角色'}}</h2>
    <p v-if="charMsg" role="status" class="th-alert">{{charMsg}}</p>
    <div class="th-two">
     <label>角色名称<input v-model="editName" maxlength="40" placeholder="如 林夏"/></label>
     <label>角色定位<input v-model="editRole" maxlength="24" placeholder="主角 / 配角"/></label>
    </div>
    <label>外貌与服装锚点（用于六段式提示词）<textarea v-model="editTraits" rows="3" maxlength="300" placeholder="如：26岁东亚女性，黑长卷发空气刘海，浅灰圆领短袖T恤"></textarea></label>
    <div class="th-bar">
     <label class="th-file"><input type="file" multiple accept="image/png,image/jpeg,image/webp" @change="charImageInput"/>＋ 上传定妆图 ({{editImages.length}}/4)</label>
     <button v-if="editImages.length" @click="editImages=[]">清空</button>
    </div>
    <div v-if="editImages.length" class="th-refs">
     <div v-for="(img,i) in editImages" :key="i" class="th-refcard">
      <img :src="img" :alt="'定妆图 '+(i+1)"/>
      <button type="button" @click="editImages=editImages.filter((_,k)=>k!==i)">×</button>
     </div>
    </div>
    <div class="th-two">
     <label>绑定 RefMod（可选）<select v-model="editRefmod">
      <option value="">不绑定（使用定妆图）</option>
      <option v-for="rm in inventory.refmods" :key="rm.name" :value="rm.name">{{rm.label}} ({{rm.source==='shared'?'共享':'本地'}})</option>
     </select></label>
     <label>默认强度<input type="number" min="0" max="1" step="0.05" v-model.number="editRefmodStrength"/></label>
    </div>
    <div class="th-bar">
     <label class="th-check"><input type="checkbox" v-model="editKeepFace"/>默认保持五官</label>
     <label class="th-check"><input type="checkbox" v-model="editKeepHair"/>发型</label>
     <label class="th-check"><input type="checkbox" v-model="editKeepOutfit"/>服装</label>
    </div>
    <button class="th-primary th-go" @click="commitCharacter">保存角色</button>
    <details class="th-fold"><summary>编译 RefMod 参数参考（原生与调试 → 命令行）</summary>
     <p>在「原生与调试 → 命令行」选择 <code>refmod</code> 并填入以下参数，可将角色定妆图预编码到 <code>models/refmods/</code>：</p>
     <pre class="th-result">{{refmodHintArgs}}</pre>
    </details>
   </section>
  </aside>
 </div>

 <!-- SUB-VIEW 3: WORKFLOWS & MULTI-SELECT BATCH -->
 <div v-else class="th-library">
  <div class="th-options">
   <section v-for="item in flowPresets" :key="item.name">
    <h2>{{item.name}}</h2>
    <p>{{item.flow.size}}　·　{{item.flow.frames}} 帧　·　{{item.flow.dual?'双阶段 4 + 4':'单阶段 8 步'}}</p>
    <div class="th-bar"><button @click="applyFlow(item.name,item.flow)">打开模板 →</button></div>
   </section>
  </div>
  <section>
   <div class="th-row">
    <h2>我的工作流 · {{flowFiles.length}}</h2>
    <div class="th-bar">
     <input v-model="flowQuery" aria-label="搜索工作流" placeholder="搜索文件名" style="width:200px;margin:0"/>
     <button @click="api.shell.openFolder(flowsFolder)">工作流目录</button>
     <button @click="refreshFlows">刷新</button>
     <button class="th-primary" @click="importFlowFile">导入工作流</button>
    </div>
   </div>
   <div v-if="selectedFlows.length" class="th-queuebar">
    <span>已勾选 {{selectedFlows.length}} 个工作流（当前绑定角色 {{castSlots.length}} 人 / 额外参考图 {{pictures.length}} 张）</span>
    <div class="th-bar">
     <button @click="selectedFlows=[]">取消勾选</button>
     <button class="th-primary" :disabled="busy" @click="enqueueSelectedFlows">绑定当前角色批量入队连跑（{{selectedFlows.length}} 条）</button>
    </div>
   </div>
   <p v-if="flowMsg" class="th-alert">{{flowMsg}}</p>
   <div v-for="name in filteredFlows" class="th-line" :key="name">
    <label class="th-flowcheck"><input type="checkbox" :checked="selectedFlows.includes(name)" @change="toggleFlowSelect(name)"/><b>{{name}}</b></label>
    <div class="th-bar"><button @click="readFlowFile(name,true)">导出</button><button @click="readFlowFile(name)">在拍镜头打开</button></div>
   </div>
   <p v-if="!filteredFlows.length">{{flowFiles.length?'未找到匹配的工作流。':'尚未保存工作流，可从上方模板开始或导入 JSON。'}}</p>
   <p>兼容 <code>tela-h3/1</code>、<code>tela-h3/2</code>（含角色槽位与项目名）及 ComfyUI <code>LocalTelaH3</code> 模板。勾选多个工作流后可统一套用当前演员批量连续生成。</p>
  </section>
 </div>
</div></div>
</template>

/** Tela 0.6.3, ABI 5. No model, workflow or UI defaults are applied by this module. */
export const base='http://127.0.0.1:18766'
export const serviceId='tela-h3:native-v1'
export const routes={
 live:'GET /livez',ready:'GET /readyz',health:'GET /health',metrics:'GET /metrics',
 models:'GET /v1/models',model:'GET /v1/models/{id}',refmods:'GET /v1/refmods',
 free:'POST /free',
 generateImage:'POST /v1/images/generations',editImage:'POST /v1/images/edits',imageContent:'GET /v1/images/{id}/content',
 createVideo:'POST /v1/videos',videos:'GET /v1/videos',video:'GET /v1/videos/{id}',
 remix:'POST /v1/videos/{id}/remix',preview:'GET /v1/videos/{id}/preview',
 events:'GET /v1/videos/{id}/events',videoContent:'GET /v1/videos/{id}/content',deleteVideo:'DELETE /v1/videos/{id}',
 legacyRender:'POST /render'
} as const
Object.freeze(routes)
export type Operation=keyof typeof routes
export type Fields=Record<string,unknown>
export type Health=Fields&{ok:boolean,ready:boolean,version:string,abi_version:number,vram_loaded:boolean,jobs_in_progress:number,jobs_queued:number}
export type Card=Fields&{id:string,family:string,capabilities?:Record<string,boolean>}
export type Job=Fields&{id:string,status:string,progress:number,error?:{message?:string}}
export type Page<T>=Fields&{data:T[],has_more?:boolean,first_id?:string,last_id?:string}
export type Upload={fields?:Record<string,string>,files?:{field:string,filename:string,content_type?:string,data_base64:string}[]}
export type Options={
 id?:string,query?:Record<string,string|number|boolean|undefined>,body?:Fields,form?:Upload,
 headers?:Record<string,string>,timeout?:number,signal?:AbortSignal,onData?:(chunk:string)=>void,optionsOnly?:boolean
}
export type Request=Options&{url:string,method:'GET'|'POST'|'DELETE'|'OPTIONS',mode:'text'|'binary'|'events',timeout:number}
export type Reply={status_code:number,body:string|Uint8Array,headers?:Record<string,string>}
export type Transport=(req:Request)=>Promise<Reply>
export class TelaError extends Error{
 constructor(public status:number,message:string,public reply:Reply){super(message);this.name='TelaError'}
}
export function describeRequest(op:Operation,o:Options={}):Request{
 if(!Object.hasOwn(routes,op))throw Error('Unknown Tela operation')
 const [verb,path]=routes[op].split(' ')
 const id=o.id||''
 if(path.includes('{id}')&&(!id.trim()||id==='.'||id==='..'||/[\\/\x00-\x1f]/.test(id)))throw Error('Invalid Tela id')
 const args=Object.entries(o.query||{}).filter(([,v])=>v!==undefined)
 const query=args.map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(String(v))).join('&')
 const url=base+path.replace('{id}',encodeURIComponent(id))+(query?'?'+query:'')
 const method=o.optionsOnly?'OPTIONS':verb as Request['method']
 if(o.form&&o.body)throw Error('Use JSON or multipart')
 if((o.form||o.body)&&method!=='POST')throw Error('Unexpected request body')
 const binary=['imageContent','videoContent','preview'].includes(op)
 const stream=op==='events'||o.body?.stream===true||['true','1','on'].includes(o.form?.fields?.stream||'')
 if(stream&&!o.optionsOnly&&!o.onData)throw Error('Supply onData for SSE')
 const mode=o.optionsOnly?'text':binary?'binary':stream?'events':'text'
 return {...o,method,url,mode,timeout:o.timeout??(mode==='events'||op==='generateImage'||op==='editImage'||op==='legacyRender'?1800:binary?300:75)}
}
export function createClient(transport:Transport){
 const raw=(op:Operation,o:Options={})=>transport(describeRequest(op,o))
 async function call<T=Fields>(op:Operation,o:Options={}):Promise<T>{
  const res=await raw(op,o)
  if(res.status_code<200||res.status_code>=300){
   let msg=typeof res.body==='string'?res.body:''
   try{const e=JSON.parse(msg).error;msg=typeof e==='string'?e:e?.message||msg}catch{}
   throw new TelaError(res.status_code,'Tela '+op+' HTTP '+res.status_code+' '+msg.slice(0,800),res)
  }
  if(typeof res.body!=='string'||op==='metrics')return res.body as T
  if(!res.body.trim())return undefined as T
  try{return JSON.parse(res.body) as T}catch{throw new TelaError(res.status_code,'Invalid Tela JSON: '+op,res)}
 }
 return {
  raw,call,
  options:(op:Operation,id?:string)=>raw(op,{id,optionsOnly:true}),
  live:()=>call('live'),ready:()=>call('ready'),health:()=>call<Health>('health'),metrics:()=>call<string>('metrics'),
  free:()=>call('free',{body:{}}),
  models:()=>call<Page<Card>>('models'),model:(id='default')=>call<Card>('model',{id}),
  refmods:()=>call<Page<Fields>>('refmods'),
  generateImage:(body:Fields,onData?:Options['onData'])=>call('generateImage',{body,onData}),
  editImage:(body:Fields,onData?:Options['onData'])=>call('editImage',{body,onData}),
  imageContent:(id:string)=>call<Uint8Array>('imageContent',{id}),
  createVideo:(body:Fields)=>call<Job>('createVideo',{body}),
  videos:(query:{limit?:number,after?:string,order?:'asc'|'desc'}={})=>call<Page<Job>>('videos',{query}),
  video:(id:string)=>call<Job>('video',{id}),
  remix:(id:string,body:Fields)=>call<Job>('remix',{id,body}),
  preview:(id:string)=>call<Uint8Array>('preview',{id}),
  events:(id:string,onData:NonNullable<Options['onData']>,signal?:AbortSignal)=>call<void>('events',{id,onData,signal}),
  videoContent:(id:string)=>call<Uint8Array>('videoContent',{id}),
  deleteVideo:(id:string)=>call('deleteVideo',{id}),
  legacyRender:(body:Fields)=>call('legacyRender',{body})
 }
}
export type NativeClient=ReturnType<typeof createClient>
export const cliCommands=['render','decode','refmod','serve','doctor','quantize','pull','version','--help'] as const
Object.freeze(cliCommands)
export function cliArgs(command:typeof cliCommands[number],args:readonly string[]=[]){
 if(!cliCommands.includes(command)||args.some(a=>typeof a!=='string'||a.includes('\0')))throw Error('Invalid Tela command or argument')
 return [command,...args]
}


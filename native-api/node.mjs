/** Standalone Node 22+ transport. Never imported by Kano's renderer. */
import {spawn} from 'node:child_process'
import {basename,isAbsolute} from 'node:path'
import {base,cliArgs,createClient} from './native.js'
export * from './native.js'

export function nodeTransport({port=18766,apiKey}={}){
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port')
 return async req=>{
  if(!req.url.startsWith(base+'/'))throw Error('Only local Tela requests are supported')
  const url='http://127.0.0.1:'+port+req.url.slice(base.length)
  const headers=new Headers(req.headers)
  if(apiKey)headers.set('Authorization','Bearer '+apiKey)
  let body
  if(req.form){
   body=new FormData()
   headers.delete('Content-Type')
   for(const [k,v] of Object.entries(req.form.fields??{}))body.append(k,v)
   for(const f of req.form.files??[]){
    const file=new Blob([Buffer.from(f.data_base64,'base64')],{type:f.content_type||'application/octet-stream'})
    body.append(f.field,file,f.filename)
   }
  }else if(req.body){
   headers.set('Content-Type','application/json')
   body=JSON.stringify(req.body)
  }
  const timeout=AbortSignal.timeout(Math.ceil(req.timeout*1000))
  const signal=req.signal?AbortSignal.any([timeout,req.signal]):timeout
  const res=await fetch(url,{method:req.method,headers,body,signal,redirect:'error'})
  const meta={status_code:res.status,headers:Object.fromEntries(res.headers)}
  if(res.ok&&req.mode==='binary')return {...meta,body:new Uint8Array(await res.arrayBuffer())}
  if(res.ok&&req.mode==='events'&&res.body){
   for await(const chunk of res.body.pipeThrough(new TextDecoderStream()))await req.onData(chunk)
   return {...meta,body:''}
  }
  return {...meta,body:await res.text()}
 }
}
export const openTela=options=>createClient(nodeTransport(options))

/** Starts a process only on explicit call, never via a shell. Return value is a Node ChildProcess. */
export function runTela(exe,command,args=[],{cwd,env,signal}={}){
 if(!isAbsolute(exe)||!/^tela(?:\.exe)?$/i.test(basename(exe)))throw Error('Provide an absolute path to Tela')
 return spawn(exe,cliArgs(command,args),{cwd,env:{...process.env,...env},signal,windowsHide:true,shell:false})
}

import {base,type Transport} from './native'

// Renderer transport for the local engine only. Never follow redirects to a different endpoint.
export const embedded:Transport=async req=>{
 const url=new URL(req.url)
 if(url.origin!==base||url.username||url.password||url.hash)throw Error('仅允许当前本机 Tela 服务。')
 const headers=new Headers(req.headers)
 const controller=new AbortController()
 const abort=()=>controller.abort()
 if(req.signal?.aborted)abort()
 const timeout=setTimeout(abort,Math.max(1,Math.min(2147483647,req.timeout*1000)))
 req.signal?.addEventListener('abort',abort,{once:true})
 try{
  let body:BodyInit|undefined
  if(req.form){
   const form=new FormData()
   for(const [name,value] of Object.entries(req.form.fields||{}))form.append(name,value)
   for(const file of req.form.files||[]){
    const raw=atob(file.data_base64)
    const data=new Uint8Array(raw.length)
    for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i)
    form.append(file.field,new Blob([data],{type:file.content_type||'application/octet-stream'}),file.filename)
   }
   headers.delete('Content-Type')
   body=form
  }else if(req.body){
   headers.set('Content-Type','application/json')
   body=JSON.stringify(req.body)
  }
  const res=await fetch(url.href,{method:req.method,body,headers,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal})
  const meta={status_code:res.status,headers:Object.fromEntries(res.headers.entries())}
  if(res.ok&&req.mode==='binary')return {...meta,body:new Uint8Array(await res.arrayBuffer())}
  if(res.ok&&req.mode==='events'&&res.body){
   const stream=res.body.getReader(),decoder=new TextDecoder()
   try{
    while(true){
     const chunk=await stream.read()
     if(chunk.done)break
     const text=decoder.decode(chunk.value,{stream:true})
     if(text)await req.onData!(text)
    }
    const tail=decoder.decode()
    if(tail)await req.onData!(tail)
   }finally{await stream.cancel().catch(()=>{});stream.releaseLock()}
   return {...meta,body:''}
  }
  return {...meta,body:await res.text()}
 }finally{
  clearTimeout(timeout)
  req.signal?.removeEventListener('abort',abort)
 }
}

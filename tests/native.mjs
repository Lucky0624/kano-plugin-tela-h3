import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import plugin from '../dist/entry.js'
import {openTela,nodeTransport,cliArgs,describeRequest,TelaError,routes} from '../native-api/node.mjs'
let service
const hooks=[]
plugin.activate({services:{provide:(token,v)=>{assert.equal(token.id,'tela-h3:native-v1');service=v}},onDispose:f=>hooks.push(f)})
hooks.forEach(f=>f())
assert.deepEqual(service.routes,routes)
assert.equal(Object.keys(routes).length,20)
assert.throws(()=>describeRequest('video',{id:'../models'}))
assert.throws(()=>describeRequest('video',{id:'..'}))
assert.throws(()=>cliArgs('sh',['echo']))
assert.throws(()=>describeRequest('events',{id:'id'}))
const calls=[]
const server=createServer(async(req,res)=>{
 let body=''
 for await(const chunk of req)body+=chunk
 calls.push({method:req.method,url:req.url,body,auth:req.headers.authorization})
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
 if(req.url.endsWith('/missing')){res.writeHead(404);res.end(JSON.stringify({error:{message:'missing'}}));return}
 if(req.url.endsWith('/content')||req.url.endsWith('/preview')){res.end(Buffer.from([0,252,255]));return}
 if(req.url.endsWith('/events')||body.includes('"stream":true')){
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  res.write('event: progress\ndata: ')
  res.end('{"progress":20}\n\n');return
 }
 if(req.url==='/metrics'){res.end('tela_ready 1');return}
 res.end(JSON.stringify({ok:true,id:'test'}))
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try{
 const config={port:server.address().port,apiKey:'placeholder'}
 const client=openTela(config)
 const f={prompt:'ice',shots:[{prompt:'night'}],refs:[{type:'image'}],options:{'first-frame':'sample'},'custom-parameter':7}
 for(const [name,route] of Object.entries(routes)){
  const [method,path]=route.split(' '),id=path.includes('{id}')?'test':undefined
  if(name==='model')await client.model('test')
  else if(name==='remix')await client.remix('test',f)
  else if(name==='events'){let data='';await client.events('test',s=>data+=s);assert(data.includes('progress'))}
  else if(['preview','videoContent','imageContent'].includes(name))assert.deepEqual([...await client[name]('test')],[0,252,255])
  else if(method==='POST'&&name!=='free')await client[name](f)
  else if(id)await client[name](id)
  else await client[name]()
  const last=calls.at(-1)
  assert.equal(last.method,method)
  assert.equal(last.url,path.replace('{id}','test'))
  assert.equal(last.auth,'Bearer placeholder')
  if(method==='POST'&&name!=='free')assert.deepEqual(JSON.parse(last.body),f)
 }
 assert.equal((await client.options('videos')).status_code,204)
 assert.equal((await client.videos({after:'abc&d',limit:8})).ok,true)
 assert.equal(calls.at(-1).url,'/v1/videos?after=abc%26d&limit=8')
 await assert.rejects(client.video('missing'),e=>e instanceof TelaError&&e.status===404)
 let out=''
 await client.generateImage({stream:true,prompt:'x'},s=>out+=s)
 assert(out.includes('progress'))
 await client.call('editImage',{form:{fields:{prompt:'Ice'},files:[{field:'image',filename:'a.png',data_base64:'AQI='}]}})
 assert(calls.at(-1).body.includes('a.png'))
 const seen=[]
 const ok={status_code:200,body:'{"ok":true}'}
 const http={
  get:async url=>{seen.push(url);return ok},
  postJson:async(url,body)=>{seen.push(body);return ok},
  postForm:async(url,opts)=>{seen.push(opts.fields);return ok},
  stream:async(req,fn)=>fn('event: progress')
 }
 const kc=service.connect(http,nodeTransport(config))
 assert.equal((await kc.health()).ok,true)
 assert(seen.at(-1).endsWith('/health'))
 await kc.createVideo(f);assert.deepEqual(seen.at(-1),f)
 await kc.call('editImage',{form:{fields:{prompt:'Ice'}}});assert.equal(seen.at(-1).prompt,'Ice')
 await kc.events('test',s=>seen.push(s));assert.match(seen.at(-1),/progress/)
 assert.equal((await kc.deleteVideo('test')).ok,true)
 assert.deepEqual([...await kc.preview('test')],[0,252,255])
 const original=globalThis.fetch
 try{
  globalThis.fetch=(input,init)=>{
   const url=new URL(input)
   assert.equal(url.origin,'http://127.0.0.1:18766')
   assert.equal(init.redirect,'error')
   url.port=String(config.port)
   return original(url,init)
  }
  const builtin=service.connect(http)
  assert.equal((await builtin.options('model','default')).status_code,204)
  assert.equal((await builtin.deleteVideo('test')).ok,true)
  for(const key of ['imageContent','videoContent','preview'])assert.deepEqual([...await builtin[key]('test')],[0,252,255])
  let progress=''
  await builtin.events('test',s=>progress+=s)
  assert(progress.includes('progress'))
  await builtin.raw('editImage',{signal:new AbortController().signal,form:{files:[{field:'image',filename:'test.png',data_base64:'CAI='}]}})
  assert(calls.at(-1).body.includes('test.png'))
 }finally{globalThis.fetch=original}
 console.log('PASS route matrix, service, flags, JSON, binary, multipart, SSE, DELETE, OPTIONS, errors')
}finally{server.close()}


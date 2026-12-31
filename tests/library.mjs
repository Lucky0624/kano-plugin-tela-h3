import assert from 'node:assert/strict'
import {createRenderer,nextTick} from 'vue'
import plugin from '../dist/entry.js'
const node=tag=>({tag,props:{},children:[],text:''})
const renderer=createRenderer({
 createElement:node,createText:t=>({...node('#text'),text:t}),createComment:()=>node('#comment'),
 patchProp(n,k,prev,value){n.props[k]=value},insert(n,p,anchor){n.parent=p;p.children.splice(anchor?p.children.indexOf(anchor):p.children.length,0,n)},
 remove(n){if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1)},
 setText(n,t){n.text=t},setElementText(n,t){n.text=t;n.children=[]},
 parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1],
 insertStaticContent(t,p){const n=node('html');n.text=t;p.children.push(n);n.parent=p;return [n,n]}
})
const root='C:\\MockTela',other='D:\\MockApps\\Tela 兼容'
const installed={pluginId:'tela-h3',id:'app',name:'Tela H3',path:root,params:{},status:'stopped'}
let instances=[],pick='',preview=0,confirm=false,writes=0
const dirs=new Map([['C:\\',['MockTela','Other']],['D:\\MockApps',['Tela 兼容']]])
const paths=new Set()
for(const p of [root,other]){
 for(const name of ['tela.exe','tela.dll'])paths.add(p+'\\bin\\'+name)
}
for(const name of ['ffmpeg.exe','ffprobe.exe'])paths.add(root+'\\bin\\'+name)
const data=new Map()
const api={
 meta:{isRemoteServer:()=>false},storage:{get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)},
 apps:{list:()=>instances,getParams:()=>installed.params,setParam:async(id,k,v)=>{assert.equal(id,'app');installed.params[k]=v;writes++}},
 system:{getSnapshot:()=>null},services:{list:()=>[]},
 fs:{exists:async p=>paths.has(p),stat:async p=>({is_dir:false,size:1}),isDir:async p=>dirs.has(p),listDir:async p=>dirs.get(p).map(name=>({name,is_dir:true}))},
 ui:{openDirectory:async()=>pick,openFile:async()=>pick,confirm:async()=>confirm,previewRecipe:async r=>{assert.equal(r,plugin.recipes[0]);preview++}}
}
assert(await plugin.app.detect(root,api))
assert(!await plugin.app.detect('C:\\NotTela',api))
const discovery=await plugin.app.discoverImport(root,api)
assert.equal(discovery.binaryPath,root+'\\bin\\tela.exe')
assert.equal(discovery.initialParams.engineRoot,'')
assert.equal(await plugin.app.discoverImport('D:\\其他',api),null)
const page=plugin.pages.find(p=>p.id==='engines')
const tree=node('root'),mount=()=>{const app=renderer.createApp(page.component,{api});app.mount(tree);return app}
const settle=async()=>{await new Promise(r=>setTimeout(r,12));await nextTick()}
const flat=n=>[n,...n.children.flatMap(flat)]
const text=n=>flat(n).map(x=>x.text).join(' ')
const click=async(label)=>{const b=flat(tree).find(n=>n.tag==='button'&&text(n).trim()===label);assert(b,label+' not found: '+text(tree));assert(!b.props.disabled);await b.props.onClick({});await settle()}
let app=mount()
await settle()
assert.equal(preview,0)
assert(!text(tree).includes(root))
const paste=async value=>{flat(tree).find(n=>n.props['aria-label']==='本地 Tela 路径').props.onInput({target:{value}});await settle();await click('添加')}
await paste('Z:\\no\\such\\path')
assert(text(tree).includes('未找到有效'))
await paste('"'+other+'\\bin\\tela.exe"')
assert(text(tree).includes(other))
await click('查找本机 Tela')
assert(text(tree).includes(root))
await flat(tree).find(n=>n.tag==='button'&&text(n).trim()==='准备导入'&&text(n.parent.parent).includes(root)).props.onClick({});await settle()
assert(flat(tree).some(n=>n.tag==='input'&&n.props.value===root))
pick='D:\\MockApps'
await click('指定范围')
assert(text(tree).includes(other))
pick=other+'\\bin\\tela.exe'
await click('选择 tela.exe')
pick=other+'\\bin'
await click('选择目录')
assert.equal([...data.values()][0].length,2)
pick='D:\\invalid\\other.exe'
await click('选择 tela.exe')
assert(text(tree).includes('请选择名为'))
app.unmount()
instances=[installed];app=mount();await settle()
assert(text(tree).includes('当前引擎')&&text(tree).includes(other))
await click('使用此引擎')
assert.equal(writes,0)
confirm=true;installed.status='running'
await click('使用此引擎')
assert.equal(writes,0)
installed.status='stopped'
await click('使用此引擎')
assert.equal(writes,1)
assert.equal(installed.params.engineRoot,other)
const plan=await plugin.app.launchProvider.strategy.compile({app:installed,params:installed.params},api)
assert.equal(plan.command,other+'\\bin\\tela.exe')
assert.equal(plan.env.TELA_FFMPEG,root+'\\bin\\ffmpeg.exe')
assert.equal(plan.env.TELA_MODELS,root+'\\models')
await click('恢复自带引擎')
assert.equal(installed.params.engineRoot,'')
assert.equal(preview,0)
await click('查看下载方案 ↗')
assert.equal(preview,1)
app.unmount()
console.log('PASS engine page: local search, manual directory/exe, import, cancellation, running guard, switch, restore, explicit preview only')

import {defineService} from '@syncshio/kano-plugin-sdk'
import type {PluginApi} from '@syncshio/kano-plugin-sdk'
import {embedded} from './transport'
import {serviceId,createClient,describeRequest,routes,cliArgs,cliCommands,base,type Transport} from './native'

/** Each consumer supplies its own HTTP capability. No plugin credentials or filesystem access shared. */
export function connect(http:PluginApi['http'],extra?:Transport){
 return createClient(async req=>{
  const {method,url,mode,timeout,headers,form,body,signal}=req
  if(signal?.aborted)throw Error('Request aborted')
  if(method==='DELETE'||method==='OPTIONS'||mode!=='text'||signal)return (extra??embedded)(req)
  const options={headers,timeout,no_redirect:true}
  if(method==='GET')return http.get(url,options)
  if(form)return http.postForm(url,{...options,fields:form.fields,files:form.files})
  return http.postJson(url,body??{},options)
 })
}
export const nativeService={version:1,transport:'integrated',base,routes,cliArgs,cliCommands,describeRequest,createClient,connect}
export const nativeToken=defineService<typeof nativeService>(serviceId)


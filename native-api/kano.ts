// For consumers inside another Kano plugin. No Node runtime required.
import {defineService} from '@syncshio/kano-plugin-sdk'
import type {PluginApi} from '@syncshio/kano-plugin-sdk'
import {serviceId,type NativeClient,type Transport} from './native.js'
type Core=typeof import('./native.js')
export type TelaService=Pick<Core,'base'|'routes'|'describeRequest'|'createClient'|'cliArgs'|'cliCommands'>&{
 version:number
 transport:'integrated'
 connect(http:PluginApi['http'],extra?:Transport):NativeClient
}
export const TelaNative=defineService<TelaService>(serviceId)
export function getTela(api:PluginApi,extra?:Transport){
 const service=api.services.consume(TelaNative)
 if(!service)throw Error('请先启用 Tela H3 2.3.0 或更新版本。')
 return service.connect(api.http,extra)
}

import type {ChildProcess} from 'node:child_process'
import type {Transport,NativeClient,cliCommands} from './native.js'
export * from './native.js'
export type NodeConfig={port?:number,apiKey?:string}
export declare function nodeTransport(config?:NodeConfig):Transport
export declare function openTela(config?:NodeConfig):NativeClient
export declare function runTela(exe:string,command:typeof cliCommands[number],args?:readonly string[],options?:{cwd?:string,env?:Record<string,string>,signal?:AbortSignal}):ChildProcess

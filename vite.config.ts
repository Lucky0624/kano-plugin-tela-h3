import { defineConfig } from "vite"
import { kanoPlugin } from "@syncshio/kano-plugin-sdk/vite"
import vue from "@vitejs/plugin-vue"
export default defineConfig({plugins:[vue(),kanoPlugin()]})

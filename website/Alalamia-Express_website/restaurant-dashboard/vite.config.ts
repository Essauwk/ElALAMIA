import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig({base:'./',envDir:'..',plugins:[react(),tailwind()],server:{host:'127.0.0.1',port:5174,strictPort:true,proxy:{'/api/restaurant':{target:'http://127.0.0.1:'+(process.env.ALALAMIA_BACKEND_PORT??'4170'),ws:true}}}})

import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig({
 base:'./',envDir:'..',plugins:[react(),tailwind()],
 build:{rollupOptions:{output:{manualChunks:{framework:['react','react-dom/client'],charts:['recharts']}}}},
 server:{host:'127.0.0.1',port:5173,strictPort:true,proxy:{'/api/admin':{target:'http://127.0.0.1:'+(process.env.ALALAMIA_BACKEND_PORT??'4170'),ws:true,headers:{'x-local-admin':process.env.ALALAMIA_ADMIN_KEY??''}} }}
})

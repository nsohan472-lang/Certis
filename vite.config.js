import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The Mixpanel project token, set in Vercel as MIXPANEL_TOKEN. It is meant to be public; no other variable is passed through.
  define: { __MIXPANEL_TOKEN__: JSON.stringify(process.env.MIXPANEL_TOKEN || '') },
})

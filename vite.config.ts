import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  build: { chunkSizeWarningLimit: 900 },
  // Lets a tunnel (Cloudflare or ngrok) serve the local preview for sharing.
  preview: { allowedHosts: true },
});

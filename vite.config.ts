import { defineConfig } from 'vite';

// The client lives in /client. In dev, API + websocket traffic is proxied
// to the Node server (port 3001) so the whole game runs from one URL.
const SERVER = `http://localhost:${process.env.SERVER_PORT ?? 3001}`;

export default defineConfig({
  root: 'client',
  publicDir: 'public', // logo + app icons (client/public)
  server: {
    port: 5173,
    proxy: {
      '/api': SERVER,
      '/socket.io': { target: SERVER, ws: true },
    },
  },
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
  },
});

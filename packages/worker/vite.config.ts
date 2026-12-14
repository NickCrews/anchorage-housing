import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Builds the `visualize` MCP App view (view/) into one self-contained
 * dist/view/index.html, which src/mcp.ts bundles as a text module. Hosts
 * render it in a sandboxed iframe that blocks external scripts by default,
 * so everything, Chart.js and Leaflet included, is inlined.
 */
export default defineConfig({
  root: fileURLToPath(new URL('./view', import.meta.url)),
  plugins: [viteSingleFile()],
  build: {
    outDir: fileURLToPath(new URL('./dist/view', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
  },
});

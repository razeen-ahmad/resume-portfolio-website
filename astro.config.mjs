import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import { SITE_URL } from './src/lib/config.ts';

// Fully static build; the Worker in src/worker serves it and handles /mcp.
export default defineConfig({
  site: SITE_URL,
  integrations: [mdx()],
  build: { format: 'directory' },
});

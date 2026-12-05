import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';

// Fully static build; the Worker in src/worker serves it and handles /mcp.
export default defineConfig({
  site: 'https://razeenahmad.com',
  integrations: [mdx()],
  build: { format: 'directory' },
});

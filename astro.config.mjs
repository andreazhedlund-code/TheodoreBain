// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  vite: {
    plugins: [tailwindcss()]
  },
  integrations: [sitemap()],
  // Byt till din riktiga adress när du har en egen domän
  site: "https://theodorebain.pages.dev"
});

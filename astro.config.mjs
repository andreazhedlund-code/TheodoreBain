// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: "JetBrains Mono",
      cssVariable: "--font-mono",
      fallbacks: ["monospace"],
      weights: [400, 500, 700],
    }],
  vite: {
    plugins: [tailwindcss()]
  },
  integrations: [sitemap()],
  // Byt till din riktiga adress när du har en egen domän
  site: "https://theodorebain.pages.dev"
});

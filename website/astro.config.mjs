// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://gridworkz.com',
  integrations: [
    starlight({
      title: 'Gridworkz Docs',
      // The site has its own 404 page featuring Via (src/pages/404.astro).
      disable404Route: true,
      logo: { src: './src/assets/logo.png', alt: 'Gridworkz' },
      favicon: '/favicon.png',
      customCss: ['./src/styles/tokens.css', './src/styles/starlight.css'],
      head: [
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
        { tag: 'link', attrs: { rel: 'manifest', href: '/site.webmanifest' } },
        { tag: 'meta', attrs: { property: 'og:image', content: 'https://gridworkz.com/og-image.png' } },
        { tag: 'meta', attrs: { property: 'og:image:type', content: 'image/png' } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: 'Gridworkz logo and the line: Open silicon, simulated from design to fab.' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: 'https://gridworkz.com/og-image.png' } },
        { tag: 'meta', attrs: { name: 'twitter:image:alt', content: 'Gridworkz logo and the line: Open silicon, simulated from design to fab.' } },
      ],
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/kubeworkz' }],
      // Add new docs pages here (docs live in the repo-root docs/ folder).
      sidebar: [
        { label: 'Start here', items: [{ label: 'Overview', slug: 'docs' }, 'docs/quickstart'] },
        { label: 'Hardware', items: ['docs/hardware/riscv64', 'docs/hardware/npu', 'docs/hardware/g100', 'docs/hardware/pta', 'docs/hardware/pinout'] },
        { label: 'Software', items: ['docs/software/grxcp'] },
      ],
    }),
    sitemap(),
  ],
});

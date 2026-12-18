# gridworkz.com

Marketing site + docs for Gridworkz. Built with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build). Docs pages come from the repo-root [`docs/`](../docs) folder and are served at `/docs`.

## Run it

Requires Node 24 (see `.nvmrc`).

```bash
cd website
npm install
npm run dev      # http://localhost:4321
npm run build    # static output in dist/
```

**Deploy:** Netlify picks up `netlify.toml` at the repo root automatically. On Vercel, set the project's Root Directory to `website` (settings in `website/vercel.json`) and Node.js to 24.x.

## Where things live

| Path | What |
|---|---|
| `src/site.ts` | Repo URL, version, contact email (used site-wide), feature flags |
| `src/styles/tokens.css` | Brand colours and fonts |
| `src/pages/` | Home, Technology, Labs, Manifesto, Company |
| `src/components/Architecture.astro` | Clickable block diagram + side panel |
| `src/components/Terminal.astro` | Quickstart terminal + waveform |
| `src/pages/playground/showcase/` | Simulation showcase pages (rendered from the fetched bundle) |
| `scripts/fetch-showcase.mjs` | Fetches and verifies the `showcase` branch bundles before a build |
| `scripts/check-showcase.mjs` | Fails the build if a showcase page differs from its bundle or the bundle is stale |
| `../docs/` | Docs pages (Markdown) |

## Before launch

- [ ] Confirm or replace every figure marked **TARGET** / **TBC** (Technology page, photonic docs)
- [ ] Real founder bios and photos (`src/pages/company.astro`)
- [ ] Grant datasheet PDF at `public/gridworkz-grant-datasheet.pdf`
- [ ] Confirm grant eligibility wording (NSF / NSERC) on `/labs`
- [ ] Wire the lab request form (Netlify Forms works as-is; on Vercel use Formspree or similar)
- [ ] Enable Plausible (snippet commented in `src/layouts/Base.astro`)
- [ ] Social share image (`og:image`)
- [ ] Replace the "coming soon" terminal output (`src/components/Terminal.astro`) with real simulator output
- [ ] Confirm license choice for RTL (Apache 2.0 vs Solderpad / CERN-OHL)

## Simulation showcase

`npm run build` runs `scripts/fetch-showcase.mjs` before Astro. It fetches the top-level `manifest.json` from `kubeworkz/grxcp`'s `showcase` branch, then each backend's `manifest.json`, records and traces, and checks every digest against the manifest. It also fetches the source, `workload.json` and `docs/conformance.md` at each record's build commit and checks the source digest against the record. The files go to `public/showcase/` and the build-time snapshot to `.showcase/bundle.json`; both are gitignored. On any failure both are removed and the showcase page says it is unavailable, while the build goes on.

The pages are generated from the snapshot: `/playground/showcase` and one page per workload item. Every page shows the model-number banner with backend, build SHA and date, the conformance rate, the result and streams, launch cycles, device properties, source, trace and record links.

After `astro build`, `scripts/check-showcase.mjs` runs as part of `npm run build`. It compares each built page's data with the bundle, checks the rendered values, and fetches the published `showcase` manifest again. If the published manifest moved since the fetch, or a page does not match its bundle, the check exits non-zero and the build fails.

`SHOWCASE_URL` overrides the bundle branch base (http, https or file) for local testing. `SHOWCASE_RAW_URL` overrides the raw repository base for the source, workload and conformance files.

## Live GitHub stats bar

A strip under the homepage hero showing stars, contributors, open pull requests and forks, **summed across the repos in `statsRepos`** (`src/site.ts`): grx930, grxgpu and grxcp. Contributors who work on several repos are counted once. Read from GitHub on every deploy.

- **On/off:** `showRepoStats` in `src/site.ts`.
- **Verified builds:** `verify: { repo, workflow }` points at `kubeworkz/grx930`'s `sim-replays.yml`; its successful runs on `main` fill the fourth tile (in place of Forks) and link to `/playground/replays`. If that lookup fails, the bar keeps the Forks tile.
- Uses the `GITHUB_TOKEN` Netlify environment variable. If any repo can't be read during a deploy, the bar is left out rather than showing partial numbers.

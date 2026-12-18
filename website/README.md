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

**Deploy:** Netlify picks up `netlify.toml` at the repo root automatically. On Vercel, set the project's Root Directory to `website` (settings in `website/vercel.json`) and Node.js to 24.x. If gridworkz.com stops updating after a push to `main`, follow the [deploy runbook](#deploy-runbook).

## Deploy runbook

Use this when gridworkz.com still shows an old build after a push to `main`, or when the site is linked to the wrong repository. You need a Netlify team role that can change settings (Developer or Owner), and admin access to the `kubeworkz` GitHub organization. Do not create a new site: the domain and forms belong to the existing site.

1. Log in at https://app.netlify.com and open the site whose production domain is `gridworkz.com` (Project overview → Domain management → Production domains).
2. Open **Project configuration → Developer settings → Continuous deployment → Repository**. Select **Manage repository → Link to a different repository** (or **Link repository** if no repository is shown), then **GitHub → `kubeworkz/gridworkz-core`**. If the repository is not listed, select **Configure Netlify on GitHub** and give the Netlify GitHub App access to it, or do this at https://github.com/settings/installations. Save.
3. Open **Project configuration → Developer settings → Continuous deployment → Branches and deploy contexts → Configure**. Set **Production branch** to `main` and save.
4. Open **Project configuration → Developer settings → Continuous deployment → Build settings → Configure**. Set **Base directory** to `website`, **Build command** to `npm run build`, **Publish directory** to `dist`, and **Build status** to **Active builds**. Save. The root `netlify.toml` sets these values and Node 24, and it overrides the UI settings.
5. Open the **Deploys** tab. Select **Activate builds** if it is shown. Unlock auto publishing if the site is locked.
6. Select **Trigger deploy → Clear cache and deploy site** (or **Deploy site** if that option is not shown). Wait for the deploy of the latest `main` commit. If it succeeds but is not live, open it and select **Publish deploy**.
7. Check the deploy log for `[showcase] pages match the bundle` and `37 page(s) built`. Then open `/playground/showcase/`, `/playground/showcase/01_vector_add/`, `/playground/kernels/` and `/build-log/`. The build log page must show today's date, not an old one.

Run `npm run check:deploy` in `website/` to check the live site against the latest `main` commit. It fails when the build-log date is older than `main`, the live build commit differs from `main`, or the showcase pages are missing. Set `SITE_URL` to check another base, such as `http://127.0.0.1:4321`. Set `GITHUB_TOKEN` if the GitHub API rate limit is hit.

If the deploy fails:

- `[showcase] FAIL stale bundle: the published showcase manifest changed since fetch`: wait one minute and trigger the deploy again.
- The showcase page loads but says it is not available: the build could not fetch the showcase files. Check the deploy log for the fetch step.

Netlify docs: [repository linking](https://docs.netlify.com/build/git-workflows/repo-permissions-linking), [build settings](https://docs.netlify.com/build/configure-builds/overview), [stop or activate builds](https://docs.netlify.com/build/configure-builds/stop-or-activate-builds), [deploy overview](https://docs.netlify.com/deploy/deploy-overview), [manage deploys](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview).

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
| `scripts/check-deploy.mjs` | Checks that gridworkz.com serves the latest `main` build and the showcase pages |
| `../docs/` | Docs pages (Markdown) |

## Before launch

- [ ] Confirm or replace every figure marked **TARGET** / **TBC** (Technology page, photonic docs)
- [ ] Real founder bios and photos (`src/pages/company.astro`)
- [x] Grant datasheet PDF at `public/gridworkz-grant-datasheet.pdf`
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

### Set `GITHUB_TOKEN` in Netlify

Both the stats bar and the [build log](/build-log/) read the GitHub API at build time. Without a valid token, the build log falls back to git history ("From the repository's git history") and the stats bar is left out. To set it up:

1. Create a GitHub token. Use a fine-grained token with **Repository access** set to **Public repositories (read-only)** and **Permissions** set to **Actions: Read-only** and **Pull requests: Read-only** (Metadata read is added automatically). Or use a classic token with the `public_repo` scope.
2. In Netlify, open the `gridworkz.com` site, then **Project configuration → Environment variables → Add a variable → Add a single variable**.
3. Enter these values:
   - **Key:** `GITHUB_TOKEN`
   - **Value:** the token from step 1.
   - **Scopes:** check **Builds**. Functions, runtime and post processing are not needed.
   - **Deploy contexts:** **Production**, or **All deploy contexts** if deploy previews should show the data too.
   - Turn on the secret toggle if it is shown.
4. Save, then open **Deploys → Trigger deploy → Clear cache and deploy site**. Adding or changing the variable does not rebuild the current deploy by itself.
5. Open the deploy log and check that there is no `[build-log]` or `[repo-stats]` warning. Then check that `/build-log/` says "From GitHub pull requests" and that the home page shows the stats bar.

If a `GITHUB_TOKEN` variable already exists, edit it and check its **Scopes** and **Deploy contexts** first: a variable scoped only to Functions or Runtime is invisible to the build. In the deploy log, a `GitHub API 401` warning means the token is bad or expired, and a `GitHub API 403` warning means the anonymous rate limit was hit.

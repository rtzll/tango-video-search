# Tango Video Search

**Problem:** YouTube search for tango performances is inefficient. Results are
buried due to YouTube's algorithmic sorting and inconsistent metadata.

**Solution:** Tango Video Search provides a streamlined interface to filter by
dancers, orchestra, song, singer, event, year, or YouTube channel with minimal
friction.

**How it works:** It’s powered by an LLM-curated index built from YouTube
metadata. That means faster, more accurate retrieval of the performances you're
looking for.

## Features

- Filter videos by dancer combinations and orchestras
- Refine results by song, singer, event, year, or YouTube channel
- Responsive video grid layout
- Quick filtering through video cards
- Video metadata display

## Tech Stack

- **Framework**: [Effect UI](https://ui.effect.website/) with Effect v4
- **UI**: [Effect UI Kit](https://github.com/Effect-TS/ui/tree/main/packages/ui-kit),
  [Tailwind CSS](https://tailwindcss.com/), and [Radix Icons](https://www.radix-ui.com/icons)
- **Database**: [Cloudflare D1](https://developers.cloudflare.com/d1/) with
  [Drizzle ORM](https://orm.drizzle.team/)
- **Runtime**: [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- **Tooling**: [Vite+](https://viteplus.dev/) through the `vp` CLI

## Development

Requires Node.js 24.11 or newer and the Vite+ `vp` CLI. Database update commands
also require the `sqlite3` CLI.

Install dependencies:

```sh
vp install --frozen-lockfile
```

Load the latest local SQLite snapshot into local D1:

```sh
vp run db:update --local --reset
```

Run the Vite development server:

```sh
vp run dev
```

Run the built Worker locally through Wrangler:

```sh
vp run preview
```

### Browser exploration

Run `vp run test` for deterministic regression tests. Use
[Bombadil](https://antithesishq.github.io/bombadil/) after changes to filters,
navigation, caching or Effect UI. It tries different sequences of clicks,
typing, keyboard selection, scrolling and history navigation.

The optional browser commands require Chrome or Chromium and a populated
local D1 database. The pinned Bombadil package supports Linux (x64 and arm64)
and Apple silicon macOS. The runner builds the app and starts its own local
Worker at `http://127.0.0.1:18787`. Run one exploration at a time.

The checks compare each return to the unfiltered first page with the initial
video IDs and count. If the local database refreshes during a run, start a
new run on the updated snapshot.

```sh
vp run test:explore
vp run test:explore --duration 5m --mobile
vp run test:explore --duration 30s --keep-trace
```

Exploration and replay use a private Chrome profile for each run. The runner
closes its own headless browser and removes the profile on completion, failure,
or Ctrl+C. Other Chrome sessions stay open.

The default run lasts up to two minutes and stops at the first violation.
`--mobile` sets a 375 × 740 viewport. Failed runs keep a trace with screenshots
in `.cache/bombadil/`. Successful runs remove their trace unless you pass
`--keep-trace`. To inspect or replay a failure, substitute the printed path
for the example below.

```sh
vp exec bombadil browser inspect .cache/bombadil/recording.bin
vp run test:reproduce .cache/bombadil/recording.bin
```

Keep the same data snapshot and filename for replay. The runner recognizes
mobile recordings by the `.mobile.bin` suffix. Timing can vary between runs.
Turn confirmed failures into focused regression tests in `app/`. The
[browser checks](tests/bombadil/specification.ts) run separately from
`vp run check` and the pull request workflow.

### Inspecting the browser bundle

Run `vp run build:analyze` and open `build/analyze/client-bundle.html` in a browser.
Click a package or folder to focus on it, and hover over a module to see its
size. The report and source maps go to `build/analyze/`.

### Database

> [!NOTE]
> The database is not included in the repository.

The application reads from a D1 binding named `DB`. Local data updates are
generated from the newest `data/sqlite-YYYY-MM-DD.db` snapshot. The schema
includes:

- Videos (YouTube metadata)
- Performances (tango-specific metadata)
- Dancers, Orchestras, Songs, Singers, and Curations

Useful commands:

```sh
vp run db:update --sql-only
vp run db:update --local --reset
vp run db:update --remote
```

### Updating dependencies

Update to the latest stable versions, keeping Node.js types on 24.x:

```sh
vp update --latest '!@types/node'
vp update @types/node
vp run check
```

## Deployment

Cloudflare deployment is handled by Cloudflare Workers Builds after the GitHub
repository is connected in Cloudflare:

- Pushes to `main` deploy production.
- Non-production branch builds upload Cloudflare preview versions.
- GitHub Actions runs repository checks on PRs and pushes to `main`.
- Node.js 24 is pinned with `.node-version` for Cloudflare Builds.

```sh
vp run check
vp run deploy
```

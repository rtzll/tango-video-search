# Tango Video Search

**Problem:** YouTube search for tango performances is inefficient. Results are
buried due to YouTube's algorithmic sorting and inconsistent metadata.

**Solution:** Tango Video Search provides a streamlined interface to filter by
dancers, orchestra, song, singer, event, year, or YouTube channel with minimal
friction.

**How it works:** It’s powered by an LLM-curated index built from YouTube
metadata. That means faster, more accurate retrieval of the performances you're
looking for.

The homepage link preview uses a crop of the thumbnail for
[Clarisa Aragón and Jonathan Saavedra dancing to Osvaldo Pugliese’s “Gallo Ciego”](https://www.youtube.com/watch?v=ClmiUh-r9H4)
at Ganas de Tango in Bucharest, June 2025. Videography by Modus Vivendi.
The source image belongs to its respective rights holders.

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
- **Tooling**: [Vite+](https://viteplus.dev/) and the [Cloudflare CLI](https://developers.cloudflare.com/cf/) (`cf`)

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

Preview the built Worker locally with the Cloudflare Vite plugin:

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
```

The local update loads one snapshot with `cf d1 migrations apply --local`.
It records each run in `snapshot_imports` so you can reload the same snapshot.
Development, preview, and browser tests share `.cloudflare/state`.

For remote updates, sign in once with the Cloudflare CLI, then run the import.

```sh
vp exec cf auth login
vp run db:update --remote --reset
```

The [D1 bulk import](https://developers.cloudflare.com/api/d1/methods/import/)
uses your active `cf` profile and asks you to choose an account if necessary.
It replaces the catalog and temporarily blocks queries. Use `--dry-run` to
check the target without signing in. Add `--verbose` to any `db:update`
command to see file paths, commands, and import progress.

For unattended imports, pass `--yes` and set `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` in your CI secret store. The token needs D1 Write
permission for the target account.

### Updating dependencies

Update to the latest stable versions, keeping Node.js types on 24.x:

```sh
vp update --latest '!@types/node'
vp update @types/node
vp run check
```

## Deployment

The Worker and its bindings are defined in `cloudflare.config.ts`. After
connecting the repository, configure [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)
with an empty build command. Both commands below build the project.

- Set the production deploy command for `main` to `npx cf deploy`.
- Set the Worker Previews command for other branches to `npx cf previews deploy`.
- GitHub Actions runs repository checks on PRs and pushes to `main`.
- Node.js 24 is pinned with `.node-version` for Cloudflare Builds.

```sh
vp run check
vp run deploy
```

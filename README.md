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
- Share a search with the dancers and orchestra on its link preview

## Search link previews

Try [Juana Sepúlveda and Chicho Frúmboli dancing to Juan D’Arienzo](https://tvs.christianrotzoll.com/?dancer1=Juana+Sepulveda&dancer2=Chicho+Frumboli&orchestra=Juan+D%27Arienzo).
The [preview](https://tvs.christianrotzoll.com/preview.png?dancer1=Juana+Sepulveda&dancer2=Chicho+Frumboli&orchestra=Juan+D%27Arienzo)
keeps the dancer order and orchestra from the link. The portrait represents the
couple and may come from a different performance. Changing the music or swapping
the dancers keeps the portrait. The homepage and every search without a matching
portrait use a [close-up of Agustina Piaggio and Carlitos Espinoza’s footwork](https://tvs.christianrotzoll.com/preview.png).
This includes single dancers, orchestra-only searches, other filters and
paginated links, even when the search has no results.

The initial HTML points Open Graph and Twitter to the same image. On a request
for `/preview.png`, the Worker checks the cache, looks up any supplied names
in D1 and renders a 1200 × 630 PNG with Resvg. The default card needs no
database query. The Worker caches each result for a day. The
[renderer, fonts and stills](workers/preview/) stay in the Worker. Rendering
requires no requests to YouTube.

### Image credits

The links below open the source videos near the frames used in search previews.
The uploaders selected [YouTube’s Creative Commons Attribution option](https://support.google.com/youtube/answer/2797468?hl=en)
([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The project’s BSD
license covers the code. The source images retain their own licenses.

Tango Video Search crops the frames, adjusts contrast, adds a pink tint
and fades the edges. Some background details were darkened or
retouched. Each preview adds the search text, logo and creator credit.
The footwork in every preview without a matching portrait comes from Alejandro
Rumolino’s video of Agustina Piaggio and Carlitos Espinoza in Crete. The images
illustrate searches and imply no endorsement by the dancers or filmmakers.

| Dancers                              | Source and frame                                                                                                                                                  | Video by                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Juana Sepúlveda & Chicho Frúmboli    | [Chicho & Juana - 10th anniversary of ‘El Garrón](https://www.youtube.com/watch?v=xcKGgM_eeOQ&t=111s) · 1:51.17                                                   | Alejandro Rumolino                                      |
| Clarisa Aragón & Jonathan Saavedra   | [Preview “Music Interpretation. Textures in the Music” by Clarisa Aragón & Jonathan Saavedra](https://www.youtube.com/watch?v=idl8ggxu9qs&t=35s) · 0:35.24        | Dancershape                                             |
| Ariadna Naveira & Fernando Sánchez   | [Ariadna Naveira & Fernando Sanchez - Catania Tango Festival 2023](https://www.youtube.com/watch?v=7HfsMwIQKbE&t=94s) · 1:34.05                                   | Alejandro Rumolino                                      |
| Agustina Piaggio & Carlitos Espinoza | [@carlitos_agustina_tango @alosamigostangofestival festival , Crete, Greece #dance #tango #dancer](https://www.youtube.com/watch?v=L2hi6Odx_DI&t=26s) · 0:26.03   | Alejandro Rumolino                                      |
| Carlitos Espinoza & Noelia Hurtado   | [El Cachivache Quinteto - Carlitos y Noelia - PUNK TANGO](https://www.youtube.com/watch?v=WwRlL689PCk&t=143s) · 2:23.74                                           | Diego Tomasevic for El Cachivache Quinteto              |
| Vanesa Villalba & Facundo Piñero     | [Facundo Piñero y Vanesa Villalba - A mis viejos - Catania Tango Festival](https://www.youtube.com/watch?v=n1BxbeTL6NE&t=115s) · 1:55.82                          | Alejandro Rumolino                                      |
| Lorena Tarantino & Gianpiero Galdi   | [Gianpiero Galdi & Lorena Tarantino Lorena Caras de Tango 2023](https://www.youtube.com/watch?v=OKw0VH-CxiY&t=138s) · 2:18.54                                     | Alejandro Rumolino                                      |
| Fausto Carpino & Stéphanie Fesneau   | [Fausto Carpino y Stephanie Fesneau \| IL FORTINO - Turin (1-5)](https://www.youtube.com/watch?v=l_6uv1-y4Fw&t=121s) · 2:01.99                                    | Tango en Video / Johnny D. Flower (Chasing the Horizon) |
| Roxana Suárez & Sebastián Achával    | [Show Sebastian Archaval & Roxana Suarez. Bailemos Tango Festival 2021. Танго в Києві. 2021-10-21.](https://www.youtube.com/watch?v=v69mtaucCAo&t=132s) · 2:12.75 | SergLit                                                 |
| Paula Tejeda & Lucas Carrizo         | [Paula & Lucas dance tango @ Club Milonga (2/3)](https://www.youtube.com/watch?v=OucrHYWhHqE&t=190s) · 3:10.69                                                    | ZeGhostbear                                             |

The Worker uses two subsets of [Inter](https://github.com/rsms/inter),
licensed under the [SIL Open Font License 1.1](workers/preview/OFL.txt).
When adding new characters, update both subsets and `widths.json` together.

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

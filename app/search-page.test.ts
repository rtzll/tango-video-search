import { Deferred, Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { Html, type HtmlHead, HtmlServer } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { describe, expect, it, vi } from "vite-plus/test";

import { App, appProps, appPropsFor } from "./root";
import { AppRoute } from "./routes";
import { SearchFacetsQuery, SearchQueryError, SearchResultsQuery } from "./search-page-data";

const noopHtmlHost = Layer.succeed(Html.Host, {
	blur: () => undefined,
	focus: () => undefined,
	measure: () => ({ bottom: 0, height: 0, left: 0, right: 0, top: 0, width: 0, x: 0, y: 0 }),
	requestSubmit: () => false,
	scrollIntoView: () => undefined,
	select: () => undefined,
	showPicker: () => false,
});

const sampleFacets = {
	formattedLastUpdate: "November 27, 2026",
	options: {
		channel: [{ count: 2, label: "Tango Channel", value: "ch-1" }],
		dancer1: [
			{ count: 2, label: "Agustina Piaggio", value: "Agustina Piaggio" },
			{ count: 1, label: "Carlitos Espinoza", value: "Carlitos Espinoza" },
		],
		dancer2: [
			{ count: 2, label: "Agustina Piaggio", value: "Agustina Piaggio" },
			{ count: 1, label: "Carlitos Espinoza", value: "Carlitos Espinoza" },
		],
		event: [{ count: 1, label: "Berlin Festival", value: "Berlin Festival" }],
		orchestra: [{ count: 2, label: "Juan D'Arienzo", value: "Juan D'Arienzo" }],
		singer: [{ count: 1, label: "Alberto Echagüe", value: "Alberto Echagüe" }],
		song: [{ count: 2, label: "Paciencia", value: "Paciencia" }],
		year: [{ count: 2, label: "2024", value: "2024" }],
	},
};

function makePageResults(page: number) {
	return {
		initialVideos: [
			{
				channelId: "ch-1",
				channelTitle: "Tango Channel",
				dancers: page === 1 ? ["Agustina Piaggio", "Carlitos Espinoza"] : ["Page Two Dancer"],
				event: "Berlin Festival",
				id: `video-${page}`,
				orchestra: "Juan D'Arienzo",
				singers: ["Alberto Echagüe"],
				songTitle: "Paciencia",
				title: `Performance ${page}`,
				year: 2024,
			},
		],
		page,
		totalPages: 2,
		totalVideos: 20,
	};
}

function renderSearchHead(url: string, lastPage = 2) {
	return Effect.runPromise(
		HtmlServer.renderToHtml(App, appPropsFor(url)).pipe(
			Effect.provide([
				Router.static({ routes: AppRoute, url }),
				SearchResultsQuery.toLayer(({ page }) =>
					Effect.succeed({ ...makePageResults(Math.min(page, lastPage)), totalPages: lastPage }),
				),
				SearchFacetsQuery.toLayer(() => Effect.succeed(sampleFacets)),
			]),
		),
	);
}

describe("SearchPage and App interactions", () => {
	it("toggles a card filter into the URL and skips refetching on visibility changes", async () => {
		const fetchResults = vi.fn(({ page }: { readonly page: number }) =>
			Effect.succeed(makePageResults(page)),
		);
		const fetchFacets = vi.fn(() => Effect.succeed(sampleFacets));

		const layers = Layer.mergeAll(
			TestHost.layer(),
			noopHtmlHost,
			Router.memory({ routes: AppRoute, url: "/" }),
			SearchResultsQuery.toLayer(fetchResults),
			SearchFacetsQuery.toLayer(fetchFacets),
		);

		await Effect.runPromise(
			Effect.gen(function* () {
				const play = yield* HtmlPlay.make(App, appProps);
				const router = yield* Router.Router;
				const host = yield* TestHost.TestHost;

				yield* play.expect(Locator.text("Agustina Piaggio")).toExist();
				expect(fetchResults).toHaveBeenCalledTimes(1);
				expect(fetchFacets).toHaveBeenCalledTimes(1);

				// Switching away to YouTube and returning should not refetch within staleTime.
				host.visibility.set(false);
				host.visibility.set(true);
				yield* TestHost.settle;
				expect(fetchResults).toHaveBeenCalledTimes(1);
				expect(fetchFacets).toHaveBeenCalledTimes(1);

				// Clicking a dancer pill pushes the filter into the URL.
				yield* play.click(HtmlLocator.role("button", { name: "Agustina Piaggio" }));
				const params = new URL(router.location().url, "https://test.invalid").searchParams;
				expect(params.get("dancer1")).toBe("Agustina Piaggio");
				expect(fetchResults).toHaveBeenCalledTimes(2);
				expect(fetchFacets).toHaveBeenCalledTimes(2);
			}).pipe(Effect.scoped, Effect.provide(layers)),
		);
	});

	it.each(["second dancer", "song"])(
		"keeps the %s picker searchable without offering stale options while filters load",
		async (field) => {
			const pending = Deferred.makeUnsafe<void>();
			const filtered = {
				...sampleFacets,
				options: {
					...sampleFacets.options,
					dancer2: sampleFacets.options.dancer2.slice(1),
					song: [{ count: 1, label: "La Yumba", value: "La Yumba" }],
				},
			};
			const layers = Layer.mergeAll(
				TestHost.layer(),
				noopHtmlHost,
				Router.memory({ routes: AppRoute, url: "/" }),
				SearchResultsQuery.toLayer(({ page }) => Effect.succeed(makePageResults(page))),
				SearchFacetsQuery.toLayer(({ filters }) =>
					filters.dancer1
						? Effect.as(Deferred.await(pending), filtered)
						: Effect.succeed(sampleFacets),
				),
			);

			await Effect.runPromise(
				Effect.gen(function* () {
					const play = yield* HtmlPlay.make(App, appProps);
					yield* play.click(HtmlLocator.role("button", { name: "Agustina Piaggio" }));
					const dancer = field === "second dancer";
					yield* play.click(
						dancer
							? HtmlLocator.role("combobox", { name: "Select second dancer" })
							: HtmlLocator.role("button", { name: "Where: choose performance details" }),
					);
					yield* play.expect(HtmlLocator.role("option")).toBeAbsent();
					yield* play.expect(Locator.text("Loading options…")).toExist();
					const input = HtmlLocator.role("combobox", {
						name: dancer ? "Search dancer" : "Search song",
					});
					const query = dancer ? "carl" : "yumba";
					yield* play.type(input, query);
					yield* play.keydown(input, "Enter");
					yield* play.expectIgnored();
					Locator.fire(play.root.get(input), "keyup", {
						key: "Enter",
						composing: false,
						pressedElsewhere: false,
					});
					yield* play.expect(input).toHaveValue(query);
					yield* Deferred.succeed(pending, undefined);
					yield* TestHost.settle;
					yield* play.expect(Locator.text("Loading options…")).toBeAbsent();
					yield* play
						.expect(HtmlLocator.role("option", { name: dancer ? /Carlitos/ : /La Yumba/ }))
						.toExist();
					expect(play.root.all(HtmlLocator.role("option"))).toHaveLength(1);
					yield* play.keydown(input, "Enter");
					const router = yield* Router.Router;
					const params = new URL(router.location().url, "https://test.invalid").searchParams;
					expect(params.get(dancer ? "dancer2" : "song")).toBe(
						dancer ? "Carlitos Espinoza" : "La Yumba",
					);
				}).pipe(Effect.scoped, Effect.provide(layers)),
			);
		},
	);

	it("blocks stale pagination and cards while a new search loads but keeps Reset usable", async () => {
		const pending = Deferred.makeUnsafe<void>();
		const layers = Layer.mergeAll(
			TestHost.layer(),
			noopHtmlHost,
			Router.memory({ routes: AppRoute, url: "/" }),
			SearchResultsQuery.toLayer(({ filters }) =>
				filters.dancer1
					? Effect.as(Deferred.await(pending), {
							...makePageResults(1),
							totalPages: 1,
							totalVideos: 1,
						})
					: Effect.succeed(makePageResults(1)),
			),
			SearchFacetsQuery.toLayer(() => Effect.succeed(sampleFacets)),
		);

		await Effect.runPromise(
			Effect.gen(function* () {
				const play = yield* HtmlPlay.make(App, appProps);
				const next = HtmlLocator.role("link", { name: "Next" });
				const dancer = HtmlLocator.role("button", { name: "Agustina Piaggio" });
				const reset = HtmlLocator.role("button", { name: "Reset filters" });
				expect(play.root.all(next)).toHaveLength(2);
				yield* play.click(dancer);
				yield* play.expect(next).toBeAbsent();
				yield* play.expect(dancer).toBeAbsent();
				yield* play.expect(reset).toExist();
				yield* Deferred.succeed(pending, undefined);
				yield* play.expect(Locator.text("Showing 1 performance")).toExist();
				yield* play.expect(dancer).toExist();
				yield* play.expect(next).toBeAbsent();
				yield* play.click(reset);
				expect(play.root.all(next)).toHaveLength(2);
			}).pipe(Effect.scoped, Effect.provide(layers)),
		);
	});

	it("prefetches pagination routes on link intent and serves page 2 from cache", async () => {
		const fetchResults = vi.fn(({ page }: { readonly page: number }) =>
			Effect.succeed(makePageResults(page)),
		);
		const fetchFacets = vi.fn(() => Effect.succeed(sampleFacets));

		const layers = Layer.mergeAll(
			TestHost.layer(),
			noopHtmlHost,
			Router.memory({ routes: AppRoute, url: "/" }),
			SearchResultsQuery.toLayer(fetchResults),
			SearchFacetsQuery.toLayer(fetchFacets),
		);

		await Effect.runPromise(
			Effect.gen(function* () {
				const play = yield* HtmlPlay.make(App, appProps);
				const router = yield* Router.Router;

				yield* play.expect(Locator.text("Page 1 of 2")).toExist();
				expect(fetchResults).toHaveBeenCalledTimes(1);

				// Hover/focus intent prefetches page 2 before navigation.
				yield* router.intent("/?page=2");
				yield* TestHost.settle;
				expect(fetchResults).toHaveBeenCalledTimes(2);

				// Navigating to page 2 reuses the prefetched entry without a third fetch.
				yield* router.navigate("/?page=2");
				yield* play.expect(Locator.text("Page Two Dancer")).toExist();
				expect(fetchResults).toHaveBeenCalledTimes(2);
				expect(fetchFacets).toHaveBeenCalledTimes(1);
			}).pipe(Effect.scoped, Effect.provide(layers)),
		);
	});

	it("updates undeclared query parameters in pagination links after client navigation", async () => {
		const layers = Layer.mergeAll(
			TestHost.layer(),
			noopHtmlHost,
			Router.memory({ routes: AppRoute, url: "/missing" }),
			SearchResultsQuery.toLayer(({ page }) => Effect.succeed(makePageResults(page))),
			SearchFacetsQuery.toLayer(() => Effect.succeed(sampleFacets)),
		);

		await Effect.runPromise(
			Effect.gen(function* () {
				const play = yield* HtmlPlay.make(App, appProps);
				const router = yield* Router.Router;

				yield* play.expect(Locator.text("Not found")).toExist();

				yield* router.navigate("/?utm_source=newsletter");
				yield* play.expect(Locator.text("Page 1 of 2")).toExist();

				const nextLinks = play.root.all(HtmlLocator.role("link", { name: "Next" }));
				expect(nextLinks.length).toBeGreaterThan(0);
				for (const link of nextLinks) {
					expect(link.attrs?.href).toBe("/?page=2&utm_source=newsletter");
				}
			}).pipe(Effect.scoped, Effect.provide(layers)),
		);
	});

	it("prioritizes above-the-fold thumbnails and lazy-loads offscreen cards", async () => {
		const videos = Array.from({ length: 4 }, (_, index) => ({
			...makePageResults(1).initialVideos[0],
			id: `video-${index + 1}`,
		}));
		const layers = Layer.mergeAll(
			TestHost.layer(),
			noopHtmlHost,
			Router.memory({ routes: AppRoute, url: "/" }),
			SearchResultsQuery.toLayer(() =>
				Effect.succeed({ initialVideos: videos, page: 1, totalPages: 1, totalVideos: 4 }),
			),
			SearchFacetsQuery.toLayer(() => Effect.succeed(sampleFacets)),
		);

		await Effect.runPromise(
			Effect.gen(function* () {
				const play = yield* HtmlPlay.make(App, appProps);
				const images = play.root.all(Locator.tag("img"));
				expect(images).toHaveLength(4);

				for (const image of images.slice(0, 3)) {
					expect(image.attrs).toMatchObject({
						fetchpriority: "high",
						height: "360",
						width: "480",
					});
					expect(image.attrs?.loading).toBeUndefined();
				}
				expect(images[3].attrs).toMatchObject({
					decoding: "async",
					height: "360",
					loading: "lazy",
					width: "480",
				});
				expect(images[3].attrs?.fetchpriority).toBeUndefined();
			}).pipe(Effect.scoped, Effect.provide(layers)),
		);
	});

	it("renders dynamic title, description, OpenGraph, and canonical link from active filters", async () => {
		const home = await renderSearchHead("/");
		expect(home.head).toContain("<title data-eui>Tango Video Search</title>");
		const image = "https://tvs.christianrotzoll.com/preview.png";
		expect(home.head).toContain(`property="og:image" content="${image}"`);
		expect(home.head).toContain(`name="twitter:image" content="${image}"`);
		expect(home.head).toContain('name="twitter:card" content="summary_large_image"');
		const alt =
			"Tango Video Search. I want to see any dancer and any dancer dance to any orchestra. Close-up of two tango dancers’ feet.";
		expect(home.head).toContain(`property="og:image:alt" content="${alt}"`);
		expect(home.head).toContain(`name="twitter:image:alt" content="${alt}"`);
		expect(home.head).not.toContain("social.jpg");
		expect(home.head).not.toContain("i.ytimg.com");
		expect(home.head).toContain('rel="canonical" href="https://tvs.christianrotzoll.com/"');

		const campaign = await renderSearchHead("/?utm_source=x");
		expect(campaign.head).toContain(`property="og:image" content="${image}"`);
		const dancer = await renderSearchHead("/?dancer1=Agustina+Piaggio");
		expect(dancer.head).toContain(
			"https://tvs.christianrotzoll.com/preview.png?dancer1=Agustina+Piaggio",
		);
		expect(dancer.head).toContain("Agustina Piaggio and any dancer dance to any orchestra.");
		expect(dancer.head).not.toContain("i.ytimg.com");
		expect(dancer.head).not.toContain(`content="${image}"`);

		const filtered = await renderSearchHead(
			"/?dancer1=Agustina+Piaggio&orchestra=Juan+D%27Arienzo&channel=ch-1&page=2&utm_source=x",
		);
		expect(filtered.head).toContain(
			"<title data-eui>Agustina Piaggio · Juan D'Arienzo · Tango Channel (Page 2) — Tango Video Search</title>",
		);
		expect(filtered.head).toContain(
			'name="description" content="Browse 20 tango performances for Agustina Piaggio · Juan D\'Arienzo · Tango Channel."',
		);
		const preview =
			"https://tvs.christianrotzoll.com/preview.png?dancer1=Agustina+Piaggio&amp;orchestra=Juan+D%27Arienzo";
		expect(filtered.head).toContain(`property="og:image" content="${preview}"`);
		expect(filtered.head).toContain(`name="twitter:image" content="${preview}"`);
		expect(filtered.head).toContain('property="og:image:width" content="1200"');
		expect(filtered.head).toContain('property="og:image:height" content="630"');
		const canonicalHref = filtered.head.match(/rel="canonical" href="(?<href>[^"]+)"/)?.groups
			?.href;
		const canonical = new URL(canonicalHref?.replaceAll("&amp;", "&") ?? "");
		expect(canonical.origin).toBe("https://tvs.christianrotzoll.com");
		expect(canonical.pathname).toBe("/");
		expect(Object.fromEntries(canonical.searchParams)).toEqual({
			dancer1: "Agustina Piaggio",
			orchestra: "Juan D'Arienzo",
			channel: "ch-1",
			page: "2",
		});
		expect(filtered.head).not.toContain("utm_source");
	});

	it("keeps dancer billing order and music in both preview descriptions", async () => {
		const { head } = await renderSearchHead(
			"/?dancer2=Agustina+Piaggio&dancer1=Carlitos+Espinoza&orchestra=An%C3%ADbal+Troilo",
		);
		const alt =
			"Tango Video Search. I want to see Carlitos Espinoza and Agustina Piaggio dance to Aníbal Troilo.";
		expect(head).toContain(`property="og:image:alt" content="${alt}"`);
		expect(head).toContain(`name="twitter:image:alt" content="${alt}"`);
		expect(head).toContain(
			"preview.png?dancer1=Carlitos+Espinoza&amp;dancer2=Agustina+Piaggio&amp;orchestra=An%C3%ADbal+Troilo",
		);
	});

	it("uses the actual last page for the title, OpenGraph and canonical link", async () => {
		const { head } = await renderSearchHead("/?page=999");
		expect(head).toContain("<title data-eui>Page 2 — Tango Video Search</title>");
		expect(head).toContain('property="og:title" content="Page 2 — Tango Video Search"');
		expect(head).toContain(
			'property="og:image" content="https://tvs.christianrotzoll.com/preview.png"',
		);
		expect(head).not.toContain("i.ytimg.com");
		expect(head).toContain('rel="canonical" href="https://tvs.christianrotzoll.com/?page=2"');

		const single = await renderSearchHead("/?year=2024&page=999", 1);
		expect(single.head).toContain("<title data-eui>2024 — Tango Video Search</title>");
		expect(single.head).toContain(
			'name="twitter:image" content="https://tvs.christianrotzoll.com/preview.png"',
		);
		expect(single.head).toContain(
			'rel="canonical" href="https://tvs.christianrotzoll.com/?year=2024"',
		);
	});

	it("recovers from failed results and facets queries via retry buttons", async () => {
		let resultsAttempts = 0;
		let facetsAttempts = 0;
		const fetchResults = vi.fn(({ page }: { readonly page: number }) => {
			resultsAttempts += 1;
			return resultsAttempts === 1
				? Effect.fail(new SearchQueryError({ reason: "unavailable" }))
				: Effect.succeed(makePageResults(page));
		});
		const fetchFacets = vi.fn(() => {
			facetsAttempts += 1;
			return facetsAttempts === 1
				? Effect.fail(new SearchQueryError({ reason: "unavailable" }))
				: Effect.succeed(sampleFacets);
		});

		const layers = Layer.mergeAll(
			TestHost.layer(),
			noopHtmlHost,
			Router.memory({ routes: AppRoute, url: "/" }),
			SearchResultsQuery.toLayer(fetchResults),
			SearchFacetsQuery.toLayer(fetchFacets),
		);

		await Effect.runPromise(
			Effect.gen(function* () {
				const play = yield* HtmlPlay.make(App, appProps);

				yield* play.expect(Locator.text("The search failed.")).toExist();
				yield* play.expect(Locator.text("Filter options could not be loaded.")).toExist();

				yield* play.click(HtmlLocator.role("button", { name: "Retry search" }));
				yield* play.expect(Locator.text("Agustina Piaggio")).toExist();
				expect(fetchResults).toHaveBeenCalledTimes(2);

				yield* play.click(HtmlLocator.role("button", { name: "Retry loading filter options" }));
				yield* play.expect(Locator.text("Filter options could not be loaded.")).toBeAbsent();
				yield* play.expect(Locator.text("Data refreshed: November 27, 2026")).toExist();
				expect(fetchFacets).toHaveBeenCalledTimes(2);
			}).pipe(Effect.scoped, Effect.provide(layers)),
		);
	});

	it.each([
		"/",
		"/?dancer1=Agustina+Piaggio&orchestra=Juan+D%27Arienzo&channel=ch-1&page=2&utm_source=x",
	])("maintains SSR state serialization and head parity for %s", async (url) => {
		const queryLayers = Layer.mergeAll(
			SearchResultsQuery.toLayer(({ page }) => Effect.succeed(makePageResults(page))),
			SearchFacetsQuery.toLayer(() => Effect.succeed(sampleFacets)),
		);

		const rendered = await Effect.runPromise(
			HtmlServer.renderToHtml(App, appPropsFor(url)).pipe(
				Effect.provide(Layer.merge(Router.static({ routes: AppRoute, url }), queryLayers)),
			),
		);

		const serialized = HtmlServer.serializeState(rendered.state);
		const parsedState = JSON.parse(serialized) as Record<string, unknown>;
		expect(parsedState["~deferred"]).toEqual([]);
		const shippedQueries = parsedState["~query"] as Record<string, unknown> | undefined;
		expect(shippedQueries).toBeDefined();
		expect(Object.keys(shippedQueries ?? {})).toEqual(
			expect.arrayContaining(["SearchResults", "SearchFacets"]),
		);
		expect(rendered.htmlAttributes).toContain('lang="en"');

		const client = await Effect.runPromise(
			Effect.gen(function* () {
				const play = yield* HtmlPlay.make(App, appProps);
				return {
					head: play.root.head<HtmlHead.HtmlHead>(),
					model: play.root.model(),
				};
			}).pipe(
				Effect.scoped,
				Effect.provide(
					Layer.mergeAll(
						TestHost.layer(),
						noopHtmlHost,
						Router.memory({ routes: AppRoute, url }),
						queryLayers,
					),
				),
			),
		);

		expect(client.model).toEqual(rendered.model);
		expect(client.head.html.lang).toBe("en");
		expect(client.head.title).toBeDefined();
		expect(rendered.head).toContain(`<title data-eui>${client.head.title}</title>`);
		for (const meta of client.head.meta) {
			const keyAttr = meta.name ? `name="${meta.name}"` : `property="${meta.property}"`;
			expect(rendered.head).toContain(
				`${keyAttr} content="${meta.content.replaceAll("&", "&amp;")}"`,
			);
		}
		const canonical = client.head.links.find((link) => link.attributes.rel === "canonical");
		expect(canonical).toBeDefined();
		expect(rendered.head).toContain(
			`rel="canonical" href="${canonical?.attributes.href.replaceAll("&", "&amp;")}"`,
		);
	});
});

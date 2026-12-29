import { Buffer } from "node:buffer";

import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { portraitFor, portraits } from "../workers/preview/portraits";
import { createDatabase, loadSearchFacets, loadSearchResults } from "./db.server";

const database = (env as unknown as { DB: D1Database }).DB;
const worker = (exports as { default: Fetcher }).default;
const emptyFilters = {
	channel: null,
	dancer1: null,
	dancer2: null,
	event: null,
	orchestra: null,
	singer: null,
	song: null,
	year: null,
};

async function loadSearchPage(
	db: Parameters<typeof loadSearchResults>[0],
	input: Parameters<typeof loadSearchResults>[1],
) {
	const [results, facets] = await Promise.all([
		loadSearchResults(db, input),
		loadSearchFacets(db, input.filters),
	]);
	return { ...results, ...facets };
}

async function executeStatements(sql: string) {
	const statements = sql
		.split(";")
		.map((statement) => statement.trim())
		.filter(Boolean)
		.map((statement) => database.prepare(statement));
	await database.batch(statements);
}

beforeEach(async () => {
	await executeStatements(`
		DROP TABLE IF EXISTS singers_to_curations;
		DROP TABLE IF EXISTS dancers_to_curations;
		DROP TABLE IF EXISTS curations;
		DROP TABLE IF EXISTS singers;
		DROP TABLE IF EXISTS dancers;
		DROP TABLE IF EXISTS songs;
		DROP TABLE IF EXISTS orchestras;
		DROP TABLE IF EXISTS performances;
		DROP TABLE IF EXISTS videos;
		DROP TABLE IF EXISTS app_metadata;

		CREATE TABLE app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
		CREATE TABLE videos (
			id TEXT PRIMARY KEY,
			channel_id TEXT NOT NULL,
			channel_title TEXT NOT NULL,
			title TEXT NOT NULL,
			published_at TEXT NOT NULL
		);
		CREATE TABLE performances (
			id TEXT PRIMARY KEY,
			video_id TEXT NOT NULL,
			dancers TEXT,
			event TEXT,
			orchestra TEXT,
			performance_year INTEGER,
			singers TEXT,
			song_title TEXT
		);
		CREATE TABLE orchestras (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			normalized TEXT NOT NULL UNIQUE
		);
		CREATE TABLE songs (
			id INTEGER PRIMARY KEY,
			title TEXT NOT NULL,
			normalized TEXT NOT NULL UNIQUE
		);
		CREATE TABLE dancers (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			normalized TEXT NOT NULL UNIQUE
		);
		CREATE TABLE singers (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			normalized TEXT NOT NULL UNIQUE
		);
		CREATE TABLE curations (
			id INTEGER PRIMARY KEY,
			performance_id TEXT NOT NULL,
			orchestra_id INTEGER NOT NULL,
			song_id INTEGER NOT NULL,
			status TEXT NOT NULL DEFAULT 'auto_processed'
		);
		CREATE TABLE dancers_to_curations (curation_id INTEGER, dancer_id INTEGER);
		CREATE TABLE singers_to_curations (curation_id INTEGER, singer_id INTEGER);

		INSERT INTO app_metadata VALUES ('database_updated_at', '2026-07-11T00:00:00.000Z');
		INSERT INTO orchestras VALUES (1, 'Orchestra One', 'orchestra one'), (2, 'Orchestra Two', 'orchestra two');
		INSERT INTO songs VALUES (1, 'Song One', 'song one'), (2, 'Song Two', 'song two');
		INSERT INTO dancers VALUES (1, 'Alice', 'alice'), (2, 'Bob', 'bob'), (3, 'Carol', 'carol');
		INSERT INTO singers VALUES (1, 'Singer One', 'singer one'), (2, 'Singer Two', 'singer two');
		INSERT INTO videos VALUES
			('video-1', 'channel-1', 'Channel One', 'Video One', '2024-01-01'),
			('video-2', 'channel-1', 'Channel One Renamed', 'Video Two', '2023-01-01'),
			('video-3', 'channel-2', 'Channel Two', 'Video Three', '2022-01-01');
		INSERT INTO performances VALUES
			('performance-1', 'video-1', 'Alice, Bob', 'Event One', 'Orchestra One', 2024, 'Singer One', 'Song One'),
			('performance-2', 'video-2', 'Alice, Carol', 'Event Two', 'Orchestra One', 2023, '', 'Song Two'),
			('performance-3', 'video-3', 'Bob, Carol', NULL, 'Orchestra Two', 2022, 'Singer Two', 'Song One');
		INSERT INTO curations (id, performance_id, orchestra_id, song_id) VALUES
			(1, 'performance-1', 1, 1),
			(2, 'performance-2', 1, 2),
			(3, 'performance-3', 2, 1);
		INSERT INTO dancers_to_curations VALUES (1, 1), (1, 2), (2, 1), (2, 3), (3, 2), (3, 3);
		INSERT INTO singers_to_curations VALUES (1, 1), (3, 2);
	`);
});

describe("search previews", () => {
	it.each(["GET", "HEAD"])(
		"redirects the old homepage artwork to the default card on %s",
		async (method) => {
			const response = await worker.fetch("https://example.com/social.jpg?v=1", {
				method,
				redirect: "manual",
			});
			expect(response.status).toBe(301);
			expect(response.headers.get("Location")).toBe("https://example.com/preview.png");
		},
	);

	it("serves the credited homepage preview without a catalog lookup", async () => {
		const page = await worker.fetch("https://example.com/");
		const html = await page.text();
		expect(html).toContain(
			'property="og:image" content="https://tvs.christianrotzoll.com/preview.png"',
		);
		await executeStatements("DROP TABLE dancers; DROP TABLE orchestras;");
		const image = await worker.fetch("https://example.com/preview.png");
		expect(image.status).toBe(200);
		expect(image.headers.get("Link")).toContain('watch?v=L2hi6Odx_DI>; rel="via"');
		expect(image.headers.get("Link")).toContain(
			'creativecommons.org/licenses/by/4.0/>; rel="license"',
		);
		await image.body?.cancel();
	});

	it("links the search page and its preview to the same image credits", async () => {
		const credits = "https://github.com/rtzll/tango-video-search#image-credits";
		const page = await worker.fetch("https://example.com/?dancer1=Alice");
		const html = await page.text();
		expect(html).toContain(`href="${credits}"`);
		expect(html).toContain("Image credits");
		const card = await worker.fetch("https://example.com/preview.png?dancer1=Alice", {
			method: "HEAD",
		});
		expect(card.headers.get("Link")).toContain(`<${credits}>; rel="describedby"`);
	});

	it("keeps every portrait with its couple in either order, regardless of orchestra", () => {
		expect(portraits.length).toBeGreaterThan(0);
		expect(new Set(portraits.map((portrait) => portrait.image)).size).toBe(portraits.length);
		for (const portrait of portraits) {
			const [dancer1, dancer2] = portrait.dancers;
			expect(portraitFor({ dancer1, dancer2, orchestra: null })).toBe(portrait);
			expect(portraitFor({ dancer1: dancer2, dancer2: dancer1, orchestra: "Aníbal Troilo" })).toBe(
				portrait,
			);
			expect(portraitFor({ dancer1, dancer2: null, orchestra: null })).toBeUndefined();
			expect(portraitFor({ dancer1, dancer2: dancer1, orchestra: null })).toBeUndefined();
		}
	});

	it("renders a catalog-backed PNG for a zero-result search and preserves the text order", async () => {
		await executeStatements(`
			INSERT INTO dancers VALUES (4, 'Juana Sepulveda', 'juana sepulveda'), (5, 'Chicho Frumboli', 'chicho frumboli');
		`);
		const query = "dancer1=Juana+Sepulveda&dancer2=Chicho+Frumboli";
		const url = "https://example.com/preview.png?";
		const page = await worker.fetch(`https://example.com/?${query}`);
		const html = await page.text();
		expect(html).toContain("No performances match these filters.");
		expect(html).toContain(
			'property="og:image" content="https://tvs.christianrotzoll.com/preview.png?dancer1=Juana+Sepulveda&amp;dancer2=Chicho+Frumboli"',
		);
		const card = await worker.fetch(url + query);
		expect(card.status).toBe(200);
		expect(card.headers.get("Content-Type")).toBe("image/png");
		expect(card.headers.get("Cache-Control")).toContain("max-age=86400");
		expect(card.headers.get("Link")).toContain("xcKGgM_eeOQ");
		const bytes = await card.arrayBuffer();
		const png = new DataView(bytes);
		expect(new Uint8Array(bytes, 0, 8)).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
		expect([png.getUint32(16), png.getUint32(20)]).toEqual([1200, 630]);
		const alternate = await worker.fetch(
			`${url}dancer2=chicho+frumboli&dancer1=Juana+Sep%C3%BAlveda`,
		);
		const original = Buffer.from(bytes);
		expect(original.equals(new Uint8Array(await alternate.arrayBuffer()))).toBe(true);
		const reversed = await worker.fetch(`${url}dancer2=Juana+Sepulveda&dancer1=Chicho+Frumboli`);
		expect(reversed.headers.get("Link")).toBe(card.headers.get("Link"));
		expect(original.equals(new Uint8Array(await reversed.arrayBuffer()))).toBe(false);
		const music = await worker.fetch(`${url}${query}&orchestra=Orchestra+One`);
		expect(music.headers.get("Link")).toBe(card.headers.get("Link"));
		expect(original.equals(new Uint8Array(await music.arrayBuffer()))).toBe(false);
		// Once cached, even a normalized HEAD request can be served without D1.
		await executeStatements("DROP TABLE dancers;");
		const head = await worker.fetch(`${url}dancer2=Chicho+Frumboli&dancer1=juana+sepulveda`, {
			method: "HEAD",
		});
		expect(head.status).toBe(200);
		expect(head.body).toBeNull();
	});

	it.each([
		"dancer1=Alice",
		"dancer2=Bob",
		"dancer1=Carol&dancer2=Alice",
		"orchestra=Orchestra+Two",
	])("credits the footwork still for %s", async (params) => {
		const response = await worker.fetch(`https://example.com/preview.png?${params}`);
		expect(response.status).toBe(200);
		expect(response.headers.get("Content-Type")).toBe("image/png");
		expect(response.headers.get("Link")).toContain('watch?v=L2hi6Odx_DI>; rel="via"');
		expect(response.headers.get("Link")).toContain(
			'creativecommons.org/licenses/by/4.0/>; rel="license"',
		);
		await response.body?.cancel();
	});

	it("shows the shared card when secondary filters have no results", async () => {
		const page = await worker.fetch("https://example.com/?song=Song+Two&year=2024");
		const html = await page.text();
		expect(html).toContain("No performances match these filters.");
		const image = "https://tvs.christianrotzoll.com/preview.png";
		expect(html).toContain(`property="og:image" content="${image}"`);
		expect(html).toContain(`name="twitter:image" content="${image}"`);
		expect(html).toContain("I want to see any dancer and any dancer dance to any orchestra.");
	});

	it.each([
		["dancer1=", 400],
		["dancer1=Alice&dancer1=Bob", 400],
		["dancer1=Alice&other=Bob", 400],
		[`orchestra=${"a".repeat(101)}`, 400],
		["dancer1=unknown", 404],
		["orchestra=Alice", 404],
	] as const)("rejects an invalid image request: %s", async (params, status) => {
		const response = await worker.fetch(`https://example.com/preview.png?${params}`);
		expect(response.status).toBe(status);
	});

	it("allows only GET and HEAD for previews", async () => {
		const response = await worker.fetch("https://example.com/preview.png?dancer1=Bob", {
			method: "POST",
		});
		expect(response.status).toBe(405);
		expect(response.headers.get("Allow")).toBe("GET, HEAD");
	});
});

it("renders search results and hydrates a filter-options failure", async () => {
	await executeStatements(
		"UPDATE app_metadata SET value = 'invalid-date' WHERE key = 'database_updated_at';",
	);
	const response = await worker.fetch("https://example.com/");
	const html = await response.text();

	expect(response.status).toBe(200);
	expect(html).toContain("Video One");
	expect(html).toContain("Filter options could not be loaded.");
	expect(html).toContain('"_tag":"SearchQueryError","reason":"unavailable"');
});

it.each([19, 310])(
	"clamps a %i-digit page in a bookmarked search without failing the database query",
	async (digits) => {
		const response = await worker.fetch(
			`https://example.com/api/search?page=${"9".repeat(digits)}`,
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ page: 1, totalPages: 1, totalVideos: 3 });
	},
);

describe("loadSearchPage", () => {
	it("returns the first page and every available filter option", async () => {
		const result = await loadSearchPage(createDatabase(database), {
			filters: emptyFilters,
			page: 1,
			pageSize: 2,
		});

		expect(result.totalVideos).toBe(3);
		expect(result.totalPages).toBe(2);
		expect(result.page).toBe(1);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-1", "video-2"]);
		expect(result.options.channel).toEqual([
			{ count: 2, label: "Channel One Renamed", value: "channel-1" },
			{ count: 1, label: "Channel Two", value: "channel-2" },
		]);
		expect(result.options.dancer2).toBe(result.options.dancer1);
		expect(result.options.dancer1).toEqual([
			{ count: 2, label: "Alice", value: "Alice" },
			{ count: 2, label: "Bob", value: "Bob" },
			{ count: 2, label: "Carol", value: "Carol" },
		]);
		expect(result.options.orchestra).toEqual([
			{ count: 2, label: "Orchestra One", value: "Orchestra One" },
			{ count: 1, label: "Orchestra Two", value: "Orchestra Two" },
		]);
		expect(
			result.options.event.toSorted((left, right) => left.label.localeCompare(right.label)),
		).toEqual([
			{ count: 1, label: "Event One", value: "Event One" },
			{ count: 1, label: "Event Two", value: "Event Two" },
		]);
		expect(result.options.singer).toEqual([
			{ count: 1, label: "Singer One", value: "Singer One" },
			{ count: 1, label: "Singer Two", value: "Singer Two" },
		]);
		expect(result.options.song).toEqual([
			{ count: 2, label: "Song One", value: "Song One" },
			{ count: 1, label: "Song Two", value: "Song Two" },
		]);
		expect(result.options.year).toEqual([
			{ count: 1, label: "2024", value: "2024" },
			{ count: 1, label: "2023", value: "2023" },
			{ count: 1, label: "2022", value: "2022" },
		]);
		expect(result.lastUpdateTime).toEqual(new Date("2026-07-11T00:00:00.000Z"));
	});

	it("uses canonical curated song and orchestra values for result cards", async () => {
		await executeStatements(`
			UPDATE performances
			SET orchestra = NULL, song_title = 'Uncurated song title'
			WHERE id = 'performance-1';
		`);

		const result = await loadSearchPage(createDatabase(database), {
			filters: emptyFilters,
			page: 1,
			pageSize: 18,
		});

		expect(result.initialVideos.find((video) => video.id === "video-1")).toMatchObject({
			orchestra: "Orchestra One",
			songTitle: "Song One",
		});
	});

	it("trims comma-separated dancer and singer names on result cards", async () => {
		await executeStatements(`
			UPDATE performances
			SET dancers = ' Alice ,  Bob , ', singers = 'Singer One, Singer Two '
			WHERE id = 'performance-1';
		`);

		const result = await loadSearchResults(createDatabase(database), {
			filters: emptyFilters,
			page: 1,
			pageSize: 18,
		});

		expect(result.initialVideos.find((video) => video.id === "video-1")).toMatchObject({
			dancers: ["Alice", "Bob"],
			singers: ["Singer One", "Singer Two"],
		});
	});

	it("scopes every option list to the other active filters", async () => {
		const result = await loadSearchPage(createDatabase(database), {
			filters: { ...emptyFilters, dancer1: "Alice" },
			page: 1,
			pageSize: 18,
		});

		expect(result.totalVideos).toBe(2);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-1", "video-2"]);
		expect(result.options.dancer2).not.toBe(result.options.dancer1);
		expect(result.options.dancer2).toEqual([
			{ count: 1, label: "Bob", value: "Bob" },
			{ count: 1, label: "Carol", value: "Carol" },
		]);
		expect(result.options.orchestra).toEqual([
			{ count: 2, label: "Orchestra One", value: "Orchestra One" },
		]);
		expect(result.options.event).toEqual(
			expect.arrayContaining([
				{ count: 1, label: "Event One", value: "Event One" },
				{ count: 1, label: "Event Two", value: "Event Two" },
			]),
		);
		expect(result.options.singer).toEqual([{ count: 1, label: "Singer One", value: "Singer One" }]);
		expect(result.options.song).toEqual([
			{ count: 1, label: "Song One", value: "Song One" },
			{ count: 1, label: "Song Two", value: "Song Two" },
		]);
		expect(result.options.year).toEqual([
			{ count: 1, label: "2024", value: "2024" },
			{ count: 1, label: "2023", value: "2023" },
		]);
	});

	it("filters performances by year and scopes the other option lists", async () => {
		const result = await loadSearchPage(createDatabase(database), {
			filters: { ...emptyFilters, year: "2024" },
			page: 1,
			pageSize: 18,
		});

		expect(result.totalVideos).toBe(1);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-1"]);
		expect(result.options.event).toEqual([{ count: 1, label: "Event One", value: "Event One" }]);
		expect(result.options.year).toEqual([
			{ count: 1, label: "2024", value: "2024" },
			{ count: 1, label: "2023", value: "2023" },
			{ count: 1, label: "2022", value: "2022" },
		]);
	});

	it("filters performances by channel ID and keeps channel options available", async () => {
		const result = await loadSearchPage(createDatabase(database), {
			filters: { ...emptyFilters, channel: "channel-1" },
			page: 1,
			pageSize: 18,
		});

		expect(result.totalVideos).toBe(2);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-1", "video-2"]);
		expect(result.options.channel).toEqual([
			{ count: 2, label: "Channel One Renamed", value: "channel-1" },
			{ count: 1, label: "Channel Two", value: "channel-2" },
		]);
		expect(result.options.orchestra).toEqual([
			{ count: 2, label: "Orchestra One", value: "Orchestra One" },
		]);
	});

	it("matches event filters case- and accent-insensitively and scopes other facets", async () => {
		await executeStatements(`
			UPDATE performances SET event = 'Tango Genève' WHERE id = 'performance-1';
			UPDATE performances SET event = 'C''è posto per te' WHERE id = 'performance-2';
		`);

		const accented = await loadSearchPage(createDatabase(database), {
			filters: { ...emptyFilters, event: "tango geneve" },
			page: 1,
			pageSize: 18,
		});

		expect(accented.totalVideos).toBe(1);
		expect(accented.initialVideos.map((video) => video.id)).toEqual(["video-1"]);
		expect(accented.options.year).toEqual([{ count: 1, label: "2024", value: "2024" }]);
		expect(
			accented.options.event.toSorted((left, right) => left.label.localeCompare(right.label)),
		).toEqual([
			{ count: 1, label: "C'è posto per te", value: "C'è posto per te" },
			{ count: 1, label: "Tango Genève", value: "Tango Genève" },
		]);

		const punctuated = await loadSearchResults(createDatabase(database), {
			filters: { ...emptyFilters, event: "C’e  Posto Per Te" },
			page: 1,
			pageSize: 18,
		});
		expect(punctuated.initialVideos.map((video) => video.id)).toEqual(["video-2"]);

		const unknown = await loadSearchResults(createDatabase(database), {
			filters: { ...emptyFilters, event: "Unknown Festival" },
			page: 1,
			pageSize: 18,
		});
		expect(unknown.totalVideos).toBe(0);
		expect(unknown.initialVideos).toEqual([]);
	});

	it("excludes rejected curations from results, counts, and filter options", async () => {
		await executeStatements(`
			UPDATE curations SET status = 'verified' WHERE id = 1;
			UPDATE curations SET status = 'rejected' WHERE id = 3;
		`);

		const result = await loadSearchPage(createDatabase(database), {
			filters: emptyFilters,
			page: 1,
			pageSize: 18,
		});

		expect(result.totalVideos).toBe(2);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-1", "video-2"]);
		expect(result.options.channel).toEqual([
			{ count: 2, label: "Channel One Renamed", value: "channel-1" },
		]);
		expect(result.options.orchestra).toEqual([
			{ count: 2, label: "Orchestra One", value: "Orchestra One" },
		]);
		expect(result.options.singer).toEqual([{ count: 1, label: "Singer One", value: "Singer One" }]);
		expect(result.options.year).toEqual([
			{ count: 1, label: "2024", value: "2024" },
			{ count: 1, label: "2023", value: "2023" },
		]);
	});

	it("uses precomputed default_facets for unfiltered requests without running facet batch queries", async () => {
		const precomputed = JSON.stringify({
			channel: [["Precomputed Channel", 9, "ch-pre"]],
			dancer1: [["Precomputed Dancer", 4]],
			event: [],
			orchestra: [["Precomputed Orchestra", 5]],
			singer: [],
			song: [],
			year: [["2024", 9]],
		});
		await executeStatements(
			`INSERT INTO app_metadata VALUES ('default_facets', '${precomputed}');`,
		);

		const db = createDatabase(database);
		let batches = 0;
		const originalBatch = db.batch.bind(db);
		db.batch = ((queries) => {
			batches += 1;
			return originalBatch(queries);
		}) as typeof db.batch;

		const result = await loadSearchFacets(db, emptyFilters);
		expect(batches).toBe(0);
		expect(result.options.channel).toEqual([
			{ count: 9, label: "Precomputed Channel", value: "ch-pre" },
		]);
		expect(result.options.dancer1).toEqual([
			{ count: 4, label: "Precomputed Dancer", value: "Precomputed Dancer" },
		]);
		expect(result.options.dancer2).toBe(result.options.dancer1);
		expect(result.lastUpdateTime).toEqual(new Date("2026-07-11T00:00:00.000Z"));
	});

	it("uses precomputed default_results for unfiltered first-page requests and falls back otherwise", async () => {
		const precomputed = JSON.stringify({
			initialVideos: [
				{
					channelId: "ch-pre",
					channelTitle: "Precomputed Channel",
					dancers: ["Precomputed Dancer"],
					event: "Precomputed Event",
					id: "precomputed-1",
					orchestra: "Precomputed Orchestra",
					singers: ["Precomputed Singer"],
					songTitle: "Precomputed Song",
					title: "Precomputed Video",
					year: 2025,
				},
			],
			pageSize: 18,
			totalVideos: 37,
		});
		await executeStatements(
			`INSERT INTO app_metadata VALUES ('default_results', '${precomputed}');`,
		);

		const db = createDatabase(database);
		let batches = 0;
		const originalBatch = db.batch.bind(db);
		db.batch = ((queries) => {
			batches += 1;
			return originalBatch(queries);
		}) as typeof db.batch;

		const hit = await loadSearchResults(db, {
			filters: emptyFilters,
			page: 1,
			pageSize: 18,
		});
		expect(batches).toBe(0);
		expect(hit.page).toBe(1);
		expect(hit.totalPages).toBe(3);
		expect(hit.totalVideos).toBe(37);
		expect(hit.initialVideos.map((video) => video.id)).toEqual(["precomputed-1"]);

		const differentPageSize = await loadSearchResults(db, {
			filters: emptyFilters,
			page: 1,
			pageSize: 2,
		});
		expect(batches).toBe(1);
		expect(differentPageSize.totalVideos).toBe(3);
		expect(differentPageSize.initialVideos.map((video) => video.id)).toEqual([
			"video-1",
			"video-2",
		]);

		await executeStatements(
			"UPDATE app_metadata SET value = '{invalid json' WHERE key = 'default_results';",
		);
		const malformedFallback = await loadSearchResults(db, {
			filters: emptyFilters,
			page: 1,
			pageSize: 18,
		});
		expect(batches).toBe(2);
		expect(malformedFallback.totalVideos).toBe(3);
		expect(malformedFallback.initialVideos.map((video) => video.id)).toEqual([
			"video-1",
			"video-2",
			"video-3",
		]);
	});

	it("loads subsequent pages in a single D1 batch when the page is in range", async () => {
		const db = createDatabase(database);
		let batches = 0;
		const originalBatch = db.batch.bind(db);
		db.batch = ((queries) => {
			batches += 1;
			return originalBatch(queries);
		}) as typeof db.batch;

		const result = await loadSearchResults(db, {
			filters: emptyFilters,
			page: 2,
			pageSize: 2,
		});

		expect(batches).toBe(1);
		expect(result.page).toBe(2);
		expect(result.totalPages).toBe(2);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-3"]);
	});

	it("clamps a page past the end to the final page", async () => {
		const result = await loadSearchPage(createDatabase(database), {
			filters: emptyFilters,
			page: 99,
			pageSize: 2,
		});

		expect(result.page).toBe(2);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-3"]);
	});

	it("clamps a page below the beginning to the first page", async () => {
		const result = await loadSearchPage(createDatabase(database), {
			filters: emptyFilters,
			page: 0,
			pageSize: 2,
		});

		expect(result.page).toBe(1);
		expect(result.initialVideos.map((video) => video.id)).toEqual(["video-1", "video-2"]);
	});
});

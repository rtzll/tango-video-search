import { imageCreditsUrl, previewFields } from "../../app/preview";
import { normalizeName } from "../../app/utils/normalize";
import { renderPreview } from "./render";

function normalizedParams(input: URLSearchParams) {
	const params = new URLSearchParams();
	for (const key of previewFields) {
		const raw = input.get(key);
		if (raw) {
			const name = raw.length <= 100 && normalizeName(raw);
			if (!name) {
				return undefined;
			}
			params.set(key, name);
		}
	}
	// Reject duplicate and unsupported fields before touching D1 or the cache.
	return params.size === input.size ? params : undefined;
}

async function catalogFilters(db: D1Database, params: URLSearchParams) {
	const filters: Record<(typeof previewFields)[number], string | null> = {
		dancer1: null,
		dancer2: null,
		orchestra: null,
	};
	// The shared footwork card has no names to look up.
	if (!params.size) {
		return filters;
	}
	// Even a zero-result combination can be shared. Validate each name independently.
	const keys = previewFields.filter((key) => params.has(key));
	const matches = await db.batch<{ name: string }>(
		keys.map((key) =>
			db
				.prepare(
					key === "orchestra"
						? "SELECT name FROM orchestras WHERE normalized = ? LIMIT 1"
						: "SELECT name FROM dancers WHERE normalized = ? LIMIT 1",
				)
				.bind(params.get(key)),
		),
	);
	for (const [i, key] of keys.entries()) {
		const name = matches[i]?.results[0]?.name;
		if (!name) {
			return undefined;
		}
		filters[key] = name;
	}
	return filters;
}

export async function servePreview(request: Request, db: D1Database, ctx: ExecutionContext) {
	if (request.method !== "GET" && request.method !== "HEAD") {
		return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
	}
	const url = new URL(request.url);
	const params = normalizedParams(url.searchParams);
	if (!params) {
		return new Response(null, { status: 400 });
	}
	// The portrait is shared, but order and music change the lettering on the PNG.
	url.search = params.toString();
	const key = new Request(url);
	// Change the namespace when replacing artwork so old crops can't survive a deploy.
	const cache = await caches.open("search-previews-2026-12-29e");
	const cached = await cache.match(key);
	if (cached) {
		return request.method === "HEAD" ? new Response(null, cached) : cached;
	}
	const filters = await catalogFilters(db, params);
	if (!filters) {
		return new Response(null, { status: 404 });
	}
	const { png, artwork } = await renderPreview(filters);
	const headers = new Headers({
		"Content-Type": "image/png",
		"Cache-Control": "public, max-age=86400",
		Link: [
			`<https://www.youtube.com/watch?v=${artwork.video}>; rel="via"`,
			'<https://creativecommons.org/licenses/by/4.0/>; rel="license"',
			`<${imageCreditsUrl}>; rel="describedby"`,
		].join(", "),
	});
	const response = new Response(new Uint8Array(png), { headers });
	ctx.waitUntil(cache.put(key, response.clone()));
	return request.method === "HEAD" ? new Response(null, response) : response;
}

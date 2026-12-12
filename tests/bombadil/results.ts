import { always, eventually, next, now } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";

import { normalizeName } from "../../app/utils/normalize.ts";

const results = extract(({ document, window, lastAction }) => {
	const params = new URLSearchParams(window.location.search);
	const page = Number(params.get("page") ?? 1);
	params.delete("page");
	params.sort();

	// Combobox announcements also use aria-live. Only read the results summary.
	const summary = document.querySelector('span[aria-live="polite"]')?.textContent ?? "";
	const ready = document.querySelector('[aria-busy="false"]') !== null && summary !== "";
	const ids: string[] = [];
	const mismatches: string[] = [];
	const filters = [...params.entries()];
	for (const card of document.querySelectorAll("article")) {
		const link = card.querySelector("a");
		const id = link ? new URL(link.href).searchParams.get("v") : null;
		ids.push(id ?? "");
		const active = [...card.querySelectorAll('button[aria-pressed="true"]')].map((button) =>
			normalizeName(button.textContent),
		);
		// Channels use opaque IDs and event labels may omit their year.
		if (
			active.length < filters.length ||
			filters.some(
				([key, value]) =>
					key !== "channel" && key !== "event" && !active.includes(normalizeName(value)),
			)
		) {
			mismatches.push(id ?? "");
		}
	}
	const nav = [...document.querySelectorAll("nav")];
	const invalidLinks = [...document.querySelectorAll<HTMLAnchorElement>("nav a")].filter((link) => {
		const target = new URL(link.href).searchParams;
		const expectedPage = link.textContent.trim() === "Next" ? page + 1 : page - 1;
		const targetPage = Number(target.get("page") ?? 1);
		target.delete("page");
		target.sort();
		return expectedPage !== targetPage || params.toString() !== target.toString();
	});
	const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
	const canonicalParams = canonical ? new URL(canonical.href).searchParams : null;
	const canonicalPage = Number(canonicalParams?.get("page") ?? 1);
	canonicalParams?.delete("page");
	canonicalParams?.sort();
	const click =
		typeof lastAction === "object" && lastAction && "Click" in lastAction
			? lastAction.Click.fingerprint
			: null;
	return {
		// During history navigation the address bar can be a frame ahead of the DOM.
		ready: ready && canonicalParams?.toString() === params.toString() && canonicalPage === page,
		summary,
		ids,
		mismatches,
		page,
		canonicalPage,
		filters: params.toString(),
		pages: nav.map((element) => element.querySelector("span")?.textContent ?? ""),
		invalidLinks: invalidLinks.map((link) => link.href),
		clicked: click?.tag ?? "",
		enter:
			typeof lastAction === "object" && lastAction && "PressKey" in lastAction
				? lastAction.PressKey.code === 13
				: false,
		// 0.8.1 serializes lastAction keys in snake case, unlike getFingerprint().
		reset:
			(click && "accessible_name" in click ? click.accessible_name : click?.accessibleName) ===
			"Reset filters",
		failure: document.querySelector('[role="alert"]')?.textContent ?? "",
	};
});

export const noSearchErrors = always(() => !results.current.failure);
export const searchFinishes = always(() =>
	eventually(() => results.current.ready).within(10, "seconds"),
);

export const uniqueVideos = always(() => {
	const { ready, ids } = results.current;
	return !ready || (!ids.includes("") && new Set(ids).size === ids.length);
});

export const cardsMatchFilters = always(() => {
	const { ready, mismatches } = results.current;
	return !ready || mismatches.length === 0;
});

export const consistentPagination = always(() => {
	const { ready, page, pages, ids, summary, invalidLinks } = results.current;
	if (!ready) {
		return true;
	}
	const pageMatches =
		pages.length === 0
			? page === 1
			: pages.length === 2 && pages.every((text) => text.startsWith(`Page ${page} of `));
	return (
		pageMatches &&
		!invalidLinks.length &&
		(ids.length ? summary.startsWith("Showing ") : summary.startsWith("No performances"))
	);
});

export const filterChangesResetPage = always(() => {
	const before = results.current.filters;
	return next(() => {
		const { clicked, enter, filters, page } = results.current;
		// Back and Forward may restore a different filter set on a later page.
		return (!clicked && !enter) || clicked === "a" || filters === before || page === 1;
	});
});

// Reset changes the URL immediately. Back can interrupt the request before it renders.
export const resetClearsFilters = always(() => {
	const { reset, filters, page } = results.current;
	return !reset || (!filters && page === 1);
});

// Check every completed return home against the initial catalog, including history navigation.
export const homeMatchesInitialResults = now(() => {
	const { summary, ids } = results.current;
	return always(() => {
		const { current } = results;
		return (
			!current.ready ||
			current.filters !== "" ||
			current.page !== 1 ||
			(current.summary === summary && current.ids.join(",") === ids.join(","))
		);
	});
});

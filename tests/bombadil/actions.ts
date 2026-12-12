import {
	actions,
	extract,
	getFingerprint,
	registerCustomAction,
	weighted,
} from "@antithesishq/bombadil/browser";
import { back, forward, reload, scroll } from "@antithesishq/bombadil/browser/defaults/actions";

// Sample controls by purpose so the many card buttons don't crowd out the pickers.
// Skip offscreen virtual rows and controls covered by a popup or view transition.
const controls = extract(({ document, window }) => {
	const targets = (selector: string) =>
		[...document.querySelectorAll(selector)].flatMap((element) => {
			const rect = element.getBoundingClientRect();
			const x = rect.left + rect.width / 2;
			const y = rect.top + rect.height / 2;
			// Chrome can hit-test a fractional negative coordinate at the edge of
			// the viewport. Bombadil rejects the entire action in that case.
			if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
				return [];
			}
			if (!element.contains(document.elementFromPoint(x, y))) {
				return [];
			}
			return [{ Click: { point: { x, y }, fingerprint: getFingerprint(element) } }];
		});
	const input = document.querySelector("input");
	return {
		pickers: targets('button[aria-label^="Select"], button[aria-haspopup="dialog"]'),
		options: targets('[role="option"]'),
		tabs: targets('[role="tab"]'),
		reset: targets('button[aria-label="Reset filters"], button[aria-label^="Remove"]'),
		pages: targets("nav a"),
		cards: targets("article button"),
		inputs: targets("input"),
		focused: input !== null && document.activeElement === input,
		typed: Boolean(input?.value),
		label: input?.getAttribute("aria-label") ?? "",
		samples: [...document.querySelectorAll('[role="option"]')]
			.map((option) => option.querySelector("span")?.textContent ?? "")
			.filter((label) => label && !label.startsWith("any "))
			.slice(0, 5),
	};
});

const keys = actions(() =>
	[40, 40, 38, 13, 13, 27, 8].map((code) => ({ PressKey: { code } })),
).when(() => controls.current.focused);

const submitQuery = actions(() => [{ PressKey: { code: 13 } }]).when(
	() => controls.current.focused && controls.current.typed,
);

const typeQuery = actions(() => {
	const { samples, label } = controls.current;
	const queries = [...samples, "a", "mar", "é", "zzzz"];
	if (label === "Search channel") {
		queries.push("김진호");
	}
	return queries.map((text) => ({ TypeText: { text: { CharSet: [{ Literal: text }] } } }));
}).when(() => controls.current.focused && !controls.current.typed);

const settle = registerCustomAction("settle", async (_, window) => {
	await new Promise((resolve) => window.setTimeout(resolve, 220));
});

export const explore = weighted([
	[28, actions(() => controls.current.pickers)],
	[40, actions(() => controls.current.options)],
	[24, actions(() => controls.current.tabs)],
	[12, actions(() => controls.current.inputs)],
	[15, actions(() => controls.current.cards)],
	[12, actions(() => controls.current.reset)],
	[12, actions(() => controls.current.pages)],
	[65, typeQuery],
	[80, submitQuery],
	[24, keys],
	[6, back],
	[3, forward],
	[2, reload],
	[4, scroll],
	[10, settle()],
]);

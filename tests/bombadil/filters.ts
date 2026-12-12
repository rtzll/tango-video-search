import { always, eventually, next } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";

import { normalizePickerText } from "../../app/utils/normalize.ts";

const picker = extract(({ document, window, lastAction }) => {
	const input = document.querySelector("input");
	const id = input?.getAttribute("aria-activedescendant");
	const active = id ? document.getElementById(id) : null;
	const labels = [...document.querySelectorAll('[role="option"]')].map(
		(option) => option.querySelector("span")?.textContent ?? "",
	);
	return {
		query: input?.value.trim() ?? "",
		focused: input !== null && input === document.activeElement,
		highlighted: active?.querySelector("span")?.textContent ?? "",
		missing: Boolean(id && !active),
		labels,
		enter:
			typeof lastAction === "object" && lastAction && "PressKey" in lastAction
				? lastAction.PressKey.code === 13
				: false,
		selected: [...new URLSearchParams(window.location.search).values()],
		channel: document.querySelector('[aria-label="Remove channel condition"]')?.textContent ?? "",
	};
});

export const highlightedOptionExists = always(() => !picker.current.missing);

export const optionsMatchQuery = always(() => {
	const { query, labels } = picker.current;
	if (!/[\p{L}\p{N}]/u.test(query)) {
		return true;
	}
	const term = normalizePickerText(query);
	return (
		term.length > 0 &&
		labels.every((label) => !label.startsWith("any ") && normalizePickerText(label).includes(term))
	);
});

export const enterSelectsHighlight = always(() => {
	const { focused, highlighted, query } = picker.current;
	if (!focused || !highlighted || !query) {
		return true;
	}
	return next(
		() =>
			!picker.current.enter ||
			eventually(
				() =>
					picker.current.selected.includes(highlighted) ||
					picker.current.channel.includes(highlighted),
			).within(2, "seconds"),
	);
});

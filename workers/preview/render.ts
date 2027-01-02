import { Resvg, initWasm } from "@resvg/resvg-wasm";
import wasm from "@resvg/resvg-wasm/index_bg.wasm";
import { Schema } from "effect";

import { type PreviewFilters, previewRows } from "../../app/preview";
import mark from "../../public/favicon.svg?raw";
import regular from "./inter-450.ttf?inline";
import bold from "./inter-600.ttf?inline";
import { footwork, portraitFor } from "./portraits";
import widths from "./widths.json";

const decodeFont = Schema.decodeUnknownSync(Schema.Uint8ArrayFromBase64);
const font = {
	defaultFontFamily: "Inter",
	fontBuffers: [regular, bold].map((url) => decodeFont(url.split(",")[1])),
};
const logo = Schema.encodeSync(Schema.StringFromBase64)(mark);
type Weight = 450 | 600;
const tracking = -0.032;

// Advances in em from the same two Inter subsets that Resvg uses.
function width(value: string, weight: Weight) {
	const advances: Record<string, number> = widths[weight];
	let total = 0;
	for (const char of value) {
		total += (advances[char] ?? 1) + tracking;
	}
	return total;
}

function text(value: string, x: number, y: number, size: number, weight: Weight, color: string) {
	const escaped = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
	return `<text x="${x}" y="${y}" fill="${color}" font-family="Inter" font-size="${size}" font-weight="${weight}" letter-spacing="${tracking * size}">${escaped}</text>`;
}

const longest = (lines: string[]) => Math.max(...lines.map((line) => width(line, 600)));

function splitCredit(label: string) {
	const words = label.split(" ");
	return words
		.slice(1)
		.map((_, i): [string, string] => [
			words.slice(0, i + 1).join(" "),
			words.slice(i + 1).join(" "),
		])
		.toSorted((a, b) => longest(a) - longest(b))[0];
}

function row(index: number, prefix: string, label: string) {
	const fit = (lines: string[]) => 714 / (width(prefix, 450) + longest(lines) + 0.88);
	const wrapped = index === 2 && fit([label]) < 36 ? splitCredit(label) : undefined;
	const lines = wrapped ?? [label];
	const size = Math.min(wrapped ? 39 : 54, fit(lines));
	const x = 60 + width(prefix, 450) * size;
	const y = 325 + index * 82;
	const end = x + width(wrapped?.[1] ?? label, 600) * size;
	const baseline = wrapped ? y + 54 : y;
	const drop = Math.round(size * 0.32);
	const arrow = Math.round(size * 0.21);
	return [
		text(prefix, 60, y, size, 450, "#faf9fa"),
		...lines.map((line, i) => text(line, x, y + i * 54, size, 600, "#ff95b1")),
		`<path d="M${x + 4} ${baseline + drop} H${end}" stroke="#ee5286" stroke-width="4.3" stroke-linecap="round" stroke-dasharray=".1 10"/>`,
		`<path d="M${end + arrow * 1.35} ${baseline - 1.6 * arrow} l${arrow} ${arrow} l${arrow} ${-arrow}" stroke="#ff95b1" stroke-width="${size * 0.078}" fill="none"/>`,
	].join("");
}

let ready: Promise<void> | undefined;

export async function renderPreview(filters: PreviewFilters) {
	ready ??= initWasm(wasm);
	await ready;
	const artwork = portraitFor(filters) ?? footwork;
	const credit = `${artwork.author} / CC BY`;
	const creditSize = 26;
	const svg = [
		'<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
		`<image width="1200" height="630" xlink:href="${artwork.image}"/>`,
		`<image x="60" y="67" width="56" height="56" xlink:href="data:image/svg+xml;base64,${logo}"/>`,
		text("Tango Video Search", 130, 107, 33, 600, "#faf9fa"),
		text("I want to see", 60, 245, 54, 450, "#faf9fa"),
		...previewRows(filters).map(([prefix, label], i) => row(i, prefix, label)),
		text(credit, 1168 - width(credit, 450) * creditSize, 599, creditSize, 450, "#d5c6cc"),
		"</svg>",
	].join("");
	const renderer = new Resvg(svg, { font });
	try {
		const image = renderer.render();
		try {
			return { png: image.asPng(), artwork };
		} finally {
			image.free();
		}
	} finally {
		renderer.free();
	}
}

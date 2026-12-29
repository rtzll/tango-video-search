import type { SearchFilters } from "./search";

export const previewPath = "/preview.png";
export const imageCreditsUrl = "https://github.com/rtzll/tango-video-search#image-credits";
export const previewFields = ["dancer1", "dancer2", "orchestra"] as const;
export type PreviewFilters = Pick<SearchFilters, (typeof previewFields)[number]>;

export function previewRows({ dancer1, dancer2, orchestra }: PreviewFilters) {
	return [
		["", dancer1 ?? "any dancer"],
		["and ", dancer2 ?? "any dancer"],
		["dance to ", orchestra ?? "any orchestra"],
	] as const;
}

export function searchPreview(origin: string, filters: PreviewFilters) {
	const url = new URL(previewPath, origin);
	for (const key of previewFields) {
		const value = filters[key];
		if (value) {
			url.searchParams.set(key, value);
		}
	}
	const sentence = previewRows(filters)
		.map(([prefix, value]) => prefix + value)
		.join(" ");
	const alt = `Tango Video Search. I want to see ${sentence}.`;
	return { image: url.href, alt: url.search ? alt : `${alt} Close-up of two tango dancers’ feet.` };
}

function foldName(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.trim();
}

// Keep lookup keys compatible with the normalized columns in the imported database.
export function normalizeName(value: string) {
	return foldName(value)
		.replace(/[^a-z0-9\s-]/g, "")
		.replace(/\s+/g, " ");
}

export function normalizePickerText(value: string) {
	return foldName(value)
		.normalize("NFC")
		.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, "")
		.replace(/\s+/g, " ")
		.trim();
}

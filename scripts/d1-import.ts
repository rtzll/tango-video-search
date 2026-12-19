/// <reference types="node" />

import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

interface ImportResponse {
	success: boolean;
	errors?: { message: string }[];
	result?: {
		upload_url?: string;
		filename?: string;
		success?: boolean;
		status?: string;
		error?: string;
		messages?: string[];
		at_bookmark?: string;
	};
}

// The bulk import API accepts the entire snapshot as one recoverable operation.
export async function importSnapshot(
	sql: Uint8Array<ArrayBuffer>,
	{
		accountId,
		databaseId,
		token,
		signal,
		verbose = false,
	}: {
		accountId: string;
		databaseId: string;
		token: string;
		signal: AbortSignal;
		verbose?: boolean;
	},
) {
	const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/import`;
	async function request(body: Record<string, string>) {
		const response = await fetch(url, {
			method: "POST",
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
			body: JSON.stringify(body),
			redirect: "error",
			signal,
		});
		const data: ImportResponse = await response.json();
		if (!response.ok || !data.success || !data.result) {
			throw new Error(
				data.errors?.map(({ message }) => message).join(", ") ||
					`D1 import failed (HTTP ${response.status})`,
			);
		}
		const { result } = data;
		if (result.success === false || result.status === "error") {
			throw new Error(result.error || "D1 import failed.");
		}
		if (verbose) {
			for (const message of result.messages ?? []) {
				console.log(message);
			}
		}
		return result;
	}

	// D1 requires the MD5 checksum as the upload ETag.
	const etag = createHash("md5").update(sql).digest("hex");
	let result = await request({ action: "init", etag });
	if (result.upload_url) {
		if (!result.filename || new URL(result.upload_url).protocol !== "https:") {
			throw new Error("Invalid D1 upload instructions.");
		}
		// The signed upload URL needs no Cloudflare API credentials.
		const upload = await fetch(result.upload_url, {
			method: "PUT",
			body: sql,
			redirect: "error",
			signal,
		});
		if (!upload.ok || upload.headers.get("etag")?.replace(/^"|"$/g, "") !== etag) {
			throw new Error(`D1 upload failed verification (HTTP ${upload.status}).`);
		}
		result = await request({ action: "ingest", filename: result.filename, etag });
	}
	// Each poll needs the bookmark from the preceding response.
	/* oxlint-disable no-await-in-loop */
	while (result.status !== "complete") {
		if (!result.at_bookmark) {
			throw new Error("D1 returned no import bookmark.");
		}
		await delay(1000, undefined, { signal });
		result = await request({ action: "poll", current_bookmark: result.at_bookmark });
	}
	/* oxlint-enable no-await-in-loop */
}

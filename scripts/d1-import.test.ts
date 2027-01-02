import { afterEach, assert, describe, expect, it, vi } from "vite-plus/test";

import { importSnapshot } from "./d1-import";

const sql = new TextEncoder().encode("SELECT 1;");
const upload = { upload_url: "https://upload.example.com/signed", filename: "dump.sql" };
const options = {
	accountId: "account",
	databaseId: "database",
	token: "test-token",
	signal: new AbortController().signal,
};

function response(result: object) {
	return Response.json({ success: true, result });
}

describe("D1 bulk import", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("only prints D1 progress messages in verbose mode", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockImplementation(() =>
					response({ status: "complete", messages: ["Processed 37 queries."] }),
				),
		);
		await importSnapshot(sql, options);
		expect(log).not.toHaveBeenCalled();
		await importSnapshot(sql, { ...options, verbose: true });
		expect(log).toHaveBeenCalledExactlyOnceWith("Processed 37 queries.");
	});

	it("uploads without API credentials, verifies the ETag and polls until complete", async () => {
		const etag = "71568061b2970a4b7c5160fe75356e10";
		const mock = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(response(upload))
			.mockResolvedValueOnce(new Response(null, { headers: { etag: `"${etag}"` } }))
			.mockResolvedValueOnce(response({ status: "active", at_bookmark: "start" }))
			.mockResolvedValueOnce(response({ status: "complete" }));
		vi.stubGlobal("fetch", mock);
		await importSnapshot(sql, options);
		expect(mock).toHaveBeenCalledTimes(4);
		const [init, put, ingest, poll] = mock.mock.calls;
		assert.isDefined(init);
		assert.isDefined(put);
		assert.isDefined(ingest);
		assert.isDefined(poll);
		expect(init[0]).toBe(
			"https://api.cloudflare.com/client/v4/accounts/account/d1/database/database/import",
		);
		expect(init[1]?.headers).toMatchObject({ Authorization: "Bearer test-token" });
		expect(init[1]?.body).toBe(JSON.stringify({ action: "init", etag }));
		expect(put[0]).toBe(upload.upload_url);
		expect(put[1]?.headers).toBeUndefined();
		expect(put[1]?.method).toBe("PUT");
		expect(put[1]?.body).toBe(sql);
		expect(ingest[1]?.body).toBe(
			JSON.stringify({ action: "ingest", filename: upload.filename, etag }),
		);
		expect(poll[1]?.body).toBe(JSON.stringify({ action: "poll", current_bookmark: "start" }));
	});

	it("accepts a completed import without re-uploading", async () => {
		const mock = vi.fn().mockResolvedValueOnce(response({ status: "complete" }));
		vi.stubGlobal("fetch", mock);
		await importSnapshot(sql, options);
		expect(mock).toHaveBeenCalledTimes(1);
	});

	it("never starts ingestion after a checksum mismatch", async () => {
		const mock = vi
			.fn()
			.mockResolvedValueOnce(response(upload))
			.mockResolvedValueOnce(new Response(null, { headers: { etag: "wrong" } }));
		vi.stubGlobal("fetch", mock);
		await expect(importSnapshot(sql, options)).rejects.toThrow("verification");
		expect(mock).toHaveBeenCalledTimes(2);
	});

	it("reports D1 failures even when the HTTP request succeeded", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce(response({ status: "error", error: "Invalid SQL" })),
		);
		await expect(importSnapshot(sql, options)).rejects.toThrow("Invalid SQL");
	});
});

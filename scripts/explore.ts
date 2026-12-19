/// <reference types="node" />

import { mkdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Effect, Schema } from "effect";
import { createBuilder, preview } from "vite";

import { runBombadil } from "./bombadil.ts";

const traceDir = ".cache/bombadil";
const specification = "tests/bombadil/specification.ts";

function options() {
	const { values } = parseArgs({
		options: {
			duration: { type: "string" },
			mobile: { type: "boolean" },
			"keep-trace": { type: "boolean" },
			reproduce: { type: "string" },
		},
	});
	const { duration, reproduce } = values;
	if (duration !== undefined && !/^[1-9]\d*[smhd]$/.test(duration)) {
		throw new Error("Specify a positive duration such as 30s or 5m.");
	}
	if (reproduce !== undefined) {
		if (duration !== undefined) {
			throw new Error("Replay uses the duration of the recorded trace.");
		}
		if (!statSync(reproduce, { throwIfNoEntry: false })?.isFile()) {
			throw new Error(`Trace file not found: ${reproduce}`);
		}
	}
	const mobile = values.mobile ?? reproduce?.endsWith(".mobile.bin") ?? false;
	const output = join(traceDir, `${Date.now()}${mobile ? ".mobile" : ""}.bin`);
	return {
		output,
		keep: values["keep-trace"],
		args: [
			"browser",
			"test",
			"--headless",
			"--output-path",
			output,
			...(mobile ? ["--width", "375", "--height", "740"] : []),
			...(reproduce === undefined
				? ["--time-limit", duration ?? "2m", "--exit-on-violation"]
				: ["--reproduce", reproduce]),
		],
	};
}

// Keep the origin stable across recordings and replays.
const port = 18_787;
const previewServer = Effect.acquireRelease(
	Effect.promise(() =>
		preview({
			preview: { host: "127.0.0.1", port, strictPort: true },
			logLevel: "error",
		}),
	),
	(server) => Effect.promise(() => server.close()),
);

const main = Effect.gen(function* () {
	const { args, output, keep } = options();
	yield* Effect.promise(async () => {
		const builder = await createBuilder({});
		await builder.buildApp();
	});
	yield* previewServer;
	const origin = `http://127.0.0.1:${port}/`;
	yield* Effect.promise(async () => {
		const response = await fetch(new URL("api/search", origin), {
			signal: AbortSignal.timeout(10_000),
		});
		const data = response.ok ? await response.json() : null;
		if (!Schema.is(Schema.Struct({ totalVideos: Schema.Number }))(data) || data.totalVideos < 1) {
			throw new Error(
				"Local search data unavailable. Load a snapshot with vp run db:update --local.",
			);
		}
	});
	mkdirSync(traceDir, { recursive: true });
	console.log(`Trace: ${output}\nReplay: vp run test:reproduce ${output}`);
	yield* runBombadil([...args, origin, specification]);
	if (!keep) {
		unlinkSync(output);
		console.log("Removed passing trace. Use --keep-trace to retain it.");
	}
}).pipe(Effect.scoped);

const shutdown = new AbortController();
function interrupt(signal: NodeJS.Signals) {
	process.exitCode = signal === "SIGINT" ? 130 : 143;
	shutdown.abort();
}
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);

try {
	await Effect.runPromise(main, { signal: shutdown.signal });
} catch (error) {
	if (!shutdown.signal.aborted) {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	}
} finally {
	process.off("SIGINT", interrupt);
	process.off("SIGTERM", interrupt);
}

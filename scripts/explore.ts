/// <reference types="node" />

import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Effect, Schema } from "effect";
import { createBuilder } from "vite";
import { unstable_dev } from "wrangler";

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

const preview = Effect.acquireRelease(
	Effect.promise(() =>
		unstable_dev("build/server/index.js", {
			config: "build/server/wrangler.json",
			local: true,
			ip: "127.0.0.1",
			// Keep the origin stable across recordings and replays.
			port: 18_787,
			persistTo: ".wrangler/state",
			logLevel: "error",
			experimental: { forceLocal: true, disableDevRegistry: true, watch: false },
		}),
	),
	(worker) => Effect.promise(() => worker.stop()),
);

function runBombadil(args: string[]) {
	return Effect.promise(async (signal) => {
		// The npm executable wraps a native child. Interrupt the entire process group.
		const child = spawn("bombadil", args, { stdio: "inherit", detached: true });
		const stop = () => {
			if (child.pid !== undefined && child.exitCode === null) {
				process.kill(-child.pid, "SIGTERM");
			}
		};
		signal.addEventListener("abort", stop, { once: true });
		try {
			const [code, reason] = await once(child, "exit");
			if (code !== 0) {
				throw new Error(`Bombadil exited with ${reason ?? code}`);
			}
		} finally {
			signal.removeEventListener("abort", stop);
		}
	});
}

const main = Effect.gen(function* () {
	const { args, output, keep } = options();
	yield* Effect.promise(async () => {
		const builder = await createBuilder({});
		await builder.buildApp();
	});
	const worker = yield* preview;
	const origin = `http://127.0.0.1:${worker.port}/`;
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

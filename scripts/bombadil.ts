/// <reference types="node" />

import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Data, Effect, Schema } from "effect";

class BombadilExitError extends Data.TaggedError("BombadilExitError")<{ message: string }> {}

const decodeExit = Schema.decodeUnknownSync(
	Schema.Tuple([Schema.NullOr(Schema.Finite), Schema.NullOr(Schema.String)]),
);

function sendSignal(pid: number, signal: NodeJS.Signals | 0) {
	try {
		return process.kill(pid, signal);
	} catch (error) {
		// The process may already have exited between discovery and cleanup.
		if ((error as NodeJS.ErrnoException).code === "ESRCH") {
			return false;
		}
		throw error;
	}
}

// Chrome starts its own process group. Only the browser with a profile in
// this run's private TMPDIR belongs to us, even after it has been reparented.
export function browserPids(processes: string, directory: string) {
	return processes
		.split("\n")
		.filter(
			(line) =>
				line.includes(` --user-data-dir=${directory}/chrome_user_data_`) &&
				/ --headless(?:[= ]|$)/.test(line) &&
				!line.includes(" --type="),
		)
		.map((line) => Number.parseInt(line, 10))
		.filter((pid) => pid > 1);
}

function stopBrowser(pid: number) {
	if (!sendSignal(pid, "SIGTERM")) {
		return;
	}
	// An exit hook cannot await timers. Allow Chrome to finish writing its
	// profile before removing it, with a two-second bound for a stuck browser.
	const wait = new Int32Array(new SharedArrayBuffer(4));
	for (let attempt = 0; attempt < 40; attempt++) {
		Atomics.wait(wait, 0, 0, 50);
		if (!sendSignal(pid, 0)) {
			return;
		}
	}
	sendSignal(pid, "SIGKILL");
}

function launch(args: string[]) {
	const directory = mkdtempSync(join(tmpdir(), "bd-"));
	const child = spawn("bombadil", args, {
		stdio: "inherit",
		detached: true,
		env: { ...process.env, TMPDIR: directory },
	});
	const cleanup = () => {
		process.off("exit", cleanup);
		// The npm wrapper and native runner share a group. The wrapper can
		// exit before its child, so signal the group even after an error.
		if (child.pid !== undefined) {
			sendSignal(-child.pid, "SIGTERM");
		}
		const processes = execFileSync("ps", ["-axww", "-o", "pid=,command="], {
			encoding: "utf8",
			maxBuffer: 16 * 1024 * 1024,
		});
		for (const pid of browserPids(processes, directory)) {
			stopBrowser(pid);
		}
		rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
	};
	// Miniflare may call process.exit() directly on SIGINT, SIGTERM or SIGHUP.
	process.once("exit", cleanup);
	return { child, cleanup };
}

export function runBombadil(args: string[]) {
	return Effect.acquireUseRelease(
		Effect.sync(() => launch(args)),
		({ child }) =>
			Effect.gen(function* () {
				const [code, reason] = yield* Effect.promise(() => once(child, "exit").then(decodeExit));
				if (code !== 0) {
					return yield* new BombadilExitError({
						message: `Bombadil exited with ${reason ?? code}`,
					});
				}
			}),
		({ cleanup }) => Effect.sync(cleanup),
	);
}

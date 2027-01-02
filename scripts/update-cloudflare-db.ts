#!/usr/bin/env node

/// <reference types="node" />

import { execFile, spawn } from "node:child_process";
import {
	appendFileSync,
	copyFileSync,
	createWriteStream,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readlinkSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

import { Data, Effect } from "effect";

import { database } from "../cloudflare.config.ts";
import { importSnapshot } from "./d1-import.ts";
import { parseNamedRows } from "./sqlite-json.ts";

const DEFAULT_DATABASE = process.env.CLOUDFLARE_D1_DATABASE ?? database.name;
const DEFAULT_PAGE_SIZE = 18;
const execFileAsync = promisify(execFile);
const DATA_FILE_PATTERN = /^sqlite-(?<date>\d{4}-\d{2}-\d{2})\.db$/;
const EXPORT_TABLES = [
	"videos",
	"performances",
	"dancers",
	"orchestras",
	"singers",
	"songs",
	"curations",
	"dancers_to_curations",
	"singers_to_curations",
	"__drizzle_migrations",
	"tango_video_scraper_migrations",
];
const RESET_TABLES = [
	"app_metadata",
	"singers_to_curations",
	"dancers_to_curations",
	"curations",
	"performances",
	"videos",
	"singers",
	"dancers",
	"orchestras",
	"songs",
	"__drizzle_migrations",
	"tango_video_scraper_migrations",
];
const APP_METADATA_SCHEMA = `CREATE TABLE IF NOT EXISTS app_metadata (
  key text PRIMARY KEY,
  value text NOT NULL
);`;
const SEARCH_INDEXES_SQL = `CREATE INDEX IF NOT EXISTS idx_videos_channel_id ON videos (channel_id);
CREATE INDEX IF NOT EXISTS idx_performances_event_trimmed ON performances (trim(event));`;

interface BaseOptions {
	dataDir: string;
	database: string;
	dryRun: boolean;
	verbose: boolean;
	noLocalSymlink: boolean;
	outDir: string;
	reset: boolean;
	yes: boolean;
	sqlOnly: boolean;
}

type ImportTarget = { kind: "local"; persistTo: string } | { kind: "remote" };

type Options = BaseOptions & { target: ImportTarget };

interface LatestDatabaseFile {
	date: string;
	name: string;
}

interface Metadata {
	fileName: string;
	updatedAt: string;
}

class SqliteError extends Data.TaggedError("SqliteError")<{ message: string; cause: unknown }> {}
class DumpWriteError extends Data.TaggedError("DumpWriteError")<{
	message: string;
	cause: unknown;
}> {}

function printHelp() {
	console.log(`Update the Cloudflare D1 database from the latest local SQLite snapshot.

Usage:
  vp run db:update [options]

Options:
  --database <name|id>    Configured D1 name or ID (default: CLOUDFLARE_D1_DATABASE or ${database.name})
  --data-dir <path>       Local data directory to scan (default: data)
  --out-dir <path>        Directory for generated SQL files (default: .cache/cloudflare-db)
  --remote                Import into remote D1 instead of local D1
  --local                 Import into local D1 (default)
  --persist-to <path>     Local D1 persistence directory (default: .cloudflare/state)
  --reset                 Drop known tables inside the generated import before loading data
  --yes                   Confirm the remote import without prompting
  --sql-only              Only write the SQL dump; do not import it
  --no-local-symlink      Skip updating data/sqlite.db
  --dry-run               Print commands without executing them
  --verbose               Show file paths, commands, and import progress
  -h, --help              Show help
`);
}

function readOptionValue(args: string[], index: number, optionName: string) {
	const value = args[index + 1];
	if (!value || value.startsWith("-")) {
		throw new Error(`Missing value for ${optionName}`);
	}
	return value;
}

function parseArgs(): Options {
	const args = process.argv.slice(2);
	const options: BaseOptions = {
		dataDir: "data",
		database: DEFAULT_DATABASE,
		dryRun: false,
		verbose: false,
		noLocalSymlink: false,
		outDir: ".cache/cloudflare-db",
		reset: false,
		yes: false,
		sqlOnly: false,
	};
	let targetKind: ImportTarget["kind"] = "local";
	let persistTo = ".cloudflare/state";

	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		switch (arg) {
			case "--database": {
				options.database = readOptionValue(args, index, arg);
				index += 1;
				break;
			}
			case "--data-dir": {
				options.dataDir = readOptionValue(args, index, arg);
				index += 1;
				break;
			}
			case "--out-dir": {
				options.outDir = readOptionValue(args, index, arg);
				index += 1;
				break;
			}
			case "--remote": {
				targetKind = "remote";
				break;
			}
			case "--local": {
				targetKind = "local";
				break;
			}
			case "--persist-to": {
				persistTo = readOptionValue(args, index, arg);
				index += 1;
				break;
			}
			case "--reset": {
				options.reset = true;
				break;
			}
			case "--yes": {
				options.yes = true;
				break;
			}
			case "--sql-only": {
				options.sqlOnly = true;
				break;
			}
			case "--no-local-symlink": {
				options.noLocalSymlink = true;
				break;
			}
			case "--dry-run": {
				options.dryRun = true;
				options.verbose = true;
				break;
			}
			case "--verbose": {
				options.verbose = true;
				break;
			}
			case "--help":
			case "-h": {
				printHelp();
				process.exit(0);
			}
			default: {
				throw new Error(`Unknown argument: ${arg}`);
			}
		}
	}

	return {
		...options,
		target: targetKind === "remote" ? { kind: "remote" } : { kind: "local", persistTo },
	};
}

function getLatestDatabaseFile(dataDir: string): LatestDatabaseFile {
	const candidates = readdirSync(dataDir)
		.map((name): LatestDatabaseFile | null => {
			const match = DATA_FILE_PATTERN.exec(name);
			const date = match?.groups?.date;
			if (!date) {
				return null;
			}
			const path = join(dataDir, name);
			return lstatSync(path).isFile() ? { date, name } : null;
		})
		.filter((candidate): candidate is LatestDatabaseFile => Boolean(candidate))
		.toSorted((a, b) => a.date.localeCompare(b.date));

	const latest = candidates.at(-1);
	if (latest === undefined) {
		throw new Error(`No database files found in ${dataDir} (expected sqlite-YYYY-MM-DD.db).`);
	}

	return latest;
}

function temporaryDirectory(parent: string, prefix: string) {
	return Effect.acquireRelease(
		Effect.sync(() => mkdtempSync(join(parent, prefix))),
		(path) => Effect.sync(() => rmSync(path, { force: true, recursive: true })),
	);
}

const updateLocalSymlink = Effect.fnUntraced(function* (
	dataDir: string,
	targetFileName: string,
	verbose: boolean,
) {
	const symlinkPath = join(dataDir, "sqlite.db");
	if (lstatSync(symlinkPath, { throwIfNoEntry: false })?.isSymbolicLink()) {
		if (readlinkSync(symlinkPath) === targetFileName) {
			if (verbose) {
				console.log(`Local symlink already up to date: ${symlinkPath} -> ${targetFileName}`);
			}
			return;
		}
	}

	const directory = yield* temporaryDirectory(dataDir, ".sqlite-link-");
	const temporaryLink = join(directory, "sqlite.db");
	symlinkSync(targetFileName, temporaryLink);
	renameSync(temporaryLink, symlinkPath);
	if (verbose) {
		console.log(`Updated local symlink: ${symlinkPath} -> ${targetFileName}`);
	}
});

function quoteSqlString(value: string) {
	return `'${value.replaceAll("'", "''")}'`;
}

function quoteSqlIdentifier(value: string) {
	return `"${value.replaceAll('"', '""')}"`;
}

function sqlite(databasePath: string, args: string[]) {
	return Effect.tryPromise({
		try: (signal) =>
			execFileAsync("sqlite3", ["-batch", databasePath, ...args], {
				encoding: "utf8",
				maxBuffer: 1024 * 1024 * 128,
				signal,
			}),
		catch: (cause) =>
			new SqliteError({ message: cause instanceof Error ? cause.message : String(cause), cause }),
	}).pipe(Effect.map(({ stdout }) => stdout));
}

function parseJsonArray(output: string): Record<string, unknown>[] {
	if (!output.trim()) {
		return [];
	}
	const parsed: unknown = JSON.parse(output);
	if (!Array.isArray(parsed)) {
		throw new Error("Invalid SQLite JSON output");
	}
	return parsed as Record<string, unknown>[];
}

function packRows(rows: Record<string, unknown>[], distinctValue = false) {
	return rows.map((row) => {
		const label = String(row.label ?? row.value);
		const count = Number(row.count);
		if (distinctValue) {
			const value = String(row.value);
			return label === value ? [label, count] : [label, count, value];
		}
		return [label, count];
	});
}

const computeDefaultFacetsJson = Effect.fnUntraced(function* (databasePath: string) {
	const read = (sql: string) => Effect.map(sqlite(databasePath, ["-json", sql]), parseJsonArray);
	const [channel, dancer1, event, orchestra, singer, song, year] = yield* Effect.all(
		[
			read(`SELECT videos.channel_id AS value, max(videos.channel_title) AS label, count(DISTINCT curations.id) AS count
				FROM videos
				INNER JOIN performances ON videos.id = performances.video_id
				INNER JOIN curations ON performances.id = curations.performance_id
				WHERE curations.status != 'rejected'
				GROUP BY videos.channel_id
				HAVING count > 0
				ORDER BY count DESC;`),
			read(`SELECT dancers.name AS value, count(DISTINCT curations.id) AS count
				FROM dancers
				INNER JOIN dancers_to_curations ON dancers.id = dancers_to_curations.dancer_id
				INNER JOIN curations ON dancers_to_curations.curation_id = curations.id
				WHERE curations.status != 'rejected'
				GROUP BY dancers.id, dancers.name
				HAVING count > 0
				ORDER BY count DESC;`),
			read(`SELECT trim(performances.event) AS value, count(DISTINCT curations.id) AS count
				FROM performances
				INNER JOIN curations ON performances.id = curations.performance_id
				WHERE curations.status != 'rejected' AND performances.event IS NOT NULL AND trim(performances.event) != ''
				GROUP BY trim(performances.event)
				HAVING count > 0
				ORDER BY count DESC;`),
			read(`SELECT orchestras.name AS value, count(DISTINCT curations.id) AS count
				FROM orchestras
				INNER JOIN curations ON orchestras.id = curations.orchestra_id
				WHERE curations.status != 'rejected'
				GROUP BY orchestras.id, orchestras.name
				HAVING count > 0
				ORDER BY count DESC;`),
			read(`SELECT singers.name AS value, count(DISTINCT curations.id) AS count
				FROM singers
				INNER JOIN singers_to_curations ON singers.id = singers_to_curations.singer_id
				INNER JOIN curations ON singers_to_curations.curation_id = curations.id
				WHERE curations.status != 'rejected'
				GROUP BY singers.id, singers.name
				HAVING count > 0
				ORDER BY count DESC;`),
			read(`SELECT songs.title AS value, count(DISTINCT curations.id) AS count
				FROM songs
				INNER JOIN curations ON songs.id = curations.song_id
				WHERE curations.status != 'rejected'
				GROUP BY songs.id, songs.title
				HAVING count > 0
				ORDER BY count DESC;`),
			read(`SELECT cast(performances.performance_year AS text) AS value, count(DISTINCT curations.id) AS count
				FROM performances
				INNER JOIN curations ON performances.id = curations.performance_id
				WHERE curations.status != 'rejected' AND performances.performance_year IS NOT NULL
				GROUP BY performances.performance_year
				HAVING count > 0
				ORDER BY performances.performance_year DESC;`),
		],
		{ concurrency: "unbounded" },
	);

	return JSON.stringify({
		channel: packRows(channel, true),
		dancer1: packRows(dancer1),
		event: packRows(event),
		orchestra: packRows(orchestra),
		singer: packRows(singer),
		song: packRows(song),
		year: packRows(year),
	});
});

function splitCsv(value: unknown) {
	if (typeof value !== "string" || !value) {
		return [];
	}
	return value
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
}

const computeDefaultResultsJson = Effect.fnUntraced(function* (databasePath: string) {
	const read = (sql: string) => Effect.map(sqlite(databasePath, ["-json", sql]), parseJsonArray);
	const [counts, rows] = yield* Effect.all(
		[
			read(`SELECT count(*) AS count
				FROM curations
				WHERE curations.status != 'rejected';`),
			read(`SELECT
				videos.channel_id AS channelId,
				videos.channel_title AS channelTitle,
				performances.dancers AS dancers,
				performances.event AS event,
				videos.id AS id,
				orchestras.name AS orchestra,
				performances.singers AS singers,
				songs.title AS songTitle,
				videos.title AS title,
				performances.performance_year AS year
				FROM curations
				INNER JOIN performances ON curations.performance_id = performances.id
				INNER JOIN videos ON performances.video_id = videos.id
				INNER JOIN orchestras ON curations.orchestra_id = orchestras.id
				INNER JOIN songs ON curations.song_id = songs.id
				WHERE curations.status != 'rejected'
				ORDER BY performances.performance_year DESC, videos.published_at DESC
				LIMIT ${DEFAULT_PAGE_SIZE};`),
		],
		{ concurrency: "unbounded" },
	);

	const totalVideos = Number(counts[0]?.count ?? 0);
	const initialVideos = rows.map((row) => ({
		channelId: String(row.channelId),
		channelTitle: String(row.channelTitle),
		dancers: splitCsv(row.dancers),
		event: typeof row.event === "string" ? row.event.trim() || null : null,
		id: String(row.id),
		orchestra: String(row.orchestra),
		singers: splitCsv(row.singers),
		songTitle: String(row.songTitle),
		title: String(row.title),
		year: typeof row.year === "number" ? row.year : null,
	}));

	return JSON.stringify({
		initialVideos,
		pageSize: DEFAULT_PAGE_SIZE,
		totalVideos,
	});
});

function sqliteNamedRows(databasePath: string, sql: string) {
	return Effect.map(sqlite(databasePath, ["-json", sql]), parseNamedRows);
}

const getExportTables = Effect.fnUntraced(function* (databasePath: string) {
	const rows = yield* sqliteNamedRows(
		databasePath,
		"SELECT name FROM sqlite_schema WHERE type = 'table' AND sql IS NOT NULL ORDER BY name;",
	);
	const tables = rows
		.map((row) => row.name)
		.filter((name) => !name.startsWith("sqlite_") && name !== "app_metadata");
	const tableSet = new Set(tables);
	const knownTables = EXPORT_TABLES.filter((name) => tableSet.has(name));
	const remainingTables = tables.filter((name) => !EXPORT_TABLES.includes(name));

	return [...knownTables, ...remainingTables];
});

function getTableColumns(databasePath: string, table: string) {
	return Effect.map(
		sqliteNamedRows(databasePath, `PRAGMA table_info(${quoteSqlIdentifier(table)});`),
		(rows) => rows.map((row) => row.name),
	);
}

function buildInsertSelect(table: string, columns: string[]) {
	const insertPrefix = `INSERT INTO ${quoteSqlIdentifier(table)} (${columns
		.map(quoteSqlIdentifier)
		.join(", ")}) VALUES (`;
	const values = columns
		.map((column) => `quote(${quoteSqlIdentifier(column)})`)
		.join(" || ',' || ");

	return `SELECT ${quoteSqlString(insertPrefix)} || ${values} || ');' FROM ${quoteSqlIdentifier(table)};`;
}

function makeSchemaIdempotent(schema: string) {
	return schema
		.replace(/^CREATE TABLE(?! IF NOT EXISTS)/gm, "CREATE TABLE IF NOT EXISTS")
		.replace(/^CREATE UNIQUE INDEX(?! IF NOT EXISTS)/gm, "CREATE UNIQUE INDEX IF NOT EXISTS")
		.replace(/^CREATE INDEX(?! IF NOT EXISTS)/gm, "CREATE INDEX IF NOT EXISTS");
}

function buildRefreshSql(tables: readonly string[]) {
	const exported = new Set(tables);
	const ordered = [
		...RESET_TABLES.filter((table) => table === "app_metadata" || exported.has(table)),
		...tables.filter((table) => !RESET_TABLES.includes(table)),
	];
	const deletes = ordered.map((table) => `DELETE FROM ${quoteSqlIdentifier(table)};`).join("\n");
	return `${APP_METADATA_SCHEMA}\n${deletes}`;
}

function runProcess(command: string, args: string[], outputPath?: string) {
	return Effect.acquireUseRelease(
		Effect.sync(() => {
			const child = spawn(command, args, {
				stdio: ["ignore", outputPath ? "pipe" : "inherit", "inherit"],
			});
			const closed = new Promise<Error | undefined>((resolveClose) => {
				let processError: Error | undefined;
				child.on("error", (error) => {
					processError = error;
				});
				child.once("close", (code, signal) => {
					resolveClose(
						processError ??
							(code === 0
								? undefined
								: new Error(`${command} exited with ${signal ?? `code ${code}`}`)),
					);
				});
			});
			return { child, closed };
		}),
		({ child, closed }) => {
			const checkExit = Effect.gen(function* () {
				const error = yield* Effect.promise(() => closed);
				if (error) {
					return yield* Effect.fail(error);
				}
			});
			const { stdout } = child;
			if (!stdout || !outputPath) {
				return checkExit;
			}
			const write = Effect.tryPromise({
				try: (signal) =>
					pipeline(stdout, createWriteStream(outputPath, { flags: "a" }), { signal }),
				catch: (cause) =>
					new DumpWriteError({ message: `Could not write to ${outputPath}`, cause }),
			});
			return Effect.all([checkExit, write], { concurrency: "unbounded", discard: true });
		},
		({ child, closed }) =>
			Effect.promise(async () => {
				if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
					child.kill("SIGKILL");
				}
				await closed;
			}),
	);
}

const writeSqlDump = Effect.fnUntraced(function* (
	databasePath: string,
	outputPath: string,
	metadata: Metadata,
	{ dryRun, reset, verbose }: Pick<Options, "dryRun" | "reset" | "verbose">,
) {
	if (verbose) {
		console.log(`$ sqlite3 ${databasePath} .schema --nosys > ${outputPath}`);
		console.log(`$ sqlite3 ${databasePath} <table exports> >> ${outputPath}`);
	}

	if (dryRun) {
		return;
	}

	const tables = yield* getExportTables(databasePath);
	const schema = yield* sqlite(databasePath, [".schema --nosys"]);
	// Keep destructive drops in the same import file as replacement data.
	// D1 can then roll back the whole refresh if the import fails.
	const drops = reset
		? RESET_TABLES.map((table) => `DROP TABLE IF EXISTS ${table};`).join("\n")
		: "";
	const schemaSql = reset ? schema : makeSchemaIdempotent(schema);
	const refreshSql = reset ? "" : buildRefreshSql(tables);
	writeFileSync(outputPath, `PRAGMA foreign_keys=OFF;\n${drops}\n${schemaSql}\n${refreshSql}\n`);

	for (const table of tables) {
		const columns = yield* getTableColumns(databasePath, table);
		if (columns.length > 0) {
			const sql = buildInsertSelect(table, columns);
			yield* runProcess("sqlite3", ["-batch", databasePath, sql], outputPath);
			appendFileSync(outputPath, "\n");
		}
	}

	const [defaultFacetsJson, defaultResultsJson] = yield* Effect.all(
		[computeDefaultFacetsJson(databasePath), computeDefaultResultsJson(databasePath)],
		{ concurrency: "unbounded" },
	);

	appendFileSync(
		outputPath,
		`
${SEARCH_INDEXES_SQL}
${APP_METADATA_SCHEMA}
INSERT OR REPLACE INTO app_metadata (key, value) VALUES
  ('database_file', ${quoteSqlString(metadata.fileName)}),
  ('database_updated_at', ${quoteSqlString(metadata.updatedAt)}),
  ('default_facets', ${quoteSqlString(defaultFacetsJson)}),
  ('default_results', ${quoteSqlString(defaultResultsJson)});
`,
	);
});

const importSql = Effect.fnUntraced(function* (sqlPath: string, options: Options) {
	const target =
		options.database === "DB" || options.database === database.name
			? database.id
			: options.database;
	if (options.target.kind === "remote") {
		if (options.verbose) {
			console.log(`D1 bulk import: ${sqlPath} -> ${target}`);
		}
		if (options.dryRun) {
			return;
		}
		return yield* Effect.promise(async (signal) => {
			const { resolveCfAuth, prompt } = await import("./cf-auth.ts");
			const { accountId, token } = await resolveCfAuth(signal);
			if (!options.yes) {
				if (!process.stdin.isTTY) {
					throw new Error("Pass --yes to confirm a non-interactive remote import.");
				}
				const answer = await prompt(
					`Replace remote ${options.database} in account ${accountId}? Queries pause during import. [y/N] `,
					signal,
				);
				if (!/^y(?:es)?$/i.test(answer)) {
					throw new Error("Remote import cancelled.");
				}
			}
			const sql = await readFile(sqlPath, { signal });
			await importSnapshot(sql, {
				accountId,
				databaseId: target,
				token,
				signal,
				verbose: options.verbose,
			});
		});
	}

	// Apply only this dump as one batch. A fresh name allows repeated resets
	// of the same snapshot without replaying older files from the cache.
	const directory = options.dryRun
		? join(dirname(sqlPath), "<temporary-directory>")
		: yield* temporaryDirectory(dirname(sqlPath), ".snapshot-");
	if (!options.dryRun) {
		copyFileSync(sqlPath, join(directory, `${Date.now()}_${basename(sqlPath)}`));
	}
	const args = [
		"d1",
		"migrations",
		"apply",
		target,
		"--local",
		"--persist-to",
		options.target.persistTo,
		"--dir",
		directory,
		"--table",
		"snapshot_imports",
	];

	if (options.verbose) {
		const pretty = args.map((arg) => (/\s/.test(arg) ? JSON.stringify(arg) : arg)).join(" ");
		console.log(`$ cf ${pretty}`);
	}
	if (options.dryRun) {
		return;
	}
	if (options.verbose) {
		yield* runProcess("cf", args);
	} else {
		yield* Effect.promise((signal) => execFileAsync("cf", args, { signal }));
	}
});

const main = Effect.gen(function* () {
	const options = parseArgs();
	const latest = getLatestDatabaseFile(options.dataDir);
	const dataDir = resolve(options.dataDir);
	const outDir = resolve(options.outDir);
	const databasePath = join(dataDir, latest.name);
	const sqlPath = join(outDir, `${basename(latest.name, ".db")}.sql`);
	const updatedAt = new Date(`${latest.date}T00:00:00.000Z`).toISOString();

	if (options.verbose) {
		console.log(`Latest database file: ${databasePath}`);
		console.log(`D1 database: ${options.database} (${options.target.kind})`);
	}

	let outputPath = sqlPath;
	if (!options.dryRun) {
		mkdirSync(outDir, { recursive: true });
		const directory = yield* temporaryDirectory(outDir, ".sql-dump-");
		outputPath = join(directory, basename(sqlPath));
	}
	yield* writeSqlDump(databasePath, outputPath, { fileName: latest.name, updatedAt }, options);
	if (!options.dryRun) {
		renameSync(outputPath, sqlPath);
	}
	if (options.verbose || options.sqlOnly) {
		console.log(`SQL dump: ${sqlPath}`);
	}

	if (!options.sqlOnly) {
		yield* importSql(sqlPath, options);
	}

	if (!options.noLocalSymlink) {
		if (options.dryRun) {
			console.log(
				`[dry-run] Would update local symlink: ${join(dataDir, "sqlite.db")} -> ${latest.name}`,
			);
		} else {
			yield* updateLocalSymlink(dataDir, latest.name, options.verbose);
		}
	}

	if (options.sqlOnly) {
		return;
	}

	console.log(
		options.dryRun
			? "Cloudflare D1 database update dry run completed."
			: `Updated ${options.target.kind} D1 ${options.database} from ${latest.name}.`,
	);
}).pipe(Effect.scoped);

const shutdown = new AbortController();
function interrupt(signal: NodeJS.Signals) {
	process.exitCode = signal === "SIGINT" ? 130 : 143;
	shutdown.abort();
}
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);

Effect.runPromise(main, { signal: shutdown.signal })
	.catch((error: unknown) => {
		if (!shutdown.signal.aborted) {
			console.error(error instanceof Error ? `Error: ${error.message}` : "Unknown error");
			process.exitCode = 1;
		}
	})
	.finally(() => {
		process.off("SIGINT", interrupt);
		process.off("SIGTERM", interrupt);
	});

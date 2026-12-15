import Database from "better-sqlite3";

import log from "../../log.js";
import path from "path";
import fs from "fs/promises";
import Config from "../../config.js";
import Msg, {Message} from "../../models/msg.js";
import Chan, {Channel} from "../../models/chan.js";
import Helper from "../../helper.js";
import type {SearchableMessageStorage, DeletionRequest} from "./types.js";
import Network from "../../models/network.js";
import type {
	HistoryCursor,
	SearchBatchQuery,
	SearchCursor,
	SearchQuery,
	SearchResponse,
	StorageWriteStatus,
} from "../../../shared/types/storage.js";
import {MessageType} from "../../../shared/types/msg.js";
import {applyReaction, type Reactions} from "../../../shared/reactions.js";
import {hasWholePhrase, parseSearchTerms, type SearchText} from "../../../shared/searchTerms.js";

// A migration step is a statement, or a function for what SQL can't say on
// its own (such as "add this column unless it's there").
export type MigrationStep = string | ((db: Database.Database) => void);
type Migration = {version: number; stmts: MigrationStep[]};

// The disk space a migration needs, roughly. Each migration commits and
// truncates the WAL before the next starts: in WAL mode the data folder holds
// all new indexes plus the largest single migration's WAL pages before
// checkpointing, whereas in DELETE mode it only needs the indexes themselves.
// Each index is sorted in SQLite's temp directory as it is built, one at a time.
export type MigrationSpace = {
	dataBytes: number;
	tempBytes: number;
	dataDir?: string;
	dataFree?: number;
	tempDir?: string;
	tempFree?: number;
};

export type SqliteStorageOptions = {
	searchIndex?: boolean;
	offlineMigration?: boolean;
};

// Rows sampled per index, spread over the table in this many places
const spaceSampleSpots = 20;
const spaceSampleRows = 50;

// "CREATE INDEX name ON messages (a, f(b, c)) WHERE x" -> name, columns, where
function parseMessagesIndex(stmt: string) {
	const head =
		/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s+ON\s+messages\s*\(/i.exec(
			stmt.trim()
		);

	if (!head) {
		return null;
	}

	const columns: string[] = [];
	let depth = 0;
	let start = head[0].length;
	let i = start;

	for (; i < stmt.trim().length; i++) {
		const c = stmt.trim()[i];

		if (c === "(") {
			depth++;
		} else if (c === ")" && depth > 0) {
			depth--;
		} else if ((c === "," || c === ")") && depth === 0) {
			columns.push(stmt.trim().slice(start, i).trim());
			start = i + 1;

			if (c === ")") {
				break;
			}
		}
	}

	const where = /^\s*WHERE\s+(.+)$/is.exec(stmt.trim().slice(i + 1))?.[1];
	return {name: head[1], columns, where};
}

export function estimateMigrationSpace(
	db: Database.Database,
	pending: Migration[],
	options?: {wal?: boolean}
): {dataBytes: number; tempBytes: number} {
	const existing = new Set(
		db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").pluck().all() as string[]
	);
	const rows = db.prepare("SELECT count(*) FROM messages").pluck().get() as number;
	const range = db.prepare("SELECT min(rowid) AS lo, max(rowid) AS hi FROM messages").get() as {
		lo: number | null;
		hi: number | null;
	};
	let indexBytes = 0;
	let maxMigrationBytes = 0;
	let tempBytes = 0;

	if (!rows || range.lo === null || range.hi === null) {
		return {dataBytes: 0, tempBytes: 0};
	}

	const spots = Array.from(
		{length: spaceSampleSpots},
		(_, i) => range.lo! + Math.floor(((range.hi! - range.lo!) * i) / spaceSampleSpots)
	);

	for (const migration of pending) {
		let migrationBytes = 0;

		for (const step of migration.stmts) {
			const index = typeof step === "string" ? parseMessagesIndex(step) : null;

			if (!index || existing.has(index.name)) {
				continue;
			}

			existing.add(index.name);

			// Bytes of one entry: the key, the rowid and a few bytes of record
			// header and cell overhead. Times and other integers take 6 bytes.
			const key = index.columns
				.map(
					(c) =>
						`coalesce(CASE typeof(${c}) WHEN 'integer' THEN 6 ELSE length(${c}) END, 0)`
				)
				.join(" + ");
			const entry = `${key} + 10`;
			const sql = `SELECT ${index.where ? `CASE WHEN ${index.where} THEN ${entry} END` : entry} FROM messages WHERE rowid >= ? ORDER BY rowid LIMIT ${spaceSampleRows}`;
			let sampled = 0;
			let bytes = 0;

			try {
				const query = db.prepare(sql).pluck();

				for (const spot of spots) {
					for (const value of query.all(spot) as (number | null)[]) {
						sampled++;
						bytes += value ?? 0;
					}
				}
			} catch {
				// A column an earlier migration adds, so empty so far
				continue;
			}

			// Sorted builds fill index pages almost completely
			const size = sampled ? Math.ceil((bytes / sampled) * rows * 1.1) : 0;
			indexBytes += size;
			migrationBytes += size;
			tempBytes = Math.max(tempBytes, size);
		}

		maxMigrationBytes = Math.max(maxMigrationBytes, migrationBytes);
	}

	const wal = options?.wal ?? true;
	return {dataBytes: wal ? indexBytes + maxMigrationBytes : indexBytes, tempBytes};
}

// Where SQLite puts its temp files, the first of these that exists
async function sqliteTempDir() {
	for (const dir of [
		process.env.SQLITE_TMPDIR,
		process.env.TMPDIR,
		"/var/tmp",
		"/usr/tmp",
		"/tmp",
	]) {
		if (dir && (await fs.stat(dir).catch(() => null))?.isDirectory()) {
			return dir;
		}
	}

	return undefined;
}

async function freeBytes(dir: string | undefined) {
	if (!dir) {
		return undefined;
	}

	try {
		const stats = await fs.statfs(dir);
		return stats.bavail * stats.bsize;
	} catch {
		return undefined;
	}
}

function formatBytes(bytes: number) {
	const units = ["B", "KB", "MB", "GB", "TB"];
	let i = 0;

	while (bytes >= 1024 && i < units.length - 1) {
		bytes /= 1024;
		i++;
	}

	return `${bytes.toFixed(i > 1 ? 1 : 0)} ${units[i]}`;
}

export function describeMigrationSpace(space: MigrationSpace) {
	const part = (need: number, dir: string | undefined, free: number | undefined) =>
		`${formatBytes(need)} in ${dir ?? "?"}${free === undefined ? "" : ` (${formatBytes(free)} free)`}`;

	return `about ${part(space.dataBytes, space.dataDir, space.dataFree)} and ${part(space.tempBytes, space.tempDir, space.tempFree)} for sorting`;
}

// What to do about the errors a migration on a large history runs into.
function migrationErrorHint(err: unknown, space?: MigrationSpace, partial = false): string {
	const code = (err as {code?: unknown})?.code;

	if (typeof code !== "string") {
		return "";
	}

	const outcome = partial
		? "Earlier migrations were kept; restart once there is space to finish."
		: "Nothing was changed, restart once there is space.";
	const memOutcome = partial
		? "Earlier migrations were kept; restart with a higher memory limit to finish."
		: "Nothing was changed, restart with a higher memory limit.";

	if (code === "SQLITE_FULL" || code.startsWith("SQLITE_IOERR")) {
		const need = space
			? `the migration needs ${describeMigrationSpace(space)}`
			: "building indexes needs room next to the database (for the WAL file) and in SQLite's temp directory";
		return `. Check free disk space: ${need}. Set SQLITE_TMPDIR to sort somewhere else. ${outcome}`;
	}

	if (code === "SQLITE_NOMEM") {
		return `. Out of memory. ${memOutcome}`;
	}

	return "";
}

export function applyMigrationStep(db: Database.Database, step: MigrationStep) {
	if (typeof step === "function") {
		step(db);
	} else {
		db.prepare(step).run();
	}
}

// Adds a column, unless the table already has it
function addColumnIfMissing(table: string, column: string, type: string): MigrationStep {
	return (db) => {
		const columns = db.prepare(`PRAGMA table_info(${table})`).all() as {name: string}[];

		if (!columns.some((c) => c.name === column)) {
			db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
		}
	};
}

// The version stock The Lounge 4.6 gave its msgid migration
const stockMsgidVersion = 1784073600000;

// Search index over the text of `type = 'message'` rows, keyed by messages.id.
//
// - trigram: finds arbitrary substrings, which is what search has always done.
// - detail=none + contentless: the index only has to answer "which rows contain
//   all of these trigrams". Every hit is checked against the real text in
//   `messages` afterwards, so neither token positions nor a second copy of the
//   text are stored. This is about a fifth of the size of the messages table.
// - contentless_delete: lets rows be removed again without the original text.
const ftsTable =
	"CREATE VIRTUAL TABLE messages_fts USING fts5(text, tokenize='trigram', detail=none, content='', contentless_delete=1)";

// Deletes happen in several places (clear history, storage cleaner), a trigger
// covers all of them. Inserts go through flushBatch(), which writes the index
// row itself: doing that from a trigger is roughly 8x slower per message.
const ftsDeleteTrigger =
	"CREATE TRIGGER messages_fts_delete AFTER DELETE ON messages WHEN old.type = 'message' BEGIN DELETE FROM messages_fts WHERE rowid = old.id; END";

// Marks every message stored so far as still to be indexed: ids from
// fts_backfill_next up to fts_backfill_end. Newer messages are indexed when
// they are stored. Both options are removed once the index is complete.
const ftsBackfillStmts = [
	"INSERT OR REPLACE INTO options (name, value) VALUES ('fts_backfill_next', '0')",
	"INSERT OR REPLACE INTO options (name, value) SELECT 'fts_backfill_end', CAST(coalesce(max(id), 0) AS TEXT) FROM messages",
];

// How long one step of the background index build may hold the server up.
// Steps are sized to fit it, and the server gets a turn in between.
const ftsBackfillStepMs = 40;

// The same for deleting the history of a cleared channel. A single DELETE of
// a channel with 1.5M messages held the server up for 25 to 36 seconds, most
// of it spent taking each row out of the search index.
const clearStepMs = 20;

// SQLite's defaults for the index's merge options, see clearHistoryStep()
const ftsDefaultAutomerge = 4;
const ftsDefaultDeleteMerge = 10;

// Results per page of a search
export const searchPageSize = 100;

// Starts at no cursor: newer than anything stored
const newestCursor = Number.MAX_SAFE_INTEGER;
type Rollback = {version: number; rollback_forbidden?: boolean; stmts: string[]};

export const currentSchemaVersion = 1796301807405; // use `new Date().getTime()`

// Schemas of other builds that `thelounge storage downgrade` can go back to by
// name. Downgrading to one makes a database usable by that build again.
export const namedSchemaVersions = {
	// Stock The Lounge 4.5.x, e.g. the official thelounge/thelounge image
	stock: 1780272000000,
	// Stock The Lounge 4.6.x. Its message ids don't survive: this fork's
	// versions sit above it, and going back past them drops the column.
	"stock-4.6": 1784073600000,
	// Stock The Lounge 4.4.x and tetrahydroc/thelounge (and images built from
	// it, such as cmd430/docker-thelounge)
	tetra: 1703322560448,
} as const;

// One row per IRCv3 message id in a channel: a message a bouncer plays back
// again is ignored when stored (INSERT OR IGNORE), and a reply looks its
// parent up here. Most messages have no id, so they are left out.
const msgidIndex =
	"CREATE UNIQUE INDEX IF NOT EXISTS msgid_unique ON messages (network, channel, msgid) WHERE msgid IS NOT NULL";

// A search's from: filter, as searchFilter() writes it
const nickExpr = "LOWER(json_extract(m.msg, '$.from.nick'))";

// The messages of each nick, newest last: a from: search walks this instead
// of the whole history. The expression has to match nickExpr for SQLite to
// use it, so it leaves out the table name the same way.
const nickIndex =
	"CREATE INDEX IF NOT EXISTS msg_from_nick_time ON messages (LOWER(json_extract(msg, '$.from.nick')), time) WHERE type = 'message'";

// Desired schema, adapt to the newest version and add migrations to the array below
const schema = [
	"CREATE TABLE options (name TEXT, value TEXT, CONSTRAINT name_unique UNIQUE (name))",
	"CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, network TEXT, channel TEXT, time INTEGER, type TEXT, msg TEXT, msgid TEXT)",
	`CREATE TABLE migrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        version INTEGER NOT NULL UNIQUE,
        rollback_forbidden INTEGER DEFAULT 0 NOT NULL
    )`,
	`CREATE TABLE rollback_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        migration_id INTEGER NOT NULL REFERENCES migrations ON DELETE CASCADE,
        step INTEGER NOT NULL,
        statement TEXT NOT NULL
    )`,
	// Covers both "all rows of a channel" lookups and time-ordered history paging.
	// Without the trailing time column every history query has to sort the whole channel.
	"CREATE INDEX network_channel_time ON messages (network, channel, time)",
	"CREATE INDEX time ON messages (time)",
	// The storage cleaner's queries: the oldest rows of the given types
	"CREATE INDEX msg_type_time_idx ON messages (type, time)",
	msgidIndex,
	nickIndex,
	ftsTable,
	ftsDeleteTrigger,
];

// the migrations will be executed in an exclusive transaction as a whole
// add new migrations to the end, with the version being the new 'currentSchemaVersion'
// write a corresponding down migration into rollbacks
export const migrations: Migration[] = [
	{
		version: 1672236339873,
		stmts: [
			"CREATE TABLE messages_new (id INTEGER PRIMARY KEY AUTOINCREMENT, network TEXT, channel TEXT, time INTEGER, type TEXT, msg TEXT)",
			"INSERT INTO messages_new(network, channel, time, type, msg) select network, channel, time, type, msg from messages order by time asc",
			"DROP TABLE messages",
			"ALTER TABLE messages_new RENAME TO messages",
			"CREATE INDEX network_channel ON messages (network, channel)",
			"CREATE INDEX time ON messages (time)",
		],
	},
	{
		version: 1679743888000,
		stmts: [
			`CREATE TABLE IF NOT EXISTS migrations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                version INTEGER NOT NULL UNIQUE,
                rollback_forbidden INTEGER DEFAULT 0 NOT NULL
            )`,
			`CREATE TABLE IF NOT EXISTS rollback_steps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                migration_id INTEGER NOT NULL REFERENCES migrations ON DELETE CASCADE,
                step INTEGER NOT NULL,
                statement TEXT NOT NULL
            )`,
		],
	},
	{
		version: 1703322560448,
		stmts: ["CREATE INDEX msg_type_idx on messages (type)"],
	},
	{
		// Stock The Lounge 4.5's migration, taken over as is so that a
		// database it has already upgraded continues from here. Replaces
		// network_channel, of which it is a strict prefix, and also covers
		// the time ordering of history queries.
		version: 1780272000000,
		stmts: [
			"CREATE INDEX IF NOT EXISTS network_channel_time ON messages (network, channel, time)",
			"DROP INDEX IF EXISTS network_channel",
		],
	},
	{
		// Stock The Lounge 4.6's msgid migration, under its own version, so a
		// database that stock 4.6 has upgraded continues from here and can be
		// rolled back to it. It checks first, like 1795976150103 below.
		version: stockMsgidVersion,
		stmts: [
			addColumnIfMissing("messages", "msgid", "TEXT"),
			"CREATE INDEX IF NOT EXISTS msgid_idx ON messages (msgid)",
		],
	},
	{
		// This fork's own version of the migration above, from before stock
		// had it. It is kept so databases that already ran it see no gap, and
		// does nothing on top of it.
		version: 1794816000000,
		stmts: [
			"CREATE INDEX IF NOT EXISTS network_channel_time ON messages (network, channel, time)",
			"DROP INDEX IF EXISTS network_channel",
		],
	},
	{
		version: 1794820000000,
		stmts: [
			ftsTable,
			// The existing messages are indexed afterwards, in the background
			// (see buildSearchIndexStep): doing it here took about 5 seconds
			// per million messages, with the whole server waiting. Messages
			// stored from now on are indexed as they come in.
			...ftsBackfillStmts,
			ftsDeleteTrigger,
		],
	},
	{
		// msg_type_idx plus time. With type alone, each storage cleaner pass
		// sorted every old row of the deleted types by time: 1.2s per pass on
		// a 5M message history, with the backlog still there.
		version: 1795708469925,
		stmts: [
			"CREATE INDEX IF NOT EXISTS msg_type_time_idx ON messages (type, time)",
			"DROP INDEX IF EXISTS msg_type_idx",
		],
	},
	{
		// IRCv3 message ids again, for databases this fork had already
		// upgraded: 1784073600000 is below their version, so they skip it.
		// Databases that ran 1784073600000 already have both. Numbered after
		// 1795708469925, which 2026.12.0 shipped, so those databases run it too.
		//
		// Stock 4.6's plain index on msgid becomes msgidIndex, which needs any
		// message stored twice (only stock 4.6 stored ids) down to one row.
		version: 1795976150103,
		stmts: [
			addColumnIfMissing("messages", "msgid", "TEXT"),
			`DELETE FROM messages WHERE msgid IS NOT NULL AND id NOT IN (
				SELECT min(id) FROM messages WHERE msgid IS NOT NULL GROUP BY network, channel, msgid
			)`,
			"DROP INDEX IF EXISTS msgid_idx",
			msgidIndex,
		],
	},
	{
		// from: searches walked every message: 2-3s for a nick with few
		// messages on a 5M message history. About 4s to build there.
		version: 1796301807405,
		stmts: [nickIndex],
	},
];

// down migrations need to restore the state of the prior version.
// rollback can be disallowed by adding rollback_forbidden: true to it
export const rollbacks: Rollback[] = [
	{
		version: 1672236339873,
		stmts: [], // changes aren't visible, left empty on purpose
	},
	{
		version: 1679743888000,
		stmts: [], // here we can't drop the tables, as we use them in the code, so just leave those in
	},
	{
		version: 1703322560448,
		stmts: ["drop INDEX msg_type_idx"],
	},
	{
		version: 1780272000000,
		stmts: [
			"DROP INDEX IF EXISTS network_channel_time",
			"CREATE INDEX IF NOT EXISTS network_channel ON messages (network, channel)",
		],
	},
	{
		version: stockMsgidVersion,
		stmts: ["DROP INDEX IF EXISTS msgid_idx", "ALTER TABLE messages DROP COLUMN msgid"],
	},
	{
		// The versions from here on are this fork's, and they sit above stock
		// 4.6's: its schema has the msgid column, this fork's older builds
		// don't. 1795976150103's rollback drops the column for those builds,
		// so going back past this one, to stock 4.6, adds it again (the ids
		// themselves are gone). 1784073600000's rollback then drops it for
		// anything older.
		//
		// The index is undone by 1780272000000's rollback above. Databases
		// that ran this migration before that one existed have its old
		// rollback steps stored, which do the same thing.
		version: 1794816000000,
		stmts: [
			"ALTER TABLE messages ADD COLUMN msgid TEXT",
			"CREATE INDEX msgid_idx ON messages (msgid)",
		],
	},
	{
		version: 1794820000000,
		stmts: [
			"DROP TRIGGER IF EXISTS messages_fts_delete",
			"DROP TABLE IF EXISTS messages_fts",
			"DELETE FROM options WHERE name IN ('fts_backfill_next', 'fts_backfill_end')",
		],
	},
	{
		version: 1795708469925,
		stmts: [
			"CREATE INDEX IF NOT EXISTS msg_type_idx ON messages (type)",
			"DROP INDEX IF EXISTS msg_type_time_idx",
		],
	},
	{
		version: 1795976150103,
		stmts: [
			"DROP INDEX IF EXISTS msgid_unique",
			"DROP INDEX IF EXISTS msgid_idx",
			"ALTER TABLE messages DROP COLUMN msgid",
		],
	},
	{
		version: 1796301807405,
		stmts: ["DROP INDEX IF EXISTS msg_from_nick_time"],
	},
];

/**
 * The storage cleaner's delete: the oldest `limit` rows of the given types
 * (or of any type) older than `olderThanDays`. Served by msg_type_time_idx,
 * or by the time index for all types, without sorting all old rows.
 */
export function deletionQuery(req: DeletionRequest, now = Date.now()) {
	// We roughly get a timestamp from N days before.
	// We don't adjust for daylight savings time or other weird time jumps
	const millisecondsInDay = 24 * 60 * 60 * 1000;
	const params: (string | number)[] = [now - req.olderThanDays * millisecondsInDay];
	let where = "time <= ?";

	if (req.messageTypes !== null) {
		where += ` AND type IN (${req.messageTypes.map(() => "?").join(",")})`;
		params.push(...req.messageTypes);
	}

	params.push(req.limit);
	return {
		sql: `DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE ${where} ORDER BY time ASC LIMIT ?)`,
		params,
	};
}

class Deferred {
	resolve!: () => void;
	promise: Promise<void>;

	constructor() {
		this.promise = new Promise((resolve) => {
			this.resolve = resolve;
		});
	}
}

// A channel whose history was cleared: its rows with ids up to `upto` are
// hidden at once and deleted a step at a time afterwards. Ids only grow
// (AUTOINCREMENT), so anything stored after the clear is above `upto`.
type HistoryClear = {network: string; channel: string; upto: number};

const clearKey = (network: string, channel: string) => `${network}\n${channel}`;

// A message as it is stored, see toStoredRow()
export type StoredRow = {
	network: string;
	channel: string;
	time: number;
	type: string;
	msg: string;
	msgid: string | null;
	// What search should find this row by, null if it isn't searchable
	searchText: string | null;
};

export function storedRowBytes(row: StoredRow) {
	return (
		Buffer.byteLength(row.msg) +
		Buffer.byteLength(row.searchText ?? "") +
		Buffer.byteLength(row.network) +
		Buffer.byteLength(row.channel) +
		Buffer.byteLength(row.type) +
		Buffer.byteLength(row.msgid ?? "")
	);
}

/**
 * The row a message is stored as. Kept apart from storing it so the server
 * can do this while it still holds the message, and hand the storage thread
 * nothing but plain data.
 */
export function toStoredRow(networkUuid: string, channelName: string, msg: Msg): StoredRow {
	const clonedMsg = Object.keys(msg).reduce((newMsg, prop) => {
		// previews are not stored because storage is cleared on lounge restart
		// type, time and msgid are stored in separate columns
		// id IS now stored so it can be retrieved consistently
		if (prop !== "previews" && prop !== "type" && prop !== "time" && prop !== "msgid") {
			newMsg[prop] = msg[prop];
		}

		return newMsg;
	}, {});

	return {
		network: networkUuid,
		channel: channelName.toLowerCase(),
		time: msg.time.getTime(),
		type: msg.type,
		msg: JSON.stringify(clonedMsg),
		msgid: msg.msgid ?? null,
		searchText:
			msg.type === MessageType.MESSAGE && typeof msg.text === "string" ? msg.text : null,
	};
}

class SqliteMessageStorage implements SearchableMessageStorage {
	isEnabled: boolean;
	database!: Database.Database;
	initDone: Deferred;
	userName: string;

	// Message batching for improved write performance
	private batchQueue: StoredRow[] = [];
	private batchBytes = 0;
	private failedFlushes = 0;
	private batchError: Error | null = null;
	private writeStatus: StorageWriteStatus = null;
	private batchSize = 50; // Flush after 50 messages
	private batchTimeout = 1000; // Flush after 1 second
	private batchTimer: NodeJS.Timeout | null = null;
	private insertStmt: Database.Statement | null = null;
	private ftsInsertStmt: Database.Statement | null = null;

	// False while existing messages are still being added to the search
	// index in the background. Search reads every message until then.
	searchIndexReady = true;
	// False once a downgrade has removed the index table (open stores only)
	private hasSearchIndexTable = true;

	// The background build waits until then: a search is going on, and it
	// goes first
	private searchingUntil = 0;
	private finishing = false;
	private backfill: {
		timer: NodeJS.Timeout | null;
		rows: number; // rows per step, adjusted to ftsBackfillStepMs
		first: number;
		end: number;
		started: number;
		lastLog: number;
	} | null = null;

	// Cleared channels with rows still to delete, kept in the options table
	// as well so that a restart carries on where this left off. Pending
	// until the search index is tidied up after them, too.
	private clears = new Map<string, HistoryClear>();
	private clearsPending = false;
	private clearTimer: NodeJS.Timeout | null = null;
	private clearRows = 1000; // rows per step, adjusted to clearStepMs
	private tidyPages = 100; // index pages per step, likewise
	private ftsMergeOff = false;
	// The storage cleaner has a backlog of old rows to delete. Like clearing
	// a channel, its deletes leave the index's merging to tidying up after.
	private cleanerBehind = false;
	// Where the database file is, and what a pending migration needs
	private dbPath = "";
	private migrationSpace?: MigrationSpace;
	private migrationPartial = false;
	private readonly searchIndexEnabled: boolean;
	private readonly offlineMigration: boolean;
	private journalMode = "wal";

	constructor(
		userName: string,
		private onWriteStatus?: (status: StorageWriteStatus) => void,
		options?: SqliteStorageOptions
	) {
		this.userName = userName;
		this.isEnabled = false;
		this.initDone = new Deferred();
		this.searchIndexEnabled = options?.searchIndex ?? Config.values.searchIndex ?? true;
		this.offlineMigration = options?.offlineMigration ?? false;
	}

	async _enable(connection_string: string) {
		this.dbPath = connection_string;
		this.migrationPartial = false;

		try {
			this.database = new Database(connection_string);
			addSearchFunctions(this.database);
			await this.run_pragmas(); // must be done outside of a transaction
			await this.run_migrations();
			this.syncSearchIndex();

			// Prepare insert statement for batching
			this.insertStmt = this.database.prepare(
				// A message whose msgid the channel already has is ignored (msgidIndex)
				"INSERT OR IGNORE INTO messages(network, channel, time, type, msg, msgid) VALUES(?, ?, ?, ?, ?, ?)"
			);
			this.ftsInsertStmt = this.hasSearchIndexTable
				? this.database.prepare("INSERT INTO messages_fts(rowid, text) VALUES(?, ?)")
				: null;
		} catch (e) {
			this.isEnabled = false;
			const error = Helper.catch_to_error(`Migration failed for ${this.userName}`, e);
			error.message += migrationErrorHint(e, this.migrationSpace, this.migrationPartial);
			throw error;
		}

		this.isEnabled = true;
		this.startSearchIndexBuild();
		this.loadHistoryClears();
	}

	private syncSearchIndex() {
		const exists = this.searchIndexTableExists();

		if (!this.searchIndexEnabled) {
			if (exists) {
				this.database.transaction(() => {
					this.database.exec("DROP TRIGGER IF EXISTS messages_fts_delete");
					this.database.exec("DROP TABLE IF EXISTS messages_fts");
					this.database.exec(
						"DELETE FROM options WHERE name IN ('fts_backfill_next', 'fts_backfill_end')"
					);
				})();
				this.checkpointWal();
				log.info(
					`Removed the search index for ${this.userName}; run \`thelounge storage vacuum\` to reclaim the space`
				);
			}

			this.hasSearchIndexTable = false;
			this.searchIndexReady = false;
			this.ftsInsertStmt = null;
			this.ftsMergeOff = false;
			return;
		}

		if (!exists) {
			this.database.transaction(() => {
				this.database.exec(ftsTable);
				this.database.exec(ftsDeleteTrigger);

				for (const stmt of ftsBackfillStmts) {
					this.database.exec(stmt);
				}
			})();
		}

		this.hasSearchIndexTable = true;
	}

	private searchIndexTableExists(): boolean {
		return (
			this.database
				.prepare("SELECT 1 FROM sqlite_master WHERE name = 'messages_fts'")
				.get() !== undefined
		);
	}

	private option(name: string): string | undefined {
		return this.database
			.prepare("SELECT value FROM options WHERE name = ?")
			.pluck()
			.get(name) as string | undefined;
	}

	/**
	 * Adds the messages stored before the search index existed to it, a step
	 * at a time between other work, so the server is usable meanwhile. Picks
	 * up where it left off after a restart. Search reads every message (as it
	 * always did) until the index is complete.
	 */
	private startSearchIndexBuild() {
		if (!this.searchIndexEnabled || !this.hasSearchIndexTable) {
			this.searchIndexReady = false;
			return;
		}

		if (this.backfill) {
			return;
		}

		const next = this.option("fts_backfill_next");
		const end = this.option("fts_backfill_end");

		if (next === undefined || end === undefined) {
			this.searchIndexReady = true;
			return;
		}

		this.searchIndexReady = false;
		this.backfill = {
			timer: null,
			rows: 2000,
			first: Number(next),
			end: Number(end),
			started: Date.now(),
			lastLog: Date.now(),
		};

		// A larger page cache keeps the index's pages in memory between steps
		// instead of re-reading them, which is most of the cost on slow disks.
		// 64 MiB, back to the default once the index is complete.
		this.database.pragma("cache_size = -65536");

		log.info(
			this.finishing
				? `Building the search index for ${this.userName}`
				: `Building the search index for ${this.userName} in the background, search is slower until it's done`
		);
		this.scheduleSearchIndexStep();
	}

	private scheduleSearchIndexStep() {
		if (!this.backfill) {
			return;
		}

		// A few ms in between, so that a busy server isn't starved; longer
		// while someone searches
		const wait = Math.max(5, this.searchingUntil - Date.now());

		this.backfill.timer = setTimeout(() => {
			try {
				if (Date.now() < this.searchingUntil) {
					this.scheduleSearchIndexStep();
				} else if (this.backfill && !this.buildSearchIndexStep()) {
					this.scheduleSearchIndexStep();
				}
			} catch (err) {
				log.error(
					`Building the search index for ${this.userName} failed, search stays slow:`,
					String(err)
				);
				this.backfill = null;
			}
		}, wait);
	}

	/**
	 * Indexes the next batch of messages. Returns true once the index is
	 * complete.
	 */
	buildSearchIndexStep(): boolean {
		const b = this.backfill;

		if (!b) {
			return true;
		}

		const started = Date.now();
		const next = Number(this.option("fts_backfill_next"));
		const rows = this.database
			.prepare(
				"SELECT id, json_extract(msg, '$.text') AS text FROM messages WHERE id >= ? AND id <= ? AND type = 'message' AND json_type(msg, '$.text') = 'text' ORDER BY id LIMIT ?"
			)
			.all(next, b.end, b.rows) as {id: number; text: string}[];
		const finished = rows.length < b.rows;

		this.database.transaction(() => {
			for (const row of rows) {
				this.ftsInsertStmt!.run(row.id, row.text);
			}

			if (finished) {
				this.database.exec(
					"DELETE FROM options WHERE name IN ('fts_backfill_next', 'fts_backfill_end')"
				);
			} else {
				this.database
					.prepare("UPDATE options SET value = ? WHERE name = 'fts_backfill_next'")
					.run(String(rows[rows.length - 1].id + 1));
			}
		})();

		if (finished) {
			this.searchIndexReady = true;
			this.backfill = null;
			this.database.pragma("cache_size = -2000");
			log.info(
				`Search index for ${this.userName} is complete (took ${((Date.now() - b.started) / 1000).toFixed(0)}s)`
			);
			return true;
		}

		// Aim each step at ftsBackfillStepMs, unless nothing else is waiting
		if (!this.finishing) {
			const took = Math.max(1, Date.now() - started);
			b.rows = Math.min(
				50000,
				Math.max(200, Math.round((b.rows * ftsBackfillStepMs) / took))
			);
		}

		if (Date.now() - b.lastLog > 30000) {
			b.lastLog = Date.now();
			const at = rows[rows.length - 1].id;
			const percent = b.end > b.first ? ((at - b.first) / (b.end - b.first)) * 100 : 100;
			log.info(`Search index for ${this.userName}: ${percent.toFixed(0)}%`);
		}

		return false;
	}

	/**
	 * Finishes the search index build in one go, for the command line and
	 * tests. Resolves at once if the index is complete.
	 */
	async finishSearchIndex() {
		if (!this.searchIndexEnabled || !this.hasSearchIndexTable) {
			this.searchIndexReady = false;
			return;
		}

		this.finishing = true;
		this.startSearchIndexBuild();

		if (this.backfill?.timer) {
			clearTimeout(this.backfill.timer);
		}

		if (this.backfill) {
			// Checkpointing between 50k-row steps keeps WAL bounded without extra FTS5 segment merges
			this.backfill.rows = 50000;
		}

		try {
			while (!this.buildSearchIndexStep()) {
				this.checkpointWal();
				// Let anything else that's queued run between steps
				await new Promise((resolve) => setImmediate(resolve));
			}

			this.checkpointWal();
		} finally {
			this.finishing = false;
		}
	}

	// The storage thread passes the folder, as it doesn't load the config
	async enable(logsPath = Config.getUserLogsPath()) {
		const sqlitePath = path.join(logsPath, `${this.userName}.sqlite3`);

		try {
			await fs.mkdir(logsPath, {recursive: true});
		} catch (e) {
			throw Helper.catch_to_error("Unable to create logs directory", e);
		}

		try {
			await this._enable(sqlitePath);
		} finally {
			this.initDone.resolve(); // unblock the instance methods
		}
	}

	/**
	 * Opens the user's existing database as it is, without migrating it
	 * forward, for `thelounge storage downgrade`. Only the migration helpers
	 * and close() may be used afterwards: no messages can be stored.
	 */
	async open_without_migrating() {
		const sqlitePath = path.join(Config.getUserLogsPath(), `${this.userName}.sqlite3`);

		try {
			this.database = new Database(sqlitePath, {fileMustExist: true});
			addSearchFunctions(this.database);
			await this.run_pragmas();
		} finally {
			this.initDone.resolve();
		}

		// So that close() closes it again
		this.isEnabled = true;
	}

	async setup_new_db() {
		for (const stmt of schema) {
			if (!this.searchIndexEnabled && (stmt === ftsTable || stmt === ftsDeleteTrigger)) {
				continue;
			}

			await this.serialize_run(stmt);
		}

		await this.serialize_run(
			"INSERT INTO options (name, value) VALUES ('schema_version', ?)",
			currentSchemaVersion.toString()
		);
	}

	async current_version(): Promise<number> {
		const have_options = await this.serialize_get(
			"select 1 from sqlite_master where type = 'table' and name = 'options'"
		);

		if (!have_options) {
			return 0;
		}

		const version = await this.serialize_get(
			"SELECT value FROM options WHERE name = 'schema_version'"
		);

		if (version === undefined) {
			// technically shouldn't happen, means something created a schema but didn't populate it
			// we'll try our best to recover
			return 0;
		}

		const storedSchemaVersion = parseInt(
			(version as Record<string, unknown>).value as string,
			10
		);
		return storedSchemaVersion;
	}

	async update_version_in_db(version: number = currentSchemaVersion) {
		return this.serialize_run(
			"UPDATE options SET value = ? WHERE name = 'schema_version'",
			version.toString()
		);
	}

	async _run_migrations(dbVersion: number) {
		log.info(
			`sqlite messages schema version for ${this.userName} is out of date (${dbVersion} < ${currentSchemaVersion}). Running migrations, this can take a while on a large history.`
		);

		const to_execute = necessaryMigrations(dbVersion);
		// Only informational, it must not stop the migration
		await this.logMigrationSpace(to_execute).catch((e) =>
			log.debug(`could not check migration space for ${this.userName}: ${String(e)}`)
		);

		let completedAny = false;
		let lastRecordedVersion = dbVersion;

		for (const migration of to_execute) {
			await this.serialize_run("BEGIN EXCLUSIVE TRANSACTION");

			try {
				for (const stmt of migration.stmts) {
					applyMigrationStep(this.database, stmt);
				}

				await this.update_version_in_db(migration.version);

				// The migrations table is added in 1679743888000; record applied
				// rollbacks once it exists so partial progress stays valid
				if (migration.version >= 1679743888000) {
					const toRecord = rollbacks.filter(
						(r) => r.version > lastRecordedVersion && r.version <= migration.version
					);
					await this.insert_rollbacks(toRecord);
					lastRecordedVersion = migration.version;
				}
			} catch (err) {
				await this.rollbackIfActive();
				this.migrationPartial = completedAny;

				// Says which migration it was, keeping SQLite's error code
				if (err instanceof Error) {
					err.message = `migration ${migration.version}: ${err.message}`;
				}

				throw err;
			}

			await this.serialize_run("COMMIT");
			completedAny = true;
			// Truncate WAL and let the next migration reuse freed pages
			this.checkpointWal();
		}
	}

	// Logs how much disk space the migrations need, and warns when that is
	// more than there is. Sampling takes a moment, counting the rows a few
	// seconds on a very large history.
	async logMigrationSpace(pending: Migration[]) {
		const space: MigrationSpace = estimateMigrationSpace(this.database, pending, {
			wal: this.journalMode === "wal",
		});

		if (!space.dataBytes) {
			return;
		}

		if (this.dbPath && this.dbPath !== ":memory:") {
			space.dataDir = path.dirname(this.dbPath);
			space.dataFree = await freeBytes(space.dataDir);
		}

		space.tempDir = await sqliteTempDir();
		space.tempFree = await freeBytes(space.tempDir);
		this.migrationSpace = space;

		// Both on one filesystem need room for both
		const sameDisk =
			space.dataDir &&
			space.tempDir &&
			(await fs.stat(space.dataDir)).dev === (await fs.stat(space.tempDir)).dev;
		const short = sameDisk
			? space.dataFree !== undefined && space.dataFree < space.dataBytes + space.tempBytes
			: (space.dataFree !== undefined && space.dataFree < space.dataBytes) ||
				(space.tempFree !== undefined && space.tempFree < space.tempBytes);

		const message = `Migrating ${this.userName} needs ${describeMigrationSpace(space)}`;

		if (short) {
			log.warn(`${message}. That is more than there is, it will likely fail.`);
		} else {
			log.info(message);
		}
	}

	// On some errors (out of memory, I/O errors, sometimes a full disk)
	// SQLite has already rolled the transaction back. ROLLBACK would then fail with "no
	// transaction is active" and hide the error that caused it.
	async rollbackIfActive() {
		if (this.database.inTransaction) {
			await this.serialize_run("ROLLBACK");
		}
	}

	async run_pragmas() {
		await this.serialize_run("PRAGMA foreign_keys = ON;");

		// better-sqlite3 is synchronous, so every commit blocks the event loop
		// for as long as the fsyncs take. With the default rollback journal
		// that is two or more fsyncs per batch flush; WAL with NORMAL needs
		// none on commit and stays consistent across crashes (at worst the
		// last few commits are lost on power failure).
		//
		// Offline migrations (`thelounge storage migrate`) use DELETE mode so
		// new indexes are written straight into the database file instead of
		// through the WAL file first. NORMAL is only crash-safe with WAL, so
		// the rollback journal gets FULL.
		const targetMode = this.offlineMigration ? "DELETE" : "WAL";
		this.journalMode = String(
			this.database.pragma(`journal_mode = ${targetMode}`, {simple: true})
		).toLowerCase();
		this.database.pragma(`synchronous = ${this.journalMode === "wal" ? "NORMAL" : "FULL"}`);
	}

	restoreJournalMode() {
		if (!this.isEnabled || !this.database?.open) {
			return;
		}

		this.journalMode = String(
			this.database.pragma("journal_mode = WAL", {simple: true})
		).toLowerCase();
		this.database.pragma(`synchronous = ${this.journalMode === "wal" ? "NORMAL" : "FULL"}`);
	}

	private checkpointWal() {
		if (this.journalMode === "wal") {
			this.database.pragma("wal_checkpoint(TRUNCATE)");
		}
	}

	async run_migrations() {
		const version = await this.current_version();

		if (version > currentSchemaVersion) {
			throw new Error(
				`sqlite messages schema version is higher than expected (${version} > ${currentSchemaVersion}). Is The Lounge out of date?`
			);
		} else if (version === currentSchemaVersion) {
			return; // nothing to do
		}

		const started = Date.now();

		if (version === 0) {
			await this.serialize_run("BEGIN EXCLUSIVE TRANSACTION");

			try {
				await this.setup_new_db();
				await this.insert_rollback_since(version);
			} catch (err) {
				await this.rollbackIfActive();
				throw err;
			}

			await this.serialize_run("COMMIT");
		} else {
			await this._run_migrations(version);
		}

		this.hasSearchIndexTable = this.searchIndexTableExists();

		// On an open store, start indexing what the migration left to index.
		// _enable() does it once it has prepared its statements.
		if (this.ftsInsertStmt) {
			this.startSearchIndexBuild();
		}

		// No VACUUM here: it rewrites the whole file, which on a large history
		// takes as long as the migration itself and needs that much free disk
		// space again, while none of the migrations free up space worth
		// reclaiming. `thelounge storage vacuum` does it on demand.
		if (version !== 0) {
			log.info(
				`sqlite migrations for ${this.userName} finished in ${((Date.now() - started) / 1000).toFixed(1)}s`
			);
		}
	}

	// helper method that vacuums the db, meant to be used by migration related cli commands
	async vacuum() {
		await this.serialize_run("VACUUM");
		// The write-ahead log keeps the size it grew to; give that back too
		this.database.pragma("wal_checkpoint(TRUNCATE)");
	}

	async close() {
		if (!this.isEnabled) {
			return;
		}

		const errors: unknown[] = [];

		// The handles and timers are released even if the last batch fails
		try {
			await this.flushBatch(true);
		} catch (err: unknown) {
			errors.push(err);
		}

		// Clear batch timer
		if (this.batchTimer) {
			clearTimeout(this.batchTimer);
			this.batchTimer = null;
		}

		// The search index build continues from here on the next start
		if (this.backfill?.timer) {
			clearTimeout(this.backfill.timer);
		}

		this.backfill = null;

		// So do cleared channels still being deleted
		if (this.clearTimer) {
			clearTimeout(this.clearTimer);
			this.clearTimer = null;
		}

		this.isEnabled = false;

		try {
			this.database.close();
		} catch (err: unknown) {
			errors.push(
				new Error(
					`Failed to close sqlite database: ${err instanceof Error ? err.message : String(err)}`
				)
			);
		}

		if (errors.length === 1) {
			throw errors[0];
		}

		// Report both, a failed close must not hide the messages that were lost
		if (errors.length) {
			throw new AggregateError(errors, errors.map(String).join("; "));
		}
	}

	/**
	 * Flush batched messages to database using a transaction. While a retry
	 * is scheduled only a forced flush tries again; others throw its error.
	 */
	private async flushBatch(force = false): Promise<void> {
		if (this.batchQueue.length === 0) {
			return Promise.resolve();
		}

		if (!this.insertStmt) {
			log.error("Cannot flush batch: insert statement not prepared");
			return Promise.resolve();
		}

		if (!force && this.batchError && this.batchTimer) {
			throw this.batchError;
		}

		if (this.batchTimer) {
			clearTimeout(this.batchTimer);
			this.batchTimer = null;
		}

		try {
			// Use transaction for batch insert (much faster than individual inserts)
			const transaction = this.database.transaction((msgs: StoredRow[]) => {
				for (const msg of msgs) {
					const inserted = this.insertStmt!.run(
						msg.network,
						msg.channel,
						msg.time,
						msg.type,
						msg.msg,
						msg.msgid
					);

					// Same transaction, so the index can't get ahead of or
					// fall behind the messages table. Nothing to index for
					// a message that was already stored.
					if (
						inserted.changes > 0 &&
						msg.searchText !== null &&
						this.hasSearchIndexTable &&
						this.ftsInsertStmt
					) {
						this.ftsInsertStmt.run(inserted.lastInsertRowid, msg.searchText);
					}
				}
			});

			transaction(this.batchQueue);
		} catch (err) {
			this.batchError = err instanceof Error ? err : new Error(String(err));
			log.error(
				`Failed to flush message batch for ${this.userName}: ${this.batchError.message}`
			);
			this.failedFlushes = Math.min(this.failedFlushes + 1, 6);

			if (this.failedFlushes >= 2 && this.writeStatus !== "dropped") {
				this.setWriteStatus("retrying");
			}

			// Also after a forced attempt, which cleared the pending retry
			this.scheduleBatchFlush(
				Math.min(this.batchTimeout * 2 ** (this.failedFlushes - 1), 30_000)
			);

			throw this.batchError;
		}

		this.batchQueue.length = 0;
		this.batchBytes = 0;
		this.failedFlushes = 0;
		this.batchError = null;

		if (this.writeStatus === "retrying") {
			this.setWriteStatus(null);
		}
	}

	/**
	 * Before a read. While writes fail, reads what is already stored instead
	 * of failing; the queued rows show up once the retry writes them.
	 */
	private async flushBeforeRead(): Promise<void> {
		try {
			await this.flushBatch();
		} catch {
			// flushBatch logged the failure and scheduled a retry
		}
	}

	private setWriteStatus(status: StorageWriteStatus) {
		if (this.writeStatus !== status) {
			this.writeStatus = status;
			this.onWriteStatus?.(status);
		}
	}

	/**
	 * Schedule a batch flush
	 */
	private scheduleBatchFlush(delay = this.batchTimeout): void {
		if (this.batchTimer) {
			return; // Timer already scheduled
		}

		this.batchTimer = setTimeout(() => {
			this.batchTimer = null;
			// flushBatch logs the failure and schedules another attempt.
			void this.flushBatch().catch(() => undefined);
		}, delay);
	}

	async fetch_rollbacks(since_version: number) {
		const res = await this.serialize_fetchall(
			`select version, rollback_forbidden, statement
            from rollback_steps
            join migrations on migrations.id=rollback_steps.migration_id
            where version > ?
            order by version desc, step asc, rollback_steps.id asc`,
			since_version
		);
		const result: Rollback[] = [];

		// convert to Rollback[]
		// requires ordering in the sql statement
		for (const raw of res) {
			const last = result.at(-1);

			const r = raw as Record<string, unknown>;

			if (!last || r.version !== last.version) {
				result.push({
					version: r.version as number,
					rollback_forbidden: Boolean(r.rollback_forbidden),
					stmts: [r.statement as string],
				});
			} else {
				last.stmts.push(r.statement as string);
			}
		}

		return result;
	}

	// Despite the name, removes the migrations *newer* than `version`, i.e. the
	// ones that were just rolled back, together with their rollback steps
	async delete_migrations_older_than(version: number) {
		// ON DELETE CASCADE only fires with foreign_keys on, which isn't the
		// case here, so the steps are removed explicitly
		await this.serialize_run(
			"delete from rollback_steps where migration_id in (select id from migrations where version > ?)",
			version
		);
		return this.serialize_run("delete from migrations where migrations.version > ?", version);
	}

	async _downgrade_to(version: number) {
		const dbVersion = await this.current_version();

		if (dbVersion <= version) {
			return version;
		}

		// For every version this build knows, its own rollback is used rather
		// than the steps stored in the database: those were written by
		// whichever build ran the migration and can be out of date, and a
		// migration added later in between (stock 4.5's 1780272000000) has none
		// stored at all in databases upgraded before it existed. The stored
		// steps are still what undoes versions only a newer build knows.
		const byVersion = new Map<number, Rollback>();

		for (const stored of await this.fetch_rollbacks(version)) {
			byVersion.set(stored.version, stored);
		}

		for (const own of rollbacks) {
			if (own.version > version && own.version <= dbVersion) {
				byVersion.set(own.version, own);
			}
		}

		const _rollbacks = [...byVersion.values()].sort((a, b) => b.version - a.version);

		const forbidden = _rollbacks.find((item) => item.rollback_forbidden);

		if (forbidden) {
			throw Error(`can't downgrade past ${forbidden.version}`);
		}

		for (const rollback of _rollbacks) {
			for (const stmt of rollback.stmts) {
				await this.serialize_run(stmt);
			}
		}

		await this.delete_migrations_older_than(version);

		// Record any migration up to `version` the database has no row for, so
		// it looks like that build left it. Databases this fork upgraded before
		// it took over stock 4.5's 1780272000000 are missing that one.
		const recorded = new Set(
			(await this.serialize_fetchall("select version from migrations")).map(
				(row) => (row as Record<string, unknown>).version as number
			)
		);
		await this.insert_rollbacks(
			rollbacks.filter((r) => r.version <= version && !recorded.has(r.version))
		);

		// The schema is now the one of `version`, which is what an older build
		// checks before it agrees to open the database
		await this.update_version_in_db(version);

		return version;
	}

	async downgrade_to(version: number) {
		if (!migrations.some((m) => m.version === version)) {
			throw Error(`${version} is not a valid version to downgrade to`);
		}

		const dbVersion = await this.current_version();

		if (version > dbVersion) {
			throw Error(`the database is at ${dbVersion}, which is already older than ${version}`);
		}

		// Store what's waiting under the schema it was written for
		await this.flushBatch(true);

		// A background search index build would carry on into tables that
		// are about to go away
		if (this.backfill?.timer) {
			clearTimeout(this.backfill.timer);
		}

		this.backfill = null;

		await this.serialize_run("BEGIN EXCLUSIVE TRANSACTION");

		let new_version: number;

		try {
			new_version = await this._downgrade_to(version);
		} catch (err) {
			await this.rollbackIfActive();
			throw err;
		}

		await this.serialize_run("COMMIT");

		// Older schemas have no search index; search reads every message
		this.hasSearchIndexTable = this.searchIndexTableExists();
		this.searchIndexReady =
			this.searchIndexEnabled &&
			this.hasSearchIndexTable &&
			this.option("fts_backfill_next") === undefined;

		return new_version;
	}

	async downgrade() {
		const res = await this.downgrade_to(currentSchemaVersion);
		return res;
	}

	async insert_rollback_since(version: number) {
		await this.insert_rollbacks(newRollbacks(version));
	}

	// Records migrations as applied, with the steps that undo them
	async insert_rollbacks(missing: Rollback[]) {
		for (const rollback of missing) {
			const migration = await this.serialize_get(
				`insert into migrations
                (version, rollback_forbidden)
                values (?, ?)
                returning id`,
				rollback.version,
				rollback.rollback_forbidden ? 1 : 0
			);

			let step = 0;

			for (const stmt of rollback.stmts) {
				await this.serialize_run(
					`insert into rollback_steps
                    (migration_id, step, statement)
                    values (?, ?, ?)`,
					(migration as Record<string, unknown>).id,
					step,
					stmt
				);
				step++;
			}
		}
	}

	async index(network: Network, channel: Chan, msg: Msg) {
		return this.indexRow(toStoredRow(network.uuid, channel.name, msg));
	}

	/**
	 * Stores a message already turned into its row by toStoredRow(), which is
	 * how the storage thread gets them.
	 */
	async indexRow(row: StoredRow) {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return;
		}

		const bytes = storedRowBytes(row);

		// Keep the oldest pending messages when an outage outlasts the buffer.
		if (this.batchQueue.length >= 1_024 || this.batchBytes + bytes > 8 * 1024 * 1024) {
			if (this.writeStatus !== "dropped") {
				log.error(
					`Message storage buffer full for ${this.userName}; some messages will not be saved`
				);
				this.setWriteStatus("dropped");
			}

			return;
		}

		this.batchQueue.push(row);
		this.batchBytes += bytes;

		if (this.batchError) {
			return;
		}

		// Flush batch if it reaches the size limit
		if (this.batchQueue.length >= this.batchSize) {
			await this.flushBatch();
		} else {
			// Schedule flush after timeout
			this.scheduleBatchFlush();
		}
	}

	async deleteChannel(network: Pick<Network, "uuid">, channel: Pick<Channel, "name">) {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return;
		}

		// Queued rows are part of the history being cleared
		await this.flushBatch(true);

		const upto = this.database.prepare("SELECT max(id) FROM messages").pluck().get() as
			number | null;

		if (upto === null) {
			return;
		}

		const clear = {network: network.uuid, channel: channel.name.toLowerCase(), upto};

		// Recorded before anything is deleted: from here on reads leave these
		// rows out, also after a restart half way through
		this.clears.set(clearKey(clear.network, clear.channel), clear);
		this.saveHistoryClears();

		// Most channels are gone after this first step. The rest, and tidying
		// up the index, carries on in the background, or already does for an
		// earlier clear.
		if (!this.clearTimer) {
			this.runClearSteps();
		}
	}

	/**
	 * Does the next piece of clearing history: deletes a batch of rows of a
	 * cleared channel or, once none are left, merges a little of the search
	 * index. Returns true once there is nothing left to do.
	 */
	clearHistoryStep(): boolean {
		if (!this.clearsPending) {
			return true;
		}

		const next = this.clears.entries().next();

		if (next.done) {
			// Tidied up once the cleaner is through, which starts it again
			return this.cleanerBehind || this.tidySearchIndexStep();
		}

		const [key, clear] = next.value;

		// Each deleted row goes on a list in the index, which is rewritten
		// whenever it doubles, and pays for merging some of the index. That
		// merging made steps take seconds on a big history, most of all with
		// 'deletemerge' at its default, which rewrites whole parts of the
		// index once a tenth of their rows are deleted. It is off while
		// deleting; tidySearchIndexStep() does it afterwards, in small steps.
		if (this.hasSearchIndexTable && !this.ftsMergeOff) {
			this.setFtsMerging(false);
		}

		const started = Date.now();
		const deleted = this.database
			.prepare(
				"DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE network = ? AND channel = ? AND id <= ? LIMIT ?)"
			)
			.run(clear.network, clear.channel, clear.upto, this.clearRows).changes;

		if (deleted < this.clearRows) {
			this.clears.delete(key);
			this.saveHistoryClears();
		}

		// Aim the next step at clearStepMs, growing at most twofold at a time
		const took = Math.max(1, Date.now() - started);
		this.clearRows = Math.min(
			this.clearRows * 2,
			50000,
			Math.max(100, Math.round((this.clearRows * clearStepMs) / took))
		);

		return false;
	}

	/**
	 * Merges a few pages of the search index, which drops the rows deleted
	 * from it. Left to the deletes that come later, it made each storage
	 * cleaner pass take seconds until all of it was done, as every deleted
	 * row pays for some merging. Returns true once nothing is left to merge.
	 */
	private tidySearchIndexStep(): boolean {
		if (!this.hasSearchIndexTable) {
			this.clearsPending = false;
			this.ftsMergeOff = false;
			this.database.prepare("DELETE FROM options WHERE name = 'history_clears'").run();
			return true;
		}

		if (this.ftsMergeOff) {
			this.setFtsMerging(true);
		}

		const totalChanges = this.database.prepare("SELECT total_changes()").pluck();
		const before = totalChanges.get() as number;
		const started = Date.now();
		this.database
			.prepare("INSERT INTO messages_fts(messages_fts, rank) VALUES('merge', ?)")
			.run(BigInt(this.tidyPages));

		// Fewer than two changes is how SQLite tells there was nothing to merge
		if ((totalChanges.get() as number) - before >= 2) {
			const took = Math.max(1, Date.now() - started);
			this.tidyPages = Math.min(
				this.tidyPages * 2,
				5000,
				Math.max(16, Math.round((this.tidyPages * clearStepMs) / took))
			);
			return false;
		}

		this.clearsPending = false;
		this.database.prepare("DELETE FROM options WHERE name = 'history_clears'").run();
		return true;
	}

	/**
	 * Does everything clearing history has left in one go, for tests.
	 * Resolves at once if there is nothing.
	 */
	async finishClearingHistory() {
		if (this.clearTimer) {
			clearTimeout(this.clearTimer);
			this.clearTimer = null;
		}

		while (!this.clearHistoryStep()) {
			await new Promise((resolve) => setImmediate(resolve));
		}
	}

	private runClearSteps() {
		this.clearTimer = null;

		try {
			if (!this.clearHistoryStep()) {
				// A few ms in between, so that a busy server isn't starved
				this.clearTimer = setTimeout(() => this.runClearSteps(), 5);
			}
		} catch (err) {
			// The rows stay hidden, the next start carries on
			log.error(`Clearing history for ${this.userName} failed:`, String(err));
		}
	}

	// Turns the index's own merging after writes and deletes off or back on
	private setFtsMerging(on: boolean) {
		if (!this.hasSearchIndexTable) {
			return;
		}

		const set = this.database.prepare(
			"INSERT INTO messages_fts(messages_fts, rank) VALUES(?, ?)"
		);

		// As BigInts, the index refuses numbers bound as floats
		set.run("automerge", BigInt(on ? ftsDefaultAutomerge : 0));
		set.run("deletemerge", BigInt(on ? ftsDefaultDeleteMerge : 0));
		this.ftsMergeOff = !on;
	}

	// The saved list stays, empty, until the index is tidied up as well
	private loadHistoryClears() {
		this.clears.clear();
		const saved = this.option("history_clears");

		if (saved === undefined) {
			return;
		}

		this.clearsPending = true;
		// May have been left off, for the cleaner too: tidying turns it on
		this.ftsMergeOff = true;

		try {
			for (const clear of JSON.parse(saved) as HistoryClear[]) {
				this.clears.set(clearKey(clear.network, clear.channel), clear);
			}
		} catch (err) {
			log.error(
				`Unreadable list of cleared channels for ${this.userName}, their history may show again:`,
				String(err)
			);
		}

		this.clearTimer = setTimeout(() => this.runClearSteps(), 5);
	}

	private saveHistoryClears() {
		this.clearsPending = true;
		this.database
			.prepare("INSERT OR REPLACE INTO options (name, value) VALUES ('history_clears', ?)")
			.run(JSON.stringify(Array.from(this.clears.values())));
	}

	/**
	 * Leaves out the rows of a cleared channel that are still to be deleted,
	 * for a query of that channel's rows: what to read from, a condition on
	 * `id` and its parameters. Plain `messages` when nothing is waiting.
	 */
	private hideCleared(
		network: string,
		channel: string
	): {table: string; sql: string; params: number[]} {
		const clear = this.clears.get(clearKey(network, channel.toLowerCase()));

		if (!clear) {
			return {table: "messages", sql: "", params: []};
		}

		// What is left of the channel is what was stored since the clear, so
		// look rows up by id: through the channel's index the query would
		// step over every hidden row (85ms for 1.3M of them)
		return {table: "messages NOT INDEXED", sql: " AND id > ?", params: [clear.upto]};
	}

	async getMessages(
		network: Network,
		channel: Channel,
		ensureIdAbove: (maxId: number) => void,
		limit = historyLimit(Config.values.maxHistory)
	): Promise<Message[]> {
		const messages = await this.getChannelHistory(network.uuid, channel.name, limit);

		// Ensure client.idMsg is higher than any loaded message ID
		ensureIdAbove(maxMessageId(messages));

		return messages;
	}

	/**
	 * The newest `limit` messages of a channel, oldest first. What
	 * getMessages() reads, for callers that work out the limit themselves.
	 */
	async getChannelHistory(
		networkUuid: string,
		channelName: string,
		limit: number
	): Promise<Message[]> {
		await this.initDone.promise;

		if (!this.isEnabled || limit === 0) {
			return [];
		}

		// Flush any pending batched writes before reading
		await this.flushBeforeRead();

		const hidden = this.hideCleared(networkUuid, channelName);

		// Select id from SQLite to use as the canonical message ID
		const rows = await this.serialize_fetchall(
			`SELECT id, msg, type, time, msgid FROM ${hidden.table} WHERE network = ? AND channel = ?${hidden.sql} ORDER BY time DESC, id DESC LIMIT ?`,
			networkUuid,
			channelName.toLowerCase(),
			...hidden.params,
			limit
		);

		return rows.reverse().map(rowToMessage);
	}

	/**
	 * The stored message of a channel with this IRCv3 msgid, or null. For a
	 * reply whose parent is older than the history in memory.
	 */
	async getMessageByMsgid(
		networkUuid: string,
		channelName: string,
		msgid: string
	): Promise<Message | null> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return null;
		}

		await this.flushBeforeRead();

		// Through msgidIndex. A cleared channel hides its rows up to the clear,
		// checked on the one row found rather than with hideCleared's table.
		const clear = this.clears.get(clearKey(networkUuid, channelName.toLowerCase()));
		const rows = await this.serialize_fetchall(
			`SELECT id, msg, type, time, msgid FROM messages INDEXED BY msgid_unique WHERE network = ? AND channel = ? AND msgid = ?${clear ? " AND id > ?" : ""}`,
			networkUuid,
			channelName.toLowerCase(),
			msgid,
			...(clear ? [clear.upto] : [])
		);

		return rows.length ? rowToMessage(rows[0]) : null;
	}

	/**
	 * Adds or removes a reaction on the stored message with this msgid, in
	 * the msg JSON. Returns the message's reactions after, or null when there
	 * is no such message or nothing changed. Read and written in one go, so
	 * reactions arriving together don't overwrite each other.
	 */
	async applyReaction(
		networkUuid: string,
		channelName: string,
		msgid: string,
		reaction: string,
		nick: string,
		remove: boolean
	): Promise<Reactions | null> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return null;
		}

		await this.flushBeforeRead();

		const channel = channelName.toLowerCase();
		const clear = this.clears.get(clearKey(networkUuid, channel));
		const row = this.database
			.prepare(
				`SELECT id, json_extract(msg, '$.reactions') AS reactions FROM messages INDEXED BY msgid_unique WHERE network = ? AND channel = ? AND msgid = ?${clear ? " AND id > ?" : ""}`
			)
			.get(networkUuid, channel, msgid, ...(clear ? [clear.upto] : [])) as
			{id: number; reactions: string | null} | undefined;

		if (!row) {
			return null;
		}

		let current: Reactions | undefined;

		try {
			current = row.reactions ? (JSON.parse(row.reactions) as Reactions) : undefined;
		} catch {
			current = undefined;
		}

		const next = applyReaction(current, reaction, nick, remove);

		if (!next) {
			return null;
		}

		if (Object.keys(next).length) {
			this.database
				.prepare(
					"UPDATE messages SET msg = json_set(msg, '$.reactions', json(?)) WHERE id = ?"
				)
				.run(JSON.stringify(next), row.id);
		} else {
			this.database
				.prepare("UPDATE messages SET msg = json_remove(msg, '$.reactions') WHERE id = ?")
				.run(row.id);
		}

		return next;
	}

	/**
	 * A page of results the old way, all at once, oldest first: the newest
	 * page for offset 0, then older ones. Built from searchBatch(), which is
	 * what the server uses.
	 */
	async search(query: SearchQuery): Promise<SearchResponse> {
		const found: Message[] = [];
		let cursor: SearchCursor | null = null;

		do {
			const batch = await this.searchBatch({
				searchTerm: query.searchTerm,
				networkUuid: query.networkUuid,
				channelName: query.channelName,
				cursor,
				rows: 1000,
			});
			found.push(...batch.results);
			cursor = batch.cursor;
		} while (cursor && found.length < query.offset + searchPageSize);

		const page = sortNewestFirst(found).slice(query.offset, query.offset + searchPageSize);

		return {...query, results: page.reverse()};
	}

	/**
	 * One step of a search, newest first: looks at up to `rows` index hits
	 * (or messages, when the index can't help) below the cursor, and returns
	 * the ones that match with the cursor to go on from. Results come in id
	 * order, not quite time order: see SearchResultsChunk.
	 *
	 * Kept short on purpose, so the storage thread can do other work in
	 * between and a search can stop as soon as it has a page.
	 */
	async searchBatch(query: SearchBatchQuery): Promise<{
		results: Message[];
		cursor: SearchCursor | null;
		// Index hits or messages looked at
		examined: number;
	}> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			// this should never be hit as messageProvider is checked in client.search()
			throw new Error(
				"search called but sqlite provider not enabled. This is a programming error"
			);
		}

		// Flush any pending batched writes before searching
		if (!query.cursor) {
			await this.flushBeforeRead();
		}

		const filter = this.searchFilter(query);
		// The next batch of this search comes soon; the index build can wait
		this.searchingUntil = Date.now() + 250;
		const rows = Math.max(1, Math.floor(query.rows));
		const columns = "m.id, m.msg, m.type, m.time, m.msgid, m.network, m.channel";
		const fetch = (ids: number[]) =>
			this.database
				.prepare(
					`SELECT ${columns} FROM json_each(?) c CROSS JOIN messages m ON m.id = c.value WHERE ${filter.where}`
				)
				.all(JSON.stringify(ids), ...filter.params);

		// A search keeps the way it started: the index may complete meanwhile,
		// and a lookup cursor means nothing to a scan
		const plan =
			query.cursor === null
				? this.searchPlan(filter.match, filter.nick)
				: query.cursor.kind === "lookup"
					? {match: filter.match}
					: {match: null};

		if (plan.match !== null) {
			const beforeId = query.cursor?.kind === "lookup" ? query.cursor.beforeId : newestCursor;
			const ids = this.database
				.prepare(
					"SELECT rowid FROM messages_fts WHERE messages_fts MATCH ? AND rowid < ? ORDER BY rowid DESC LIMIT ?"
				)
				.pluck()
				.all(plan.match, beforeId, rows) as number[];
			const found = ids.length ? fetch(ids) : [];

			return {
				results: found.map(rowToMessage),
				cursor: ids.length < rows ? null : {kind: "lookup", beforeId: ids[ids.length - 1]},
				examined: ids.length,
			};
		}

		// Walk the messages in scope newest first, on an index that has them
		// in that order. Named explicitly because the planner otherwise
		// prefers msg_type_idx and sorts every message there is. A from:
		// search walks only that nick's messages; the filter decides, so a
		// search goes on the same way it started.
		const before =
			query.cursor?.kind === "scan"
				? [query.cursor.beforeTime, query.cursor.beforeId]
				: [newestCursor, newestCursor];
		const scope = query.networkUuid && query.channelName;
		let walk: string;
		let scopeParams: unknown[];

		if (filter.nick !== null) {
			walk = `messages m INDEXED BY msg_from_nick_time WHERE m.type = 'message' AND ${nickExpr} = ? AND`;
			scopeParams = [filter.nick];
		} else if (scope) {
			walk =
				"messages m INDEXED BY network_channel_time WHERE m.network = ? AND m.channel = ? AND";
			scopeParams = [query.networkUuid, query.channelName.toLowerCase()];
		} else {
			walk = "messages m INDEXED BY time WHERE";
			scopeParams = [];
		}

		// The oldest row this batch looks at, from the index alone; none when
		// fewer than `rows` are left
		const edge = this.database
			.prepare(
				`SELECT m.time, m.id FROM ${walk} (m.time, m.id) < (?, ?) ORDER BY m.time DESC, m.id DESC LIMIT 1 OFFSET ?`
			)
			.get(...scopeParams, ...before, rows - 1) as {time: number; id: number} | undefined;

		// The matches between the cursor and the edge, in one pass. In no
		// particular order: the browser and search() sort them anyway, and
		// sorting here costs a full scan about a fifth of its time.
		const found = this.database
			.prepare(
				`SELECT ${columns} FROM ${walk} (m.time, m.id) < (?, ?)${edge ? " AND (m.time, m.id) >= (?, ?)" : ""} AND ${filter.where}`
			)
			.all(
				...scopeParams,
				...before,
				...(edge ? [edge.time, edge.id] : []),
				...filter.params
			);

		// Nothing older can match a dateafter: filter
		const exhausted = !edge || (filter.after !== null && edge.time < filter.after);
		const examined = edge
			? rows
			: (this.database
					.prepare(`SELECT count(*) FROM ${walk} (m.time, m.id) < (?, ?)`)
					.pluck()
					.get(...scopeParams, ...before) as number);

		return {
			results: found.map(rowToMessage),
			cursor:
				exhausted || !edge
					? null
					: {kind: "scan", beforeTime: edge.time, beforeId: edge.id},
			examined,
		};
	}

	/**
	 * What every result has to meet, read from the query (see
	 * shared/searchTerms.ts): its words, phrases, exclusions and filters.
	 * All ways of searching check this against the stored row, so they find
	 * exactly the same messages. Also the search index query for the words,
	 * and the from: nick.
	 */
	private searchFilter(
		query: Pick<SearchBatchQuery, "searchTerm" | "networkUuid" | "channelName">
	) {
		// A whole day from its start: "on:2026-11-01T00:00:00+01:00" is that
		// day where the searcher lives. The browser also sends when the next
		// day starts ("…/2026-11-02T00:00:00+00:00"), as a day the clocks
		// change on is 23 or 25 hours long.
		const readDay = (value: string) => {
			const [startText, endText] = value.split("/");
			const start = new Date(startText).getTime();
			const next = endText === undefined ? null : new Date(endText).getTime();
			return Number.isNaN(start) || (next !== null && !(next > start))
				? null
				: {start, end: next === null ? start + 24 * 60 * 60 * 1000 - 1 : next - 1};
		};

		const readDate = (value: string) => {
			const time = new Date(value).getTime();
			return Number.isNaN(time) ? null : time;
		};

		const terms = parseSearchTerms(query.searchTerm, (key, value) =>
			key === "on" ? readDay(value) !== null : readDate(value) !== null
		);

		let dateEndFilter = terms.dates.datebefore ? readDate(terms.dates.datebefore) : null;
		let dateStartFilter = terms.dates.dateafter ? readDate(terms.dates.dateafter) : null;
		const day = terms.dates.on ? readDay(terms.dates.on) : null;

		if (day) {
			dateStartFilter = Math.max(dateStartFilter ?? day.start, day.start);
			dateEndFilter = Math.min(dateEndFilter ?? day.end, day.end);
		}

		const textExpr = "json_extract(m.msg, '$.text')";
		// Using the '@' character to escape '%' and '_' in patterns.
		const like = (s: string) => `%${s.replace(/([%_@])/g, "@$1")}%`;
		// A word anywhere, or a phrase as whole words: LIKE first, which
		// also lets the index's hits through cheaply
		const textMatch = (t: SearchText) =>
			t.exact
				? {
						sql: `(${textExpr} LIKE ? ESCAPE '@' AND search_phrase(${textExpr}, ?))`,
						params: [like(t.text), t.text],
					}
				: {sql: `${textExpr} LIKE ? ESCAPE '@'`, params: [like(t.text)]};

		// A nick, exactly (ignoring case); quotes around it change nothing
		const nickMatch = (t: SearchText) => ({
			sql: `${nickExpr} = ?`,
			params: [t.text.toLowerCase()],
		});

		let where = "m.type = 'message'";
		const params: unknown[] = [];

		const add = (sql: string, values: unknown[] = []) => {
			where += ` AND ${sql}`;
			params.push(...values);
		};

		for (const t of terms.include) {
			const m = textMatch(t);
			add(m.sql, m.params);
		}

		for (const t of terms.exclude) {
			const m = textMatch(t);
			add(`NOT coalesce(${m.sql}, 0)`, m.params);
		}

		if (query.networkUuid) {
			add("m.network = ?", [query.networkUuid]);
		}

		if (query.channelName) {
			add("m.channel = ?", [query.channelName.toLowerCase()]);
		}

		if (terms.from) {
			const m = nickMatch(terms.from);
			add(m.sql, m.params);
		}

		for (const t of terms.notFrom) {
			const m = nickMatch(t);
			add(`NOT coalesce(${m.sql}, 0)`, m.params);
		}

		const link =
			`(${textExpr} LIKE '%http://%'` +
			` OR ${textExpr} LIKE '%https://%'` +
			` OR ${textExpr} LIKE '%www.%')`;

		if (terms.link) {
			add(link);
		}

		if (terms.noLink) {
			add(`NOT coalesce(${link}, 0)`);
		}

		if (dateEndFilter !== null) {
			add("m.time <= ?", [dateEndFilter]);
		}

		if (dateStartFilter !== null) {
			add("m.time >= ?", [dateStartFilter]);
		}

		// Cleared channels whose rows aren't all deleted yet
		for (const clear of this.clears.values()) {
			if (
				(!query.networkUuid || query.networkUuid === clear.network) &&
				(!query.channelName || query.channelName.toLowerCase() === clear.channel)
			) {
				add("NOT (m.network = ? AND m.channel = ? AND m.id <= ?)", [
					clear.network,
					clear.channel,
					clear.upto,
				]);
			}
		}

		return {
			match: trigramQuery(terms.include.map((t) => t.text)),
			where,
			params,
			after: dateStartFilter,
			nick: terms.from ? terms.from.text.toLowerCase() : null,
		};
	}

	/**
	 * The search index query for the words (`match`, from trigramQuery), or
	 * null when the index can't say where they are: until every message is
	 * in the index, it can't say where a word isn't.
	 */
	private searchPlan(terms: string | null, nick: string | null): {match: string | null} {
		const match = this.searchIndexReady ? terms : null;

		// With from: as well, whichever has fewer rows: the nick's messages
		// (walked by the scan) or the term's index hits. A common word with
		// a nick that said little went through most of the index (6.5s for
		// "the" on a 5M message history), a busy nick with a rare word the
		// other way round. Counted only up to a point, which is enough to
		// tell them apart and costs a few ms at most.
		if (match !== null && nick !== null) {
			const cap = 20000;
			const nickRows = this.database
				.prepare(
					`SELECT count(*) FROM (SELECT 1 FROM messages m INDEXED BY msg_from_nick_time WHERE m.type = 'message' AND ${nickExpr} = ? LIMIT ?)`
				)
				.pluck()
				.get(nick, cap) as number;
			const termRows = this.database
				.prepare(
					"SELECT count(*) FROM (SELECT 1 FROM messages_fts WHERE messages_fts MATCH ? LIMIT ?)"
				)
				.pluck()
				.get(match, cap) as number;

			if (nickRows <= termRows) {
				return {match: null};
			}
		}

		return {match};
	}

	async deleteMessages(req: DeletionRequest): Promise<number> {
		await this.initDone.promise;

		// Flush any pending batched writes before deleting
		await this.flushBatch(true);

		const {sql, params} = deletionQuery(req);
		const deleted = await this.serialize_run(sql, ...params);

		if (this.hasSearchIndexTable && req.limit > 0 && deleted === req.limit) {
			// More to come. Merging the index as rows go out made passes
			// take up to 3s on a big history; it is off until the backlog
			// is gone, and saved as pending so that a restart turns it back on.
			if (!this.cleanerBehind) {
				this.cleanerBehind = true;
				this.setFtsMerging(false);
				this.saveHistoryClears();
			}
		} else if (this.cleanerBehind) {
			this.cleanerBehind = false;

			if (!this.clearTimer) {
				this.runClearSteps();
			}
		}

		return deleted;
	}

	/**
	 * Highest message id this database knows about, looking at both the row id
	 * and the id stored in the message JSON. Ids are handed out by an in-memory
	 * counter that restarts with the server, so the counter has to be moved past
	 * this before any new message is created, otherwise new ids collide with
	 * stored ones once history is loaded lazily.
	 */
	async getMaxMessageId(): Promise<number> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return 0;
		}

		await this.flushBeforeRead();

		// Ids only grow over time, so the newest rows carry the highest ones
		const rows = await this.serialize_fetchall(
			"SELECT id, json_extract(msg, '$.id') AS msgId FROM messages ORDER BY id DESC LIMIT 100"
		);

		let maxId = 0;

		for (const row of rows) {
			const r = row as Record<string, unknown>;
			maxId = Math.max(maxId, r.id as number, typeof r.msgId === "number" ? r.msgId : 0);
		}

		return maxId;
	}

	/**
	 * Get messages at or before a specific timestamp, oldest first.
	 *
	 * With `inclusive` the rows sharing the anchor's exact millisecond are
	 * returned as well; callers drop the ones they already hold by id. Paging
	 * with a strict "<" would silently skip same-millisecond siblings of the
	 * anchor forever.
	 */
	async getMessagesBefore(
		networkUuid: string,
		channelName: string,
		beforeTime: number,
		limit: number,
		inclusive = false
	): Promise<Message[]> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return [];
		}

		// Flush any pending batched writes before reading
		await this.flushBeforeRead();

		const hidden = this.hideCleared(networkUuid, channelName);
		const rows = await this.serialize_fetchall(
			`SELECT id, msg, type, time, msgid FROM ${hidden.table} WHERE network = ? AND channel = ? AND time ${
				inclusive ? "<=" : "<"
			} ?${hidden.sql} ORDER BY time DESC, id DESC LIMIT ?`,
			networkUuid,
			channelName.toLowerCase(),
			beforeTime,
			...hidden.params,
			limit
		);

		return rows.reverse().map(rowToMessage);
	}

	async getHistoryPage(
		networkUuid: string,
		channelName: string,
		time: number,
		rowId: number | undefined,
		limit: number
	): Promise<{message: Message; cursor: HistoryCursor}[]> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return [];
		}

		await this.flushBeforeRead();

		const hidden = this.hideCleared(networkUuid, channelName);
		const predicate = rowId === undefined ? "time <= ?" : "(time, id) < (?, ?)";
		const boundary = rowId === undefined ? [time] : [time, rowId];
		const rows = await this.serialize_fetchall(
			`SELECT id, msg, type, time, msgid FROM ${hidden.table} WHERE network = ? AND channel = ? AND ${predicate}${hidden.sql} ORDER BY time DESC, id DESC LIMIT ?`,
			networkUuid,
			channelName.toLowerCase(),
			...boundary,
			...hidden.params,
			limit
		);

		return rows.map((row) => {
			const {id, time: rowTime} = row as {id: number; time: number};
			return {message: rowToMessage(row), cursor: {rowId: id, time: rowTime}};
		});
	}

	/**
	 * Get the messages around a specific timestamp, oldest first, for jumping
	 * to a point in history that isn't loaded. Also reports whether storage
	 * holds anything beyond either end of what is returned.
	 */
	async getMessagesAround(
		networkUuid: string,
		channelName: string,
		targetTime: number,
		limit: number = 200
	): Promise<{messages: Message[]; hasMoreBefore: boolean; hasMoreAfter: boolean}> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return {messages: [], hasMoreBefore: false, hasMoreAfter: false};
		}

		// Flush any pending batched writes before reading
		await this.flushBeforeRead();

		const halfLimit = Math.floor(limit / 2);
		const hidden = this.hideCleared(networkUuid, channelName);

		// One row more than needed on each side tells whether there is more
		const beforeRows = await this.serialize_fetchall(
			`SELECT id, msg, type, time, msgid FROM ${hidden.table} WHERE network = ? AND channel = ? AND time <= ?${hidden.sql} ORDER BY time DESC, id DESC LIMIT ?`,
			networkUuid,
			channelName.toLowerCase(),
			targetTime,
			...hidden.params,
			halfLimit + 1
		);

		const afterRows = await this.serialize_fetchall(
			`SELECT id, msg, type, time, msgid FROM ${hidden.table} WHERE network = ? AND channel = ? AND time > ?${hidden.sql} ORDER BY time ASC, id ASC LIMIT ?`,
			networkUuid,
			channelName.toLowerCase(),
			targetTime,
			...hidden.params,
			halfLimit + 1
		);

		const hasMoreBefore = beforeRows.length > halfLimit;
		const hasMoreAfter = afterRows.length > halfLimit;

		const allRows = [
			...beforeRows.slice(0, halfLimit).reverse(),
			...afterRows.slice(0, halfLimit),
		];

		return {messages: allRows.map(rowToMessage), hasMoreBefore, hasMoreAfter};
	}

	/**
	 * Get messages at or after a specific timestamp, oldest first.
	 *
	 * Rows sharing the anchor's exact millisecond are returned as well, callers
	 * drop the ones they already hold. See getMessagesBefore() for why.
	 */
	async getMessagesAfter(
		networkUuid: string,
		channelName: string,
		afterTime: number,
		limit: number
	): Promise<Message[]> {
		await this.initDone.promise;

		if (!this.isEnabled) {
			return [];
		}

		// Flush any pending batched writes before reading
		await this.flushBeforeRead();

		const hidden = this.hideCleared(networkUuid, channelName);
		const rows = await this.serialize_fetchall(
			`SELECT id, msg, type, time, msgid FROM ${hidden.table} WHERE network = ? AND channel = ? AND time >= ?${hidden.sql} ORDER BY time ASC, id ASC LIMIT ?`,
			networkUuid,
			channelName.toLowerCase(),
			afterTime,
			...hidden.params,
			limit
		);

		return rows.map(rowToMessage);
	}

	canProvideMessages() {
		return this.isEnabled;
	}

	private serialize_run(stmt: string, ...params: unknown[]): Promise<number> {
		try {
			const result = this.database.prepare(stmt).run(...params);
			return Promise.resolve(result.changes);
		} catch (err) {
			return Promise.reject(err instanceof Error ? err : new Error(String(err)));
		}
	}

	private serialize_fetchall(stmt: string, ...params: unknown[]): Promise<unknown[]> {
		try {
			const rows = this.database.prepare(stmt).all(...params);
			return Promise.resolve(rows);
		} catch (err) {
			return Promise.reject(err instanceof Error ? err : new Error(String(err)));
		}
	}

	private serialize_get(stmt: string, ...params: unknown[]): Promise<unknown> {
		try {
			const row = this.database.prepare(stmt).get(...params);
			return Promise.resolve(row);
		} catch (err) {
			return Promise.reject(err instanceof Error ? err : new Error(String(err)));
		}
	}
}

// Newest first by time, then by id; the order search pages are cut in
export function sortNewestFirst<T extends {time: Date | number | string; id?: number}>(
	messages: T[]
): T[] {
	const time = (m: T) => new Date(m.time).getTime();
	return [...messages].sort((a, b) => time(b) - time(a) || (b.id ?? 0) - (a.id ?? 0));
}

/**
 * FTS5 query matching every row whose text contains all trigrams of the
 * terms.
 *
 * With detail=none the index can't do phrase queries, which is what handing
 * it a raw term would be, so each term is cut into trigrams here and each
 * one is passed as its own quoted token. Returns null when no term is long
 * enough to have a trigram.
 */
export function trigramQuery(terms: string | string[]): string | null {
	const trigrams = new Set<string>();

	for (const term of typeof terms === "string" ? [terms] : terms) {
		// By code point, the same way the tokenizer counts characters
		const chars = Array.from(term);

		// NUL can't be part of a query string; a word under 3 characters
		// has no trigram, and the other words narrow it down
		if (term.includes("\0")) {
			return null;
		}

		for (let i = 0; i + 3 <= chars.length; i++) {
			trigrams.add(
				`"${chars
					.slice(i, i + 3)
					.join("")
					.replace(/"/g, '""')}"`
			);
		}
	}

	return trigrams.size ? Array.from(trigrams).join(" AND ") : null;
}

// What searches call in SQL: a quoted phrase as whole words
function addSearchFunctions(db: Database.Database) {
	db.function("search_phrase", {deterministic: true}, (text: unknown, phrase: unknown) =>
		typeof text === "string" && typeof phrase === "string" && hasWholePhrase(text, phrase)
			? 1
			: 0
	);
}

// Turns a `SELECT id, msg, type, time, msgid` row back into a message. Search
// rows also select `network` and `channel`, which are kept on the message.
function rowToMessage(row: unknown): Message {
	const r = row as Record<string, unknown>;
	const msg = JSON.parse(r.msg as string);
	msg.time = r.time;
	msg.type = r.type;

	if (r.network !== undefined) {
		msg.networkUuid = r.network;
	}

	if (r.channel !== undefined) {
		msg.channelName = r.channel;
	}

	if (typeof r.msgid === "string") {
		msg.msgid = r.msgid;
	}

	// Use stored ID from JSON if available, fall back to SQLite row ID
	if (typeof msg.id !== "number") {
		msg.id = r.id as number;
	}

	return new Msg(msg);
}

/**
 * How many messages of a channel's history are loaded for the `maxHistory`
 * setting: none for 0, 100k when it's unlimited (negative).
 */
export function historyLimit(maxHistory: number): number {
	return maxHistory < 0 ? 100000 : maxHistory;
}

export function maxMessageId(messages: Message[]): number {
	let maxId = 0;

	for (const msg of messages) {
		if (msg.id > maxId) {
			maxId = msg.id;
		}
	}

	return maxId;
}

export function necessaryMigrations(since: number): Migration[] {
	return migrations.filter((m) => m.version > since);
}

export function newRollbacks(since: number): Rollback[] {
	return rollbacks.filter((r) => r.version > since);
}

export default SqliteMessageStorage;

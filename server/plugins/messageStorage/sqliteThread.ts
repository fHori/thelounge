// SQLite message storage, run on a thread of its own.
//
// better-sqlite3 is synchronous: on the server's thread every query and every
// commit holds up everything else for as long as the disk takes. On a busy
// hard disk that is seconds to minutes, and the server stops answering
// browsers and IRC alike. Here all users' databases live on one storage
// thread (sqliteWorker.ts), and a slow disk only delays storage.
import {Worker} from "node:worker_threads";
import log from "../../log.js";
import Config from "../../config.js";
import Msg, {Message} from "../../models/msg.js";
import type {Channel} from "../../models/chan.js";
import type Network from "../../models/network.js";
import type {DeletionRequest, MessageProvider} from "./types.js";
import type {Reactions} from "../../../shared/reactions.js";
import type {
	HistoryCursor,
	SearchCursor,
	SearchQuery,
	SearchRequest,
	SearchResponse,
	StorageWriteStatus,
} from "../../../shared/types/storage.js";
import {
	toStoredRow,
	storedRowBytes,
	type StoredRow,
	historyLimit,
	maxMessageId,
	searchPageSize,
	sortNewestFirst,
} from "./sqlite.js";
import type {StorageReply, StorageRequest, StorageWriteNotice} from "./sqliteWorker.js";

// History rows sent to the worker and not yet handled there. Only a stalled
// worker should reach these: bursts such as a netsplit's quits or a replayed
// history batch are sent in one go, before any of them can be acknowledged.
// One user can't use up what the others need. Changed by the tests only.
export const handoffLimit = {bytes: 64 * 1024 * 1024, bytesPerStore: 16 * 1024 * 1024};

type Pending = {resolve: (value: unknown) => void; reject: (err: Error) => void};

const open = new Map<number, ThreadedSqliteMessageStorage>();

class StorageThread {
	private worker: Worker;
	private pending = new Map<number, Pending>();
	private nextId = 1;
	private stopping = false;
	private bytesInFlight = 0;
	private storeBytesInFlight = new Map<number, number>();

	constructor(private onExit: (thread: StorageThread, unexpected: boolean) => void) {
		// Run from source (the tests), the worker needs a TypeScript loader of its own
		const fromSource = import.meta.url.endsWith(".ts");
		this.worker = fromSource
			? new Worker(new URL("./sqliteWorker.ts", import.meta.url), {
					execArgv: ["--import", "tsx"],
				})
			: new Worker(new URL("./sqliteWorker.js", import.meta.url));

		// Only kept running by calls waiting for an answer, see call()
		this.worker.unref();

		this.worker.on("message", (reply: StorageReply | StorageWriteNotice) => {
			if ("writeStatus" in reply) {
				open.get(reply.store)?.updateWriteStatus(reply.writeStatus);
			} else {
				this.settle(reply);
			}
		});

		this.worker.on("error", (err) => {
			log.error(`The message storage thread failed: ${err.stack ?? String(err)}`);
		});

		this.worker.on("exit", (code) => {
			if (!this.stopping) {
				log.error(
					`The message storage thread stopped (exit code ${code}); history and search are unavailable until The Lounge restarts`
				);
			}

			const err = new Error("The message storage thread has stopped");

			for (const call of this.pending.values()) {
				call.reject(err);
			}

			this.pending.clear();
			this.onExit(this, !this.stopping);
		});
	}

	call<T>(store: number, method: StorageRequest["method"], ...args: unknown[]): Promise<T> {
		const id = this.nextId++;

		return new Promise<T>((resolve, reject) => {
			if (this.pending.size === 0) {
				this.worker.ref();
			}

			this.pending.set(id, {resolve: (value) => resolve(value as T), reject});

			try {
				this.post({id, store, method, args});
			} catch (error) {
				this.pending.delete(id);

				if (this.pending.size === 0) {
					this.worker.unref();
				}

				reject(error instanceof Error ? error : new Error(String(error)));
			}
		});
	}

	// Acknowledgements mean the worker handled the row, not that it committed it.
	tryIndex(store: number, row: StoredRow): Promise<void> | null {
		const bytes = storedRowBytes(row);
		const storeBytes = this.storeBytesInFlight.get(store) ?? 0;

		if (
			this.bytesInFlight + bytes > handoffLimit.bytes ||
			storeBytes + bytes > handoffLimit.bytesPerStore
		) {
			return null;
		}

		this.bytesInFlight += bytes;
		this.storeBytesInFlight.set(store, storeBytes + bytes);

		return this.call<void>(store, "indexRow", row).finally(() => {
			this.bytesInFlight -= bytes;
			const left = (this.storeBytesInFlight.get(store) ?? bytes) - bytes;

			if (left > 0) {
				this.storeBytesInFlight.set(store, left);
			} else {
				this.storeBytesInFlight.delete(store);
			}
		});
	}

	async stop() {
		if (this.stopping) {
			return;
		}

		try {
			await this.call(0, "shutdown");
		} finally {
			this.stopping = true;
			await this.worker.terminate();
		}
	}

	private post(req: StorageRequest) {
		this.worker.postMessage(req);
	}

	private settle(reply: StorageReply) {
		const call = this.pending.get(reply.id);

		if (!call) {
			return;
		}

		this.pending.delete(reply.id);

		if (this.pending.size === 0) {
			this.worker.unref();
		}

		if (reply.ok) {
			call.resolve(reply.value);
		} else {
			const err = new Error(reply.error.message);

			if (reply.error.stack) {
				err.stack = reply.error.stack;
			}

			call.reject(err);
		}
	}
}

let thread: StorageThread | null = null;
let nextStore = 1;

function getThread(): StorageThread {
	if (!thread) {
		thread = new StorageThread((exited, unexpected) => {
			if (thread === exited) {
				thread = null;
			}

			// Their databases are gone with the thread
			const affected = [...open.values()];
			open.clear();

			for (const storage of affected) {
				storage.isEnabled = false;

				if (unexpected) {
					storage.reportUnavailable();
				}
			}
		});
	}

	return thread;
}

/**
 * Closes every database, storing what is still queued, and ends the storage
 * thread. For shutting the server down.
 */
export async function stopStorageThread() {
	if (thread) {
		await thread.stop();
	}
}

// How many index hits (lookup) or messages (scan) a search batch looks at.
// The first lookup batch is small so the first results show at once even
// on a slow disk; later ones are sized to take about targetMs. Exported for
// tests.
export const searchBatchRows = {
	lookup: {start: 25, min: 10, max: 2000, targetMs: 30},
	scan: {start: 200, min: 50, max: 20000, targetMs: 30},
};

// Messages come back from the storage thread as plain objects
function toMsg(message: object): Msg {
	return new Msg(message);
}

/**
 * A user's SQLite message storage, kept on the storage thread. Same interface
 * as SqliteMessageStorage, which does the work there.
 */
export default class ThreadedSqliteMessageStorage implements MessageProvider {
	isEnabled = false;
	private store = nextStore++;
	private thread: StorageThread | null = null;

	unavailable = false;
	writeStatus: StorageWriteStatus = null;

	constructor(
		private userName: string,
		private onUnavailable?: () => void,
		private onWriteStatus?: (status: StorageWriteStatus) => void
	) {}

	updateWriteStatus(status: StorageWriteStatus) {
		if (this.writeStatus !== "dropped" && this.writeStatus !== status) {
			this.writeStatus = status;
			this.onWriteStatus?.(status);
		}
	}

	reportUnavailable() {
		if (!this.unavailable) {
			this.unavailable = true;
			this.onUnavailable?.();
		}
	}

	async enable() {
		open.set(this.store, this);

		try {
			this.thread = getThread();
			const enabled = await this.thread.call<boolean>(
				this.store,
				"open",
				this.userName,
				Config.getUserLogsPath(),
				Config.values.searchIndex
			);

			// Unless it was closed while opening
			this.isEnabled = enabled && open.has(this.store);

			if (!enabled && open.delete(this.store)) {
				this.reportUnavailable();
			}
		} catch (err) {
			this.isEnabled = false;

			if (open.delete(this.store)) {
				this.reportUnavailable();
			}

			throw err;
		}
	}

	async close() {
		const wasOpen = open.delete(this.store);
		this.isEnabled = false;

		if (wasOpen && this.thread) {
			await this.thread.call(this.store, "close");
		}
	}

	canProvideMessages() {
		return this.isEnabled;
	}

	// Like SqliteMessageStorage, a storage that isn't open stores nothing
	// and has nothing to show

	index(network: Network, channel: Channel, msg: Msg) {
		const running = this.openThread();

		if (!running) {
			return Promise.resolve();
		}

		const indexed = running.tryIndex(this.store, toStoredRow(network.uuid, channel.name, msg));

		if (indexed) {
			return indexed;
		}

		if (this.writeStatus !== "dropped") {
			log.error(
				`SQLite worker handoff full for ${this.userName}; some messages will not be saved`
			);
			this.updateWriteStatus("dropped");
		}

		return Promise.resolve();
	}

	async deleteChannel(network: Network, channel: Channel) {
		await this.openThread()?.call(this.store, "deleteChannel", network.uuid, channel.name);
	}

	async getMessages(
		network: Network,
		channel: Channel,
		ensureIdAbove: (maxId: number) => void,
		limit = historyLimit(Config.values.maxHistory)
	): Promise<Msg[]> {
		const messages = await this.read<Message[]>(
			[],
			"getChannelHistory",
			network.uuid,
			channel.name,
			limit
		);
		const loaded = messages.map(toMsg);

		ensureIdAbove(maxMessageId(loaded));
		return loaded;
	}

	getMaxMessageId() {
		return this.read<number>(0, "getMaxMessageId");
	}

	async getMessageByMsgid(networkUuid: string, channelName: string, msgid: string) {
		const message = await this.read<Message | null>(
			null,
			"getMessageByMsgid",
			networkUuid,
			channelName,
			msgid
		);
		return message ? toMsg(message) : null;
	}

	async applyReaction(
		networkUuid: string,
		channelName: string,
		msgid: string,
		reaction: string,
		nick: string,
		remove: boolean
	) {
		const running = this.openThread();

		if (!running) {
			return null;
		}

		return running.call<Reactions | null>(
			this.store,
			"applyReaction",
			networkUuid,
			channelName,
			msgid,
			reaction,
			nick,
			remove
		);
	}

	/**
	 * Searches newest first a batch at a time, handing each batch's results
	 * to `onResults` as soon as it has them, until a page is full or nothing
	 * older is left. Each batch is its own call to the storage thread, so
	 * other work goes on in between, and `cancelled` is asked before each:
	 * a search nobody waits for any more stops there. Resolves with the
	 * cursor older results go on from, null when there are none.
	 */
	async searchStream(
		request: Omit<SearchRequest, "id">,
		onResults: (results: Msg[]) => void,
		cancelled: () => boolean = () => false
	): Promise<SearchCursor | null> {
		const running = this.openThread();

		if (!running) {
			return null;
		}

		let cursor = request.cursor;
		let kind: SearchCursor["kind"] = cursor?.kind ?? "lookup";
		let rows = searchBatchRows[kind].start;
		let results = 0;
		let examined = 0;

		while (!cancelled()) {
			const batchStart = performance.now();
			const batch = await running.call<{
				results: Message[];
				cursor: SearchCursor | null;
				examined: number;
			}>(this.store, "searchBatch", {...request, cursor, rows});

			if (cancelled()) {
				break;
			}

			examined += batch.examined;

			if (batch.results.length) {
				results += batch.results.length;
				onResults(batch.results.map(toMsg));
			}

			cursor = batch.cursor;

			if (!cursor || results >= searchPageSize) {
				return cursor;
			}

			// The first batch decides: the index may not help this search
			kind = cursor.kind;

			// Size the next batch to take about as long as targetMs, but no
			// bigger than what likely fills the page at the rate rows matched
			// so far, so a page doesn't grow far past its size
			const limits = searchBatchRows[kind];
			const took = Math.max(1, performance.now() - batchStart);
			const rate = results / examined;
			const needed = rate > 0 ? (searchPageSize - results) / rate : limits.max;
			rows = Math.round(
				Math.max(
					limits.min,
					Math.min(
						limits.max,
						needed,
						Math.max((rows * limits.targetMs) / took, rows / 2)
					)
				)
			);
		}

		return cursor;
	}

	/**
	 * A page of results at once, oldest first, for the MessageProvider
	 * interface: the newest page, or the next older ones for offset 100,
	 * 200 and so on.
	 */
	async search(query: SearchQuery): Promise<SearchResponse> {
		const found: Msg[] = [];
		let cursor: SearchCursor | null = null;

		do {
			cursor = await this.searchStream(
				{
					searchTerm: query.searchTerm,
					networkUuid: query.networkUuid,
					channelName: query.channelName,
					cursor,
				},
				(results) => found.push(...results)
			);
		} while (cursor && found.length < query.offset + searchPageSize);

		const page = sortNewestFirst(found).slice(query.offset, query.offset + searchPageSize);
		return {...query, results: page.reverse()};
	}

	async getMessagesBefore(
		networkUuid: string,
		channelName: string,
		beforeTime: number,
		limit: number,
		inclusive = false
	) {
		const messages = await this.read<Message[]>(
			[],
			"getMessagesBefore",
			networkUuid,
			channelName,
			beforeTime,
			limit,
			inclusive
		);

		return messages.map(toMsg);
	}

	async getHistoryPage(
		networkUuid: string,
		channelName: string,
		time: number,
		rowId: number | undefined,
		limit: number
	) {
		const rows = await this.read<{message: Message; cursor: HistoryCursor}[]>(
			[],
			"getHistoryPage",
			networkUuid,
			channelName,
			time,
			rowId,
			limit
		);
		return rows.map(({message, cursor}) => ({message: toMsg(message), cursor}));
	}

	async getMessagesAround(
		networkUuid: string,
		channelName: string,
		targetTime: number,
		limit = 200
	) {
		const around = await this.read<{
			messages: Message[];
			hasMoreBefore: boolean;
			hasMoreAfter: boolean;
		}>(
			{messages: [], hasMoreBefore: false, hasMoreAfter: false},
			"getMessagesAround",
			networkUuid,
			channelName,
			targetTime,
			limit
		);

		return {...around, messages: around.messages.map(toMsg)};
	}

	async getMessagesAfter(
		networkUuid: string,
		channelName: string,
		afterTime: number,
		limit: number
	) {
		const messages = await this.read<Message[]>(
			[],
			"getMessagesAfter",
			networkUuid,
			channelName,
			afterTime,
			limit
		);

		return messages.map(toMsg);
	}

	deleteMessages(req: DeletionRequest) {
		return this.read<number>(0, "deleteMessages", req);
	}

	private read<T>(empty: T, method: StorageRequest["method"], ...args: unknown[]): Promise<T> {
		const running = this.openThread();
		return running ? running.call<T>(this.store, method, ...args) : Promise.resolve(empty);
	}

	// The thread this storage was opened on, while it is open there
	private openThread(): StorageThread | null {
		return open.has(this.store) ? this.thread : null;
	}
}

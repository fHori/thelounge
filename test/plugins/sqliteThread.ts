import type {Worker} from "node:worker_threads";
import fs from "fs";
import path from "path";
import {expect} from "chai";
import {vi} from "vitest";
import Database from "better-sqlite3";
import Client from "../../server/client.js";
import Chan, {type Channel} from "../../server/models/chan.js";
import Msg from "../../server/models/msg.js";
import {MessageType} from "../../shared/types/msg.js";
import Config from "../../server/config.js";
import ThreadedSqliteMessageStorage, {
	searchBatchRows,
	stopStorageThread,
} from "../../server/plugins/messageStorage/sqliteThread.js";
import type Network from "../../server/models/network.js";
import type {SearchCursor} from "../../shared/types/storage.js";

const net = {uuid: "thread-net"} as Network;
const chan = {name: "#Thread"} as Channel;

function message(id: number, time: number, text: string) {
	return new Msg({
		id,
		type: MessageType.MESSAGE,
		time: new Date(time),
		text,
		from: {mode: "", nick: "someone"},
	});
}

describe("SQLite message storage thread", function () {
	const dbPath = path.join(Config.getHomePath(), "logs", "threadUser.sqlite3");
	let store: ThreadedSqliteMessageStorage;

	function removeDatabase() {
		for (const suffix of ["", "-wal", "-shm"]) {
			fs.rmSync(dbPath + suffix, {force: true});
		}
	}

	beforeAll(async function () {
		removeDatabase();
		store = new ThreadedSqliteMessageStorage("threadUser");
		await store.enable();
	});

	afterAll(async function () {
		await store.close();
		await stopStorageThread();
		removeDatabase();

		try {
			fs.rmdirSync(path.dirname(dbPath));
		} catch {
			// Still in use by another test file, which cleans up after itself
		}
	});

	it("opens the database on the storage thread", function () {
		expect(store.isEnabled).to.equal(true);
		expect(store.canProvideMessages()).to.equal(true);
		expect(fs.existsSync(dbPath)).to.equal(true);
	});

	it("stores messages and reads them back as messages", async function () {
		for (let i = 1; i <= 5; i++) {
			await store.index(net, chan, message(100 + i, 1000 * i, `hello number ${i}`));
		}

		let reported = 0;
		const messages = await store.getMessages(net, chan, (maxId) => (reported = maxId));

		expect(messages.map((m) => m.text)).to.deep.equal([
			"hello number 1",
			"hello number 2",
			"hello number 3",
			"hello number 4",
			"hello number 5",
		]);
		expect(messages[0]).to.be.instanceOf(Msg);
		expect(messages[0].time).to.be.instanceOf(Date);
		expect(messages[0].time.getTime()).to.equal(1000);
		expect(messages.map((m) => m.id)).to.deep.equal([101, 102, 103, 104, 105]);
		expect(reported).to.equal(105);
		expect(await store.getMaxMessageId()).to.equal(105);
	});

	it("pages and searches through the storage thread", async function () {
		const before = await store.getMessagesBefore(net.uuid, chan.name, 3000, 10);
		expect(before.map((m) => m.id)).to.deep.equal([101, 102]);
		expect(before[0]).to.be.instanceOf(Msg);

		const after = await store.getMessagesAfter(net.uuid, chan.name, 4000, 10);
		expect(after.map((m) => m.id)).to.deep.equal([104, 105]);

		const around = await store.getMessagesAround(net.uuid, chan.name, 3000, 2);
		expect(around.messages.map((m) => m.id)).to.deep.equal([103, 104]);
		expect(around.hasMoreBefore).to.equal(true);
		expect(around.hasMoreAfter).to.equal(true);

		const found = await store.search({
			networkUuid: net.uuid,
			channelName: chan.name,
			searchTerm: "number 4",
			offset: 0,
		});
		expect(found.results.map((m) => m.text)).to.deep.equal(["hello number 4"]);
		expect(found.results[0]).to.be.instanceOf(Msg);
	});

	it("continues a full in-memory history page through SQLite rows sharing its timestamp", async function () {
		const time = 9000;
		const history = new Chan({name: "#boundary"});
		const rows = Array.from({length: 305}, (_, index) => message(index + 1000, time, "row"));
		history.messages = rows.slice(-100);

		for (const row of rows) {
			await store.index(net, history, row);
		}

		const client = Object.assign(Object.create(Client.prototype), {
			find: () => ({chan: history, network: net}),
			messageProvider: store,
			massEventAggregator: {coveredByMassEvent: () => () => false},
		}) as Client;
		const request = {target: 1, lastId: -1, condensed: false};
		let page = (await client.more(request))!;
		expect(page.messages).to.have.lengthOf(100);
		expect(page.hasMore).to.equal(true);

		const ids = page.messages.map((row) => row.id);

		for (let i = 0; i < 3 && page.hasMore; i++) {
			page = (await client.more({
				...request,
				lastId: ids[0],
				beforeTime: time,
				storageCursor: page.storageCursor,
			}))!;
			ids.unshift(...page.messages.map((row) => row.id));
		}

		expect(page.hasMore).to.equal(false);
		expect(ids).to.deep.equal(rows.map((row) => row.id));
	});

	it("passes storage errors back to the caller", async function () {
		let error: unknown;

		try {
			await store.getMessagesBefore(net.uuid, chan.name, 3000, "not a number" as never);
		} catch (err) {
			error = err;
		}

		expect(error).to.be.instanceOf(Error);
	});

	it("keeps the server's thread free while the database is busy", async function () {
		await store.index(net, chan, message(106, 6000, "written while locked"));

		// Another connection holds the write lock, so storing the queued
		// message has to wait for it. On the server's thread that wait would
		// stop everything, timers included.
		const blocker = new Database(dbPath);
		blocker.exec("BEGIN IMMEDIATE");

		let ticks = 0;
		const ticker = setInterval(() => ticks++, 10);
		const started = Date.now();
		const reading = store.getMessages(net, chan, () => 0);

		try {
			await new Promise((resolve) => setTimeout(resolve, 300));
			expect(ticks).to.be.greaterThan(10);
		} finally {
			blocker.exec("COMMIT");
			blocker.close();
			clearInterval(ticker);
		}

		const messages = await reading;
		expect(Date.now() - started).to.be.at.least(300);
		expect(messages.at(-1)?.text).to.equal("written while locked");
	});

	// In order with the tests around them, on the same open store
	const streamChan = {name: "#stream"} as Channel;
	const streamRequest = (cursor: SearchCursor | null = null, searchTerm = "stream line") => ({
		searchTerm,
		networkUuid: net.uuid,
		channelName: streamChan.name,
		cursor,
	});

	it("streams search results a batch at a time, a page at a time", async function () {
		for (let i = 0; i < 250; i++) {
			await store.index(net, streamChan, message(1000 + i, 100000 + i, `stream line ${i}`));
		}

		const seen = new Set<string>();
		const batches: Msg[][] = [];
		let cursor: SearchCursor | null = null;
		let pages = 0;

		do {
			cursor = await store.searchStream(streamRequest(cursor), (results) => {
				batches.push(results);

				for (const m of results) {
					expect(seen.has(m.text), `${m.text} twice`).to.equal(false);
					seen.add(m.text);
				}
			});
			pages++;
		} while (cursor);

		expect(seen.size).to.equal(250);
		expect(pages).to.equal(3);
		expect(batches[0][0]).to.be.instanceOf(Msg);
		// The first batch is small, so the first results show at once
		expect(batches[0].length).to.be.at.most(searchBatchRows.lookup.start);
		expect(batches[0].map((m) => m.text)).to.include("stream line 249");
	});

	it("does not dispatch a batch for an already cancelled search", async function () {
		const {worker} = (store as unknown as {thread: {worker: Worker}}).thread;
		const post = vi.spyOn(worker, "postMessage");

		try {
			const emit = vi.fn();
			const cursor = await store.searchStream(streamRequest(), emit, () => true);
			expect(cursor).to.equal(null);
			expect(emit.mock.calls).to.have.lengthOf(0);
			expect(post.mock.calls).to.have.lengthOf(0);
		} finally {
			post.mockRestore();
		}
	});

	it("discards a batch returned after cancellation", async function () {
		const emit = vi.fn();
		let checks = 0;
		const cursor = await store.searchStream(streamRequest(), emit, () => ++checks > 1);
		expect(checks).to.equal(2);
		expect(cursor).to.equal(null);
		expect(emit.mock.calls).to.have.lengthOf(0);
	});

	it("retains the cursor when cancellation happens after delivering a batch", async function () {
		let batches = 0;
		const cursor = await store.searchStream(
			streamRequest(),
			() => batches++,
			() => batches > 0
		);
		expect(batches).to.equal(1);
		expect(cursor).to.not.equal(null);
	});

	it("streams a scan the same way while the index can't help", async function () {
		const found: string[] = [];
		let cursor: SearchCursor | null = null;

		do {
			cursor = await store.searchStream(streamRequest(cursor, "st"), (results) =>
				found.push(...results.map((m) => m.text))
			);
		} while (cursor);

		expect(found.filter((t) => t.startsWith("stream line"))).to.have.lengthOf(250);
	});

	it("hides a cleared channel", async function () {
		await store.deleteChannel(net, chan);
		expect(await store.getMessages(net, chan, () => 0)).to.have.lengthOf(0);
	});

	it("stores and shows nothing once closed", async function () {
		await store.close();
		expect(store.isEnabled).to.equal(false);

		await store.index(net, chan, message(200, 9000, "after close"));
		expect(await store.getMessages(net, chan, () => 0)).to.deep.equal([]);
		expect(await store.getMaxMessageId()).to.equal(0);
	});

	// As when the server stops right after a user was added
	it("finishes opening a database that is closed and shut down meanwhile", async function () {
		const late = new ThreadedSqliteMessageStorage("threadUser");
		const opening = late.enable();
		const closing = late.close();
		await stopStorageThread();

		await opening;
		await closing;
		expect(late.isEnabled).to.equal(false);

		// Closed for real: nothing else holds the database
		const db = new Database(dbPath);
		db.pragma("journal_mode = DELETE");
		db.close();
	});
	it("rejects an outstanding read and reports an unexpected exit to every open store", async function () {
		const affected: string[] = [];
		const first = new ThreadedSqliteMessageStorage("threadUser", () => affected.push("first"));
		const second = new ThreadedSqliteMessageStorage("threadUserPeer", () =>
			affected.push("second")
		);
		const secondPath = path.join(Config.getHomePath(), "logs", "threadUserPeer.sqlite3");

		try {
			await Promise.all([first.enable(), second.enable()]);
			const {worker} = (first as unknown as {thread: {worker: Worker}}).thread;
			// Leave the next call pending until the worker emits exit.
			vi.spyOn(worker, "postMessage").mockImplementationOnce(() => {});
			const read = first.getMessagesBefore(net.uuid, chan.name, Date.now(), 1);
			const result = read.then(
				() => null,
				(err: unknown) => err
			);
			await worker.terminate();

			expect(await result).to.be.instanceOf(Error);
			expect(affected).to.deep.equal(["first", "second"]);
			expect(first.unavailable && second.unavailable).to.equal(true);
			expect(first.canProvideMessages() || second.canProvideMessages()).to.equal(false);
		} finally {
			await Promise.all([first.close(), second.close()]);
			await stopStorageThread();

			for (const suffix of ["", "-wal", "-shm"]) {
				fs.rmSync(secondPath + suffix, {force: true});
			}
		}
	});
	it("reports a shutdown flush failure and releases the database", async function () {
		const name = "threadShutdownFailure";
		const failurePath = path.join(Config.getUserLogsPath(), name + ".sqlite3");
		const failing = new ThreadedSqliteMessageStorage(name);
		await failing.enable();

		try {
			await failing.index(net, chan, message(10, 10000, "pending"));
			const database = new Database(failurePath);

			try {
				database.exec("DROP TABLE messages");
			} finally {
				database.close();
			}

			const error = await stopStorageThread().catch((err: unknown) => err);
			expect(String(error)).to.include("Could not close message storage");
			const reopened = new Database(failurePath);

			try {
				reopened.pragma("journal_mode = DELETE");
			} finally {
				reopened.close();
			}
		} finally {
			await failing.close();
			await stopStorageThread();

			for (const suffix of ["", "-wal", "-shm"]) {
				fs.rmSync(failurePath + suffix, {force: true});
			}
		}
	});
	it("reports retry and recovery status from the storage worker", async function () {
		const name = "threadWriteRecovery";
		const recoveryPath = path.join(Config.getUserLogsPath(), name + ".sqlite3");
		const status = vi.fn();
		const recovering = new ThreadedSqliteMessageStorage(name, undefined, status);
		await recovering.enable();
		const database = new Database(recoveryPath);
		let renamed = false;

		try {
			database.exec("ALTER TABLE messages RENAME TO held_messages");
			renamed = true;
			await recovering.index(net, chan, message(42, 10000, "retried in the worker"));
			await vi.waitFor(() => expect(recovering.writeStatus).to.equal("retrying"), {
				timeout: 5000,
			});

			database.exec("ALTER TABLE held_messages RENAME TO messages");
			renamed = false;
			await vi.waitFor(
				() => expect(status.mock.calls).to.deep.equal([["retrying"], [null]]),
				{
					timeout: 5000,
				}
			);
			expect(
				(await recovering.getMessages(net, chan, () => 0)).map(({text}) => text)
			).to.deep.equal(["retried in the worker"]);
		} finally {
			if (renamed) {
				database.exec("ALTER TABLE held_messages RENAME TO messages");
			}

			database.close();
			await recovering.close();

			for (const suffix of ["", "-wal", "-shm"]) {
				fs.rmSync(recoveryPath + suffix, {force: true});
			}
		}
	});
	it("caps writes while the worker is stalled and accepts new rows after acknowledgements", async function () {
		const name = "threadHandoff";
		const handoffPath = path.join(Config.getUserLogsPath(), name + ".sqlite3");
		const status = vi.fn();
		const writing = new ThreadedSqliteMessageStorage(name, undefined, status);
		await writing.enable();
		const {worker} = (writing as unknown as {thread: {worker: Worker}}).thread;
		const sent: number[] = [];
		const post = vi.spyOn(worker, "postMessage").mockImplementation((request: {id: number}) => {
			sent.push(request.id);
		});

		try {
			const writes = Array.from({length: 1100}, (_, index) =>
				writing.index(net, chan, message(index + 1, 1000 + index, "queued"))
			);
			expect(sent).to.have.lengthOf(1024);
			expect(status.mock.calls).to.deep.equal([["dropped"]]);

			for (const id of sent) {
				worker.emit("message", {id, ok: true, value: undefined});
			}

			await Promise.all(writes);

			// The byte limit also applies even when only a few rows are in flight.
			sent.length = 0;
			const large = message(1101, 3000, "a".repeat(1024 * 1024));
			const largeWrites = Array.from({length: 6}, () => writing.index(net, chan, large));
			expect(sent).to.have.lengthOf(3);

			for (const id of sent) {
				worker.emit("message", {id, ok: true, value: undefined});
			}

			await Promise.all(largeWrites);

			post.mockRestore();
			writing.updateWriteStatus(null);
			expect(writing.writeStatus).to.equal("dropped");
			await writing.index(net, chan, message(1102, 4000, "after acknowledgements"));
			expect(
				(await writing.getMessages(net, chan, () => 0)).map(({text}) => text)
			).to.deep.equal(["after acknowledgements"]);
		} finally {
			for (const id of sent) {
				worker.emit("message", {id, ok: true, value: undefined});
			}

			post.mockRestore();
			await writing.close();

			for (const suffix of ["", "-wal", "-shm"]) {
				fs.rmSync(handoffPath + suffix, {force: true});
			}
		}
	});
});

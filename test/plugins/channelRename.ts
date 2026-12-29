import {expect} from "chai";
import IrcFramework from "irc-framework";
import Client from "../../server/client.js";
import Chan from "../../server/models/chan.js";
import Config from "../../server/config.js";
import Msg from "../../server/models/msg.js";
import Network from "../../server/models/network.js";
import MessageStorage from "../../server/plugins/messageStorage/sqlite.js";
import rename from "../../server/plugins/irc-events/rename.js";
import {ChanState} from "../../shared/types/chan.js";
import {MessageType} from "../../shared/types/msg.js";

const parseLine = (IrcFramework as unknown as {ircLineParser: (line: string) => unknown})
	.ircLineParser;

async function setup() {
	const store = new MessageStorage("rename-test");
	await store._enable(":memory:");
	store.initDone.resolve();

	const irc = new IrcFramework.Client({});
	irc.user.nick = "me";
	irc.network.cap.enabled = ["server-time", "message-tags", "draft/channel-rename"];

	const chan = new Chan({name: "#old", state: ChanState.JOINED, unread: 3});
	const stale = new Chan({name: "#new", state: ChanState.PARTED});
	const network = new Network({host: "example.com", channels: [chan, stale]});
	network.irc = irc;

	const emitted: {event: string; data: unknown}[] = [];
	let saved = 0;
	const client = {
		idMsg: 1,
		attachedClients: {},
		messageStorage: [store],
		mentions: [],
		config: {historyClearedAt: {[`${network.uuid}:#old`]: 5}} as Record<string, unknown>,
		emit(event: string, data: unknown) {
			emitted.push({event, data});
		},
		save() {
			saved++;
		},
		find(id: number) {
			const c = network.channels.find((x) => x.id === id);
			return c ? {network, chan: c} : undefined;
		},
		part(net: Network, c: Chan) {
			net.channels = net.channels.filter((x) => x !== c);
			emitted.push({event: "part", data: {chan: c.id}});
		},
		renameChannelState(net: Network, oldName: string, newName: string) {
			const cleared = client.config.historyClearedAt as Record<string, number>;
			const at = cleared[`${net.uuid}:${oldName.toLowerCase()}`];
			delete cleared[`${net.uuid}:${oldName.toLowerCase()}`];
			cleared[`${net.uuid}:${newName.toLowerCase()}`] = at;
		},
	};

	rename.call(
		client as unknown as Client,
		irc as unknown as Parameters<typeof rename>[0],
		network as Parameters<typeof rename>[1]
	);

	const dispatcher = (irc as unknown as {command_handler: {dispatch(m: unknown): void}})
		.command_handler;
	const send = (line: string) => dispatcher.dispatch(parseLine(line));

	const rows = (channel: string) =>
		store.database
			.prepare("SELECT msgid FROM messages WHERE network = ? AND channel = ? ORDER BY id")
			.pluck()
			.all(network.uuid, channel);

	return {store, chan, stale, network, client, emitted, send, rows, saved: () => saved};
}

const msg = (id: number, msgid?: string) =>
	new Msg({
		time: new Date(1_700_000_000_000 + id),
		type: MessageType.MESSAGE,
		text: `${id}`,
		msgid,
	});

describe("draft/channel-rename", function () {
	let wasPublic: boolean;

	beforeEach(function () {
		wasPublic = Config.values.public;
		Config.values.public = false;
	});

	afterEach(function () {
		Config.values.public = wasPublic;
	});

	it("renames the channel in place and moves its stored history", async function () {
		const {store, chan, stale, network, client, emitted, send, rows, saved} = await setup();

		await store.index(network, chan, msg(1, "a"));
		await store.index(network, chan, msg(2, "b"));
		// The new name had its own history, one line of which is the same
		await store.index(network, stale, msg(0, "z"));
		await store.index(network, stale, msg(2, "b"));
		// Still queued when the rename comes
		const queued = store.index(network, chan, msg(3, "c"));

		send("@time=2026-12-01T10:00:00.000Z :op!o@h RENAME #old #new :tidy up");
		await queued;
		// The rename runs in the background
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(network.channels).to.deep.equal([network.channels[0], chan]);
		expect(chan.name).to.equal("#new");
		expect(chan.unread).to.equal(3);
		expect(emitted.find((e) => e.event === "part")?.data).to.deep.equal({chan: stale.id});
		expect(emitted.find((e) => e.event === "channel:rename")?.data).to.deep.equal({
			chan: chan.id,
			name: "#new",
		});
		expect(saved()).to.equal(1);
		expect(client.config.historyClearedAt).to.deep.equal({[`${network.uuid}:#new`]: 5});

		const note = chan.messages.at(-1)!;
		expect(note.type).to.equal(MessageType.RENAME);
		expect(note.params).to.deep.equal(["#old", "#new"]);
		expect(note.text).to.equal("tidy up");
		expect(note.from.nick).to.equal("op");

		// Writes what is still queued: the status message, stored after the move
		await store.renameChannel(network, "#nothing", "#else");
		expect(rows("#old")).to.deep.equal([]);
		expect(rows("#new")).to.have.members(["z", "b", "a", "c", null]);
		await store.close();
	});

	it("keeps the channel in its sidebar category, and saves and syncs that", function () {
		const network = new Network({host: "example.com"});
		const categories = (channel: string) =>
			JSON.stringify({[network.uuid]: [{id: "a", name: "A", channels: [channel]}]});
		const emitted: unknown[] = [];
		let saved = 0;
		const client = {
			config: {clientSettings: {channelCategories: categories("#old")}} as {
				clientSettings: Record<string, unknown>;
			},
			manager: {saveUser: () => saved++},
			emit: (event: string, data: unknown) => emitted.push([event, data]),
		};
		const renameState = (from: string, to: string) =>
			Client.prototype.renameChannelState.call(
				client as unknown as Client,
				network,
				from,
				to
			);

		renameState("#Old", "#New");
		expect(client.config.clientSettings.channelCategories).to.equal(categories("#new"));
		expect(emitted).to.deep.equal([
			["setting:new", {name: "channelCategories", value: categories("#new")}],
		]);
		expect(saved).to.equal(1);

		// In no category, and never cleared: nothing to write
		renameState("#other", "#another");
		expect(emitted).to.have.length(1);
		expect(saved).to.equal(1);
	});

	it("leaves rows of an unfinished clear of the old name behind", async function () {
		const {store, network, chan, rows} = await setup();

		await store.index(network, chan, msg(1, "gone"));
		await store.deleteChannel(network, chan);
		await store.index(network, chan, msg(2, "kept"));

		await store.renameChannel(network, "#old", "#new");

		expect(rows("#new")).to.deep.equal(["kept"]);
		await store.close();
	});

	it("ignores a rename replayed in history", async function () {
		const {chan, send, emitted, store} = await setup();

		send("BATCH +h chathistory #old");
		send("@batch=h :op!o@h RENAME #old #new :tidy up");
		send("BATCH -h");

		expect(chan.name).to.equal("#old");
		expect(emitted).to.deep.equal([]);
		await store.close();
	});
});

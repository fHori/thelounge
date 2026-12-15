import {EventEmitter} from "events";
import {expect} from "chai";
import util from "../util";
import type Client from "../../server/client";
import tagmsg from "../../server/plugins/irc-events/tagmsg";
import Chan from "../../server/models/chan";
import Msg from "../../server/models/msg";
import {ChanType} from "../../shared/types/chan";
import {receiveReaction, sendReaction} from "../../server/plugins/reactions";

type ReactEvent = {chan: number; msgid: string; reactions: Record<string, string[]>};

// A message in the channel's memory, found by its msgid
function remember(chan: Chan, msg: Msg) {
	chan.messages.push(msg);
	(chan as unknown as {rememberMsgids(m: Msg[]): void}).rememberMsgids([msg]);
}

// Lets the reaction's storage step finish
const settle = () => new Promise((resolve) => setImmediate(resolve));

function setup({enabled = true, echo = true, stored = false} = {}) {
	const client = util.createClient() as ReturnType<typeof util.createClient> & {
		messageProvider?: unknown;
		find?: unknown;
	};
	client.config.clientSettings.experimentalReactions = enabled;

	const sentTags: {target: string; tags: Record<string, string>}[] = [];
	const caps = new Set(["message-tags", ...(echo ? ["echo-message"] : [])]);
	const irc = Object.assign(new EventEmitter(), {
		user: {nick: "me"},
		connected: true,
		network: {
			cap: {isEnabled: (cap: string) => caps.has(cap)},
			supportsTag: () => true,
		},
		tagmsg(target: string, tags: Record<string, string>) {
			sentTags.push({target, tags});
		},
	});

	const network = util.createNetwork();
	(network as unknown as {irc: typeof irc}).irc = irc;
	const chan = network.getChannel("#test-channel")!;
	chan.type = ChanType.CHANNEL;

	const msg = new Msg({text: "hello", from: {mode: "", nick: "bob"}});
	msg.msgid = "m1";
	remember(chan, msg);

	const storeCalls: unknown[][] = [];

	if (stored) {
		client.messageProvider = {
			applyReaction(...args: unknown[]) {
				storeCalls.push(args);
				return Promise.resolve({"🎉": ["bob"]});
			},
		};
	}

	client.find = (id: number) => (id === chan.id ? {network, chan} : null);

	const events: ReactEvent[] = [];
	client.on("msg:react", (data: ReactEvent) => events.push(data));

	const asClient = client as unknown as Client;
	tagmsg.call(
		asClient,
		irc as unknown as Parameters<typeof tagmsg>[0],
		network as Parameters<typeof tagmsg>[1]
	);

	const react = (nick: string, tags: Record<string, string>, target = "#test-channel") =>
		irc.emit("tagmsg", {nick, ident: "i", hostname: "h", target, tags});

	return {client, asClient, irc, network, chan, msg, events, sentTags, storeCalls, react};
}

describe("reactions", function () {
	it("adds and removes others' reactions on the message", async function () {
		const {msg, events, chan, react} = setup();

		react("alice", {"+reply": "m1", "+draft/react": "👍"});
		await settle();
		expect(msg.reactions).to.deep.equal({"👍": ["alice"]});
		expect(events).to.deep.equal([{chan: chan.id, msgid: "m1", reactions: {"👍": ["alice"]}}]);

		react("alice", {"+reply": "m1", "+draft/unreact": "👍"});
		await settle();
		expect(msg.reactions).to.equal(undefined);
		expect(events[1].reactions).to.deep.equal({});
	});

	it("shows our own reaction when the server echoes it", async function () {
		const {msg, events, react} = setup();

		react("me", {"+reply": "m1", "+draft/react": "🎉"});
		await settle();

		expect(msg.reactions).to.deep.equal({"🎉": ["me"]});
		expect(events).to.have.lengthOf(1);
	});

	it("keeps ignoring our own typing notices", function () {
		const {client, react} = setup();
		let typing = false;
		client.on("typing", () => (typing = true));

		react("me", {"+typing": "active"});
		expect(typing).to.equal(false);
	});

	it("applies a reaction to a query from its sender, and our own echo to the same query", async function () {
		const {network, react, events} = setup();
		const query = new Chan({name: "alice", type: ChanType.QUERY});
		const dm = new Msg({text: "hi"});
		dm.msgid = "q1";
		remember(query, dm);
		network.channels.push(query);

		react("alice", {"+reply": "q1", "+draft/react": "👋"}, "me");
		react("me", {"+reply": "q1", "+draft/react": "👋"}, "alice");
		await settle();

		expect(dm.reactions).to.deep.equal({"👋": ["alice", "me"]});
		expect(events.every((e) => e.chan === query.id)).to.equal(true);
	});

	it("does nothing with reactions while the switch is off", async function () {
		const {msg, events, react} = setup({enabled: false});

		react("alice", {"+reply": "m1", "+draft/react": "👍"});
		await settle();

		expect(msg.reactions).to.equal(undefined);
		expect(events).to.have.lengthOf(0);
	});

	it("drops invalid reactions and repeats", async function () {
		const {msg, events, react} = setup();

		react("alice", {"+reply": "m1", "+draft/react": "bad\x07"});
		react("alice", {"+reply": "m1", "+draft/react": "👍"});
		react("ALICE", {"+reply": "m1", "+draft/react": "👍"});
		await settle();

		expect(msg.reactions).to.deep.equal({"👍": ["alice"]});
		expect(events).to.have.lengthOf(1);
	});

	it("stores reactions, and takes storage's result for a message not in memory", async function () {
		const {network, chan, events, storeCalls, react} = setup({stored: true});

		react("bob", {"+reply": "old", "+draft/react": "🎉"});
		await settle();

		expect(storeCalls).to.deep.equal([[network.uuid, chan.name, "old", "🎉", "bob", false]]);
		expect(events).to.deep.equal([{chan: chan.id, msgid: "old", reactions: {"🎉": ["bob"]}}]);
	});

	describe("sending", function () {
		it("sends a TAGMSG with +reply and +draft/react, and waits for the echo", async function () {
			const {asClient, chan, msg, sentTags} = setup();

			sendReaction(asClient, {target: chan.id, msgid: "m1", reaction: "👍"});
			await settle();

			expect(sentTags).to.deep.equal([
				{target: "#test-channel", tags: {"+reply": "m1", "+draft/react": "👍"}},
			]);
			expect(msg.reactions).to.equal(undefined);
		});

		it("sends +draft/unreact to remove", function () {
			const {asClient, chan, sentTags} = setup();

			sendReaction(asClient, {
				target: chan.id,
				msgid: "m1",
				reaction: "👍",
				remove: true,
			});
			expect(sentTags[0].tags).to.deep.equal({"+reply": "m1", "+draft/unreact": "👍"});
		});

		it("applies it here without echo-message", async function () {
			const {asClient, chan, msg} = setup({echo: false});

			sendReaction(asClient, {target: chan.id, msgid: "m1", reaction: "👍"});
			await settle();

			expect(msg.reactions).to.deep.equal({"👍": ["me"]});
		});

		it("refuses bad input, and everything while the switch is off", function () {
			const {client, asClient, chan, sentTags} = setup();

			sendReaction(asClient, {target: chan.id, msgid: "m1", reaction: "a b"});
			sendReaction(asClient, {target: chan.id, msgid: "", reaction: "👍"});
			sendReaction(asClient, {target: "x", msgid: "m1", reaction: "👍"});
			sendReaction(asClient, {target: 9999, msgid: "m1", reaction: "👍"});
			expect(sentTags).to.have.lengthOf(0);

			client.config.clientSettings.experimentalReactions = false;
			sendReaction(asClient, {target: chan.id, msgid: "m1", reaction: "👍"});
			expect(sentTags).to.have.lengthOf(0);
		});

		it("does not send where client tags are denied", function () {
			const {asClient, chan, irc, sentTags} = setup();
			Object.assign(irc.network, {supportsTag: () => false});

			sendReaction(asClient, {target: chan.id, msgid: "m1", reaction: "👍"});
			expect(sentTags).to.have.lengthOf(0);
		});
	});

	it("receiveReaction tells nobody when nothing changed", async function () {
		const {asClient, network, chan, events} = setup();

		await receiveReaction(asClient, network, chan, "bob", {
			msgid: "missing",
			reaction: "👍",
			remove: false,
		});

		expect(events).to.have.lengthOf(0);
	});
});

import {expect} from "vitest";

import Chan from "../../server/models/chan.js";
import Msg from "../../server/models/msg.js";
import Network from "../../server/models/network.js";
import Prefix from "../../server/models/prefix.js";
import User from "../../server/models/user.js";
import Config from "../../server/config.js";
import type Client from "../../server/client.js";
import {ChanState, ChanType} from "../../shared/types/chan.js";
import {MessageType} from "../../shared/types/msg.js";
describe("Chan", function () {
	const network = {
		network: {
			options: {
				PREFIX: [
					{symbol: "~", mode: "q"},
					{symbol: "&", mode: "a"},
					{symbol: "@", mode: "o"},
					{symbol: "%", mode: "h"},
					{symbol: "+", mode: "v"},
				],
			},
		},
	};

	const prefixLookup = {modeToSymbol: {}} as Prefix;

	network.network.options.PREFIX.forEach((mode) => {
		prefixLookup.modeToSymbol[mode.mode] = mode.symbol;
	});

	describe("#findMessage(id)", function () {
		const chan = new Chan({
			messages: [
				new Msg({id: 1}),
				new Msg({
					id: 2,
					text: "Message to be found",
				}),
				new Msg(),
			],
		});

		it("should find a message in the list of messages", function () {
			expect(chan.findMessage(2)?.text).to.equal("Message to be found");
		});

		it("should not find a message that does not exist", function () {
			expect(chan.findMessage(42)).to.equal(undefined);
		});
	});

	describe("#findByMsgid(msgid)", function () {
		const client = {idMsg: 1, attachedClients: {}, messageStorage: [], emit() {}};
		const push = (chan: Chan, msgid?: string) =>
			chan.pushMessage(client as unknown as Client, new Msg({text: "x", msgid}));

		// Public mode, as the test config has it, keeps no messages in memory
		let wasPublic: boolean;

		beforeEach(function () {
			wasPublic = Config.values.public;
			Config.values.public = false;
		});

		afterEach(function () {
			Config.values.public = wasPublic;
		});

		it("should find messages by msgid as they come", function () {
			const chan = new Chan();
			push(chan, "a");
			push(chan);

			expect(chan.findByMsgid("a")).to.equal(chan.messages[0]);
			expect(chan.findByMsgid("b")).to.equal(undefined);
		});

		it("should forget messages trimmed off the history, and cleared ones", function () {
			const maxHistory = Config.values.maxHistory;
			Config.values.maxHistory = 2;

			try {
				const chan = new Chan();
				push(chan, "a");
				push(chan, "b");
				push(chan, "c");

				expect(chan.findByMsgid("a")).to.equal(undefined);
				expect(chan.findByMsgid("c")).to.equal(chan.messages[1]);

				chan.clearMessages();
				expect(chan.messages).to.have.lengthOf(0);
				expect(chan.findByMsgid("c")).to.equal(undefined);
			} finally {
				Config.values.maxHistory = maxHistory;
			}
		});
	});

	describe("#pushMessage(client, msg)", function () {
		const client = {idMsg: 1, attachedClients: {}, messageStorage: [], emit() {}};
		let wasPublic: boolean;

		beforeEach(function () {
			wasPublic = Config.values.public;
			Config.values.public = false;
		});

		afterEach(function () {
			Config.values.public = wasPublic;
		});

		it("places messages a bouncer replays after the rejoin by their time", function () {
			const chan = new Chan();
			const push = (text: string, time: number) =>
				chan.pushMessage(
					client as unknown as Client,
					new Msg({text, time: new Date(time)})
				);

			push("before", 1000);
			push("join", 5000);
			push("missed 1", 2000);
			push("missed 2", 3000);
			push("live", 6000);

			expect(chan.messages.map((m) => m.text)).toEqual([
				"before",
				"missed 1",
				"missed 2",
				"join",
				"live",
			]);
		});

		it("appends messages without a server time", function () {
			const chan = new Chan();
			chan.pushMessage(
				client as unknown as Client,
				new Msg({text: "future", time: new Date(Date.now() + 60000)})
			);
			chan.pushMessage(client as unknown as Client, new Msg({text: "local"}));

			expect(chan.messages.map((m) => m.text)).toEqual(["future", "local"]);
		});

		it("tracks the newest message of a query as its last activity", function () {
			let saves = 0;
			const saving = {...client, save: () => saves++} as unknown as Client;
			const chan = new Chan({type: ChanType.QUERY});
			const push = (type: MessageType, time: number) =>
				chan.pushMessage(saving, new Msg({type, text: "x", time: new Date(time)}));

			push(MessageType.MESSAGE, 2000);
			push(MessageType.ACTION, 3000);
			push(MessageType.QUIT, 9000);
			push(MessageType.MESSAGE, 1000);

			expect(chan.lastActivity).toBe(3000);
			expect(saves).toBe(2);
			expect(chan.getFilteredClone().lastActivity).toBe(3000);
		});
	});

	describe("#setUser(user)", function () {
		it("should make key lowercase", function () {
			const chan = new Chan();
			chan.setUser(new User({nick: "TestUser"}));

			expect(chan.users.has("testuser")).to.equal(true);
		});

		it("should update user object", function () {
			const chan = new Chan();
			chan.setUser(new User({nick: "TestUser"}, prefixLookup));
			chan.setUser(new User({nick: "TestUseR", modes: ["o"]}, prefixLookup));
			const user = chan.getUser("TestUSER");

			expect(user.mode).to.equal("@");
		});
	});

	describe("#getUser(nick)", function () {
		it("should returning existing object", function () {
			const chan = new Chan();
			chan.setUser(new User({nick: "TestUseR", modes: ["o"]}, prefixLookup));
			const user = chan.getUser("TestUSER");

			expect(user.mode).to.equal("@");
		});

		it("should make new User object if not found", function () {
			const chan = new Chan();
			const user = chan.getUser("very-testy-user");

			expect(user.nick).to.equal("very-testy-user");
		});
	});

	describe("#getSortedUsers(irc)", function () {
		const getUserNames = function (chan: Chan) {
			return chan.getSortedUsers(network as Network["irc"]).map((u) => u.nick);
		};

		it("returns unsorted list on null irc object", function () {
			const chan = new Chan();
			["JocelynD", "YaManicKill", "astorije", "xPaw", "Max-P"].forEach((nick) =>
				chan.setUser(new User({nick}))
			);

			expect(chan.getSortedUsers().map((u) => u.nick)).to.deep.equal([
				"JocelynD",
				"YaManicKill",
				"astorije",
				"xPaw",
				"Max-P",
			]);
		});

		it("should sort a simple user list", function () {
			const chan = new Chan();
			["JocelynD", "YaManicKill", "astorije", "xPaw", "Max-P"].forEach((nick) =>
				chan.setUser(new User({nick}, prefixLookup))
			);

			expect(getUserNames(chan)).to.deep.equal([
				"astorije",
				"JocelynD",
				"Max-P",
				"xPaw",
				"YaManicKill",
			]);
		});

		it("should group users by modes", function () {
			const chan = new Chan();
			chan.setUser(new User({nick: "JocelynD", modes: ["a", "o"]}, prefixLookup));
			chan.setUser(new User({nick: "YaManicKill", modes: ["v"]}, prefixLookup));
			chan.setUser(new User({nick: "astorije", modes: ["h"]}, prefixLookup));
			chan.setUser(new User({nick: "xPaw", modes: ["q"]}, prefixLookup));
			chan.setUser(new User({nick: "Max-P", modes: ["o"]}, prefixLookup));

			expect(getUserNames(chan)).to.deep.equal([
				"xPaw",
				"JocelynD",
				"Max-P",
				"astorije",
				"YaManicKill",
			]);
		});

		it("should sort a mix of users and modes", function () {
			const chan = new Chan();
			chan.setUser(new User({nick: "JocelynD"}, prefixLookup));
			chan.setUser(new User({nick: "YaManicKill", modes: ["o"]}, prefixLookup));
			chan.setUser(new User({nick: "astorije"}, prefixLookup));
			chan.setUser(new User({nick: "xPaw"}, prefixLookup));
			chan.setUser(new User({nick: "Max-P", modes: ["o"]}, prefixLookup));

			expect(getUserNames(chan)).to.deep.equal([
				"Max-P",
				"YaManicKill",
				"astorije",
				"JocelynD",
				"xPaw",
			]);
		});

		it("should be case-insensitive", function () {
			const chan = new Chan();
			["aB", "Ad", "AA", "ac"].forEach((nick) =>
				chan.setUser(new User({nick}, prefixLookup))
			);

			expect(getUserNames(chan)).to.deep.equal(["AA", "aB", "ac", "Ad"]);
		});

		it("should parse special characters successfully", function () {
			const chan = new Chan();
			[
				"[foo",
				"]foo",
				"(foo)",
				"{foo}",
				"<foo>",
				"_foo",
				"@foo",
				"^foo",
				"&foo",
				"!foo",
				"+foo",
				"Foo",
			].forEach((nick) => chan.setUser(new User({nick}, prefixLookup)));

			expect(getUserNames(chan)).to.deep.equal([
				"!foo",
				"&foo",
				"(foo)",
				"+foo",
				"<foo>",
				"@foo",
				"[foo",
				"]foo",
				"^foo",
				"_foo",
				"Foo",
				"{foo}",
			]);
		});
	});

	describe("#getFilteredClone(lastActiveChannel, lastMessage)", function () {
		it("should keep necessary properties", function () {
			const chan = new Chan();

			expect(chan.getFilteredClone()).to.be.an("object").that.has.all.keys(
				"firstUnread",
				"highlight",
				"id",
				"key",
				"messages",
				"muted",
				"totalMessages",
				"name",
				"state",
				"topic",
				"type",
				"unread",
				"historyLoaded",
				"historySync",
				"pinned",
				"lastActivity",
				// the following are there in special cases, need to fix the types
				"isOnline",
				"userAway",
				"num_users",
				"special",
				"closed",
				"data",
				"groups"
			);
		});

		it("should send only last message for non active channel", function () {
			const chan = new Chan({
				id: 1337,
				messages: [
					new Msg({id: 10}),
					new Msg({id: 11}),
					new Msg({id: 12}),
					new Msg({id: 13}),
				],
			});

			expect(chan.id).to.equal(1337);

			const messages = chan.getFilteredClone(999).messages;

			expect(messages).to.have.lengthOf(1);
			expect(messages[0].id).to.equal(13);
		});

		it("should send more messages for active channel", function () {
			const chan = new Chan({
				id: 1337,
				messages: [
					new Msg({id: 10}),
					new Msg({id: 11}),
					new Msg({id: 12}),
					new Msg({id: 13}),
				],
			});

			expect(chan.id).to.equal(1337);

			const messages = chan.getFilteredClone(1337).messages;

			expect(messages).to.have.lengthOf(4);
			expect(messages[0].id).to.equal(10);
			expect(messages[3].id).to.equal(13);

			expect(chan.getFilteredClone(true).messages).to.have.lengthOf(4);
		});

		it("should only send new messages", function () {
			const chan = new Chan({
				id: 1337,
				messages: [
					new Msg({id: 10}),
					new Msg({id: 11}),
					new Msg({id: 12}),
					new Msg({id: 13}),
					new Msg({id: 14}),
					new Msg({id: 15}),
				],
			});

			expect(chan.id).to.equal(1337);

			const clone = chan.getFilteredClone(1337, 12);

			expect(clone.historySync).to.equal("delta");
			expect(clone.messages.map((m) => m.id)).to.deep.equal([13, 14, 15]);
		});

		it("marks a first load as a reset", function () {
			const chan = new Chan({messages: [new Msg({id: 10})]});

			expect(chan.getFilteredClone(true).historySync).to.equal("reset");
			expect(chan.getFilteredClone(0, -1).historySync).to.equal("reset");
		});

		it("sends an empty delta when nothing was missed", function () {
			const chan = new Chan({messages: [new Msg({id: 10}), new Msg({id: 11})]});
			const clone = chan.getFilteredClone(0, 11);

			expect(clone.historySync).to.equal("delta");
			expect(clone.messages).to.deep.equal([]);
		});

		it("finds missed messages played back among older ones", function () {
			// A bouncer's playback is put where its time belongs, with new ids
			const messages = [
				new Msg({id: 10}),
				new Msg({id: 21}),
				new Msg({id: 11}),
				new Msg({id: 22}),
				new Msg({id: 12}),
			];
			const clone = new Chan({messages}).getFilteredClone(0, 20);

			expect(clone.historySync).to.equal("delta");
			expect(clone.messages.map((m) => m.id)).to.deep.equal([21, 22]);
		});

		it("sends exactly a page of missed messages as a delta", function () {
			const messages = Array.from({length: 150}, (_, i) => new Msg({id: i + 1}));
			const clone = new Chan({messages}).getFilteredClone(0, 50);

			expect(clone.historySync).to.equal("delta");
			expect(clone.messages).to.deep.equal(messages.slice(50));
		});

		it("resets to the newest page, whole, when more than a page was missed", function () {
			const messages = Array.from({length: 130}, (_, i) => new Msg({id: 1000 + i}));
			messages.splice(25, 0, new Msg({id: 1}));
			// Held by the client already, but inside the newest page: it must
			// not be left out, or replacing would lose it
			messages.splice(100, 0, new Msg({id: 2}));
			messages.push(new Msg({id: 2000}));
			const chan = new Chan({messages});
			const clone = chan.getFilteredClone(0, 999);

			expect(clone.historySync).to.equal("reset");
			expect(clone.messages).to.deep.equal(messages.slice(-100));
			expect(clone.messages.map((m) => m.id)).to.include(2);
			expect(chan.getFilteredClone(0, 2000).messages).to.deep.equal([]);
		});
	});

	describe("#requestPlayback(client, network, connectedAt)", function () {
		const connectedAt = 1700000100000;

		function setup(opts: {
			cap?: boolean | string;
			connected?: boolean;
			stored?: Msg[];
			clearedAt?: number;
			// The default: a bouncer, already in the channels
			bouncer?: "znc" | "soju" | null;
		}) {
			const raw: string[][] = [];
			const enabled = opts.cap === true ? "znc.in/playback" : opts.cap;
			const net = {
				name: "znc",
				uuid: "net",
				serverOptions: {
					software: {bouncer: opts.bouncer === undefined ? "znc" : opts.bouncer},
				},
				irc: {
					connected: opts.connected ?? true,
					network: {
						cap: {isEnabled: (cap: string) => !!enabled && cap === enabled},
						supports: (token: string) => (token === "CHATHISTORY" ? "1000" : false),
					},
					raw: (...args: string[]) => raw.push(args),
				},
			} as unknown as Network;
			const client = {
				getHistoryClearedAt: () => opts.clearedAt ?? 0,
				messageProvider: opts.stored
					? {
							getMessagesBefore(
								_n: string,
								_c: string,
								before: number,
								limit: number
							) {
								const older = opts.stored!.filter((m) => m.time.getTime() < before);
								return Promise.resolve(older.slice(-limit));
							},
						}
					: undefined,
			} as unknown as Client;
			return {raw, network: net, client};
		}

		it("should play back from the newest message stored before connecting", async function () {
			const {
				raw,
				network: net,
				client,
			} = setup({
				cap: true,
				stored: [
					new Msg({time: new Date(1700000000500)}),
					// This connection's join, stored before the read
					new Msg({type: MessageType.JOIN, time: new Date(connectedAt + 200)}),
				],
			});

			await new Chan({name: "#chan"}).requestPlayback(client, net, connectedAt);

			expect(raw).to.deep.equal([["ZNC", "*playback", "PLAY", "#chan", "1700000000"]]);
		});

		it("should play back everything when nothing is stored", async function () {
			const {raw, network: net, client} = setup({cap: true, stored: []});

			await new Chan({name: "#chan"}).requestPlayback(client, net, connectedAt);

			expect(raw).to.deep.equal([["ZNC", "*playback", "PLAY", "#chan", "0"]]);
		});

		it("uses the persisted clear time when storage has no messages", async function () {
			const {
				raw,
				network: net,
				client,
			} = setup({
				cap: true,
				stored: [],
				clearedAt: 1700000000500,
			});

			await new Chan({name: "#chan"}).requestPlayback(client, net, connectedAt);

			expect(raw).to.deep.equal([["ZNC", "*playback", "PLAY", "#chan", "1700000000"]]);
		});

		it("should play back from the newest message in memory without storage", async function () {
			const {raw, network: net, client} = setup({cap: true});
			const chan = new Chan({
				name: "nick",
				type: ChanType.QUERY,
				messages: [
					new Msg({time: new Date(1700000000000)}),
					new Msg({time: new Date(connectedAt + 200)}),
				],
			});

			await chan.requestPlayback(client, net, connectedAt);

			expect(raw).to.deep.equal([["ZNC", "*playback", "PLAY", "nick", "1700000000"]]);
		});

		it("should not ask without the cap, for the lobby, or once disconnected", async function () {
			const noCap = setup({cap: false, stored: []});
			await new Chan({name: "#chan"}).requestPlayback(
				noCap.client,
				noCap.network,
				connectedAt
			);

			const lobby = setup({cap: true, stored: []});
			await new Chan({name: "znc", type: ChanType.LOBBY}).requestPlayback(
				lobby.client,
				lobby.network,
				connectedAt
			);

			const gone = setup({cap: true, connected: false, stored: []});
			await new Chan({name: "#chan"}).requestPlayback(gone.client, gone.network, connectedAt);

			expect([...noCap.raw, ...lobby.raw, ...gone.raw]).to.deep.equal([]);
		});

		it("asks a chathistory bouncer for the lines after the newest stored one", async function () {
			const {
				raw,
				network: net,
				client,
			} = setup({
				cap: "draft/chathistory",
				stored: [new Msg({time: new Date(1700000000500)})],
			});

			const newest = await new Chan({name: "#chan"}).requestPlayback(
				client,
				net,
				connectedAt
			);

			expect(newest).to.equal(1700000000500);
			expect(raw).to.deep.equal([
				["CHATHISTORY", "AFTER", "#chan", "timestamp=2023-11-14T22:13:20.500Z", "100"],
			]);
		});

		it("asks a chathistory bouncer for its newest lines when nothing is stored", async function () {
			const {raw, network: net, client} = setup({cap: "draft/chathistory", stored: []});

			await new Chan({name: "nick", type: ChanType.QUERY}).requestPlayback(
				client,
				net,
				connectedAt
			);

			expect(raw).to.deep.equal([["CHATHISTORY", "LATEST", "nick", "*", "100"]]);
		});

		it("asks a chathistory bouncer from the clear time", async function () {
			const {
				raw,
				network: net,
				client,
			} = setup({cap: "draft/chathistory", stored: [], clearedAt: 1700000000500});

			await new Chan({name: "#chan"}).requestPlayback(client, net, connectedAt);

			expect(raw).to.deep.equal([
				["CHATHISTORY", "AFTER", "#chan", "timestamp=2023-11-14T22:13:20.500Z", "100"],
			]);
		});

		it("asks a server for a channel's lines once it is joined again", async function () {
			const {
				raw,
				network: net,
				client,
			} = setup({
				cap: "draft/chathistory",
				bouncer: null,
				stored: [new Msg({time: new Date(1700000000500)})],
			});
			const chan = new Chan({name: "#chan"});
			const query = new Chan({name: "nick", type: ChanType.QUERY});

			await chan.requestPlayback(client, net, connectedAt);
			await query.requestPlayback(client, net, connectedAt);

			// A query has nothing to join
			expect(raw).to.deep.equal([
				["CHATHISTORY", "AFTER", "nick", "timestamp=2023-11-14T22:13:20.500Z", "100"],
			]);

			chan.state = ChanState.JOINED;
			chan.requestDeferredPlayback(client, net);
			chan.requestDeferredPlayback(client, net);

			expect(raw.slice(1)).to.deep.equal([
				["CHATHISTORY", "AFTER", "#chan", "timestamp=2023-11-14T22:13:20.500Z", "100"],
			]);
		});
	});
});

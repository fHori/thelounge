import {expect} from "chai";
import IrcFramework from "irc-framework";
import type Client from "../../server/client.js";
import Chan from "../../server/models/chan.js";
import Config from "../../server/config.js";
import Network from "../../server/models/network.js";
import User from "../../server/models/user.js";
import type Msg from "../../server/models/msg.js";
import {ChanState, ChanType} from "../../shared/types/chan.js";
import {MessageType} from "../../shared/types/msg.js";
import away from "../../server/plugins/irc-events/away.js";
import chghost from "../../server/plugins/irc-events/chghost.js";
import join from "../../server/plugins/irc-events/join.js";
import kick from "../../server/plugins/irc-events/kick.js";
import mode from "../../server/plugins/irc-events/mode.js";
import nick from "../../server/plugins/irc-events/nick.js";
import part from "../../server/plugins/irc-events/part.js";
import quit from "../../server/plugins/irc-events/quit.js";
import topic from "../../server/plugins/irc-events/topic.js";

// Exported by irc-framework, missing from its types
const parseLine = (IrcFramework as unknown as {ircLineParser: (line: string) => unknown})
	.ircLineParser;

type Emitted = {event: string; data: unknown};

function setup() {
	const irc = new IrcFramework.Client({});
	irc.user.nick = "me";
	irc.network.cap.enabled = [
		"batch",
		"server-time",
		"message-tags",
		"multi-prefix",
		"draft/chathistory",
		"draft/event-playback",
	];
	(irc.network.options as {PREFIX: unknown}).PREFIX = [
		{symbol: "@", mode: "o"},
		{symbol: "+", mode: "v"},
	];

	const chan = new Chan({name: "#test", state: ChanState.JOINED, topic: "live topic"});
	const query = new Chan({name: "carol", type: ChanType.QUERY});
	const network = new Network({host: "example.com", nick: "me", channels: [chan, query]});
	network.serverOptions.PREFIX.update(irc.network.options.PREFIX as never);
	network.irc = irc;

	const users = {
		me: new User({nick: "me"}),
		alice: new User({nick: "alice"}),
		bob: new User({nick: "bob"}),
	};
	users.alice.modes = ["@"];
	users.alice.hostname = "live.host";
	users.bob.away = "";
	Object.values(users).forEach((u) => chan.setUser(u));

	const emitted: Emitted[] = [];
	let aggregated = 0;
	const client = {
		idMsg: 1,
		attachedClients: {},
		messageStorage: [],
		mentions: [],
		config: {clientSettings: {}},
		emit(event: string, data: unknown) {
			emitted.push({event, data});
		},
		save() {},
		usersChanged(c: Chan) {
			emitted.push({event: "users", data: {chan: c.id}});
		},
		part(_network: Network, c: Chan) {
			emitted.push({event: "part", data: {chan: c.id}});
		},
		createChannel(attr: Partial<Chan>) {
			emitted.push({event: "createChannel", data: attr});
			return new Chan(attr);
		},
		getHistoryClearedAt: () => 0,
		massEventAggregator: {
			processMessage() {
				aggregated++;
				return false;
			},
		},
	};

	for (const handler of [away, chghost, join, kick, mode, nick, part, quit, topic]) {
		handler.call(
			client as unknown as Client,
			irc as unknown as Parameters<typeof handler>[0],
			network as Parameters<typeof handler>[1]
		);
	}

	const dispatcher = (irc as unknown as {command_handler: {dispatch(m: unknown): void}})
		.command_handler;
	const send = (lines: string[]) => lines.forEach((line) => dispatcher.dispatch(parseLine(line)));

	return {irc, chan, query, network, users, emitted, send, aggregated: () => aggregated};
}

const t = (s: number) => `2026-12-01T10:00:${String(s).padStart(2, "0")}.000Z`;
const tag = (s: number, id = `m${s}`) => `@batch=h;time=${t(s)};msgid=${id}`;

const channelReplay = [
	"BATCH +h chathistory #test",
	`${tag(1)} :carol!c@h JOIN #test`,
	`${tag(2)} :alice!a@h NICK alice2`,
	`${tag(3)} :alice!a@h TOPIC #test :old topic`,
	`${tag(4)} :alice!a@h MODE #test +ok bob secret`,
	`${tag(5)} :alice!a@h MODE #test -o alice`,
	`${tag(6)} :bob!b@h PART #test :bye`,
	`${tag(7)} :alice!a@h QUIT :gone`,
	`${tag(8)} :alice!a@h KICK #test bob :out`,
	`${tag(9)} :me!m@h NICK me2`,
	`${tag(10)} :alice!a@h CHGHOST a old.host`,
	`${tag(11)} :me!m@h PART #test`,
	`${tag(12)} :me!m@h KICK #test me :bye`,
	`${tag(13)} :me!m@h JOIN #elsewhere`,
	"BATCH -h",
];

describe("draft/event-playback", function () {
	let wasPublic: boolean;

	// Messages are kept in memory outside public mode only
	beforeEach(function () {
		wasPublic = Config.values.public;
		Config.values.public = false;
	});

	afterEach(function () {
		Config.values.public = wasPublic;
	});

	it("adds replayed events as history without touching live state", function () {
		const {irc, chan, network, users, emitted, send, aggregated} = setup();

		send(channelReplay);

		// Live state as it was
		expect([...chan.users.keys()]).to.deep.equal(["me", "alice", "bob"]);
		expect(users.alice.modes).to.deep.equal(["@"]);
		expect(users.bob.modes).to.deep.equal([]);
		expect(users.alice.hostname).to.equal("live.host");
		expect(chan.topic).to.equal("live topic");
		expect(chan.key).to.equal("");
		expect(chan.state).to.equal(ChanState.JOINED);
		expect(irc.user.nick).to.equal("me");
		expect(network.nick).to.equal("me");
		expect(network.channels.map((c) => c.name)).to.deep.equal([
			"example.com",
			"#test",
			"carol",
		]);
		expect(aggregated()).to.equal(0);

		// Only messages went to the browser: no user list, topic, nick,
		// channel state, part or join
		expect([...new Set(emitted.map((e) => e.event))]).to.deep.equal(["msg"]);

		// History, with the server's time and msgid
		const msgs = chan.messages;
		expect(msgs.map((m) => m.type)).to.deep.equal([
			MessageType.JOIN,
			MessageType.NICK,
			MessageType.TOPIC,
			MessageType.MODE,
			MessageType.MODE,
			MessageType.PART,
			MessageType.QUIT,
			MessageType.KICK,
			MessageType.NICK,
			MessageType.CHGHOST,
			MessageType.PART,
			MessageType.KICK,
		]);
		expect(msgs.map((m) => m.msgid)).to.deep.equal(
			[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((s) => `m${s}`)
		);
		expect(msgs[0].time.toISOString()).to.equal(t(1));
		expect(msgs.every((m) => m.replayed)).to.equal(true);
		expect(msgs[2].text).to.equal("old topic");
		// Our own old kick is no highlight now
		expect(msgs[11].highlight).to.equal(false);
		expect(chan.highlight).to.equal(0);
	});

	it("drops events replayed again after a reconnect", function () {
		const {chan, send} = setup();

		send(channelReplay);
		send(channelReplay);

		expect(chan.messages).to.have.length(12);
	});

	it("keeps away state of a private conversation", function () {
		const {query, send, emitted} = setup();
		query.userAway = null;

		send([
			"BATCH +h chathistory carol",
			`${tag(1)} :carol!c@h AWAY :lunch`,
			`${tag(2)} :carol!c@h NICK carol2`,
			"BATCH -h",
		]);

		expect(query.userAway).to.equal(null);
		expect(query.name).to.equal("carol");
		expect(query.messages.map((m: Msg) => m.type)).to.deep.equal([
			MessageType.AWAY,
			MessageType.NICK,
		]);
		expect(emitted.map((e) => e.event)).to.deep.equal(["msg", "msg"]);
	});

	it("still handles the same events live", function () {
		const {irc, chan, network, send, emitted} = setup();

		send([
			`@time=${t(20)} :bob!b@h PART #test :bye`,
			`@time=${t(21)} :alice!a@h TOPIC #test :new topic`,
			`@time=${t(22)} :me!m@h NICK me2`,
		]);

		expect([...chan.users.keys()]).to.deep.equal(["alice", "me2"]);
		expect(chan.topic).to.equal("new topic");
		expect(irc.user.nick).to.equal("me2");
		expect(network.nick).to.equal("me2");
		expect(chan.messages.some((m) => m.replayed)).to.equal(false);
		expect(emitted.map((e) => e.event)).to.include.members(["topic", "nick"]);
	});
});

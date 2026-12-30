import {EventEmitter} from "events";
import {expect} from "chai";
import type Client from "../../../server/client.js";
import Chan from "../../../server/models/chan.js";
import Config from "../../../server/config.js";
import Network from "../../../server/models/network.js";
import User from "../../../server/models/user.js";
import Prefix from "../../../server/models/prefix.js";
import message from "../../../server/plugins/irc-events/message.js";
import {compileHighlightRegex} from "../../../server/highlights.js";
import {compileNickMatcher} from "../../../shared/previewBlocklist.js";
import {ChanState, ChanType} from "../../../shared/types/chan.js";
import {READ_MARKER_CAP} from "../../../server/plugins/readMarker.js";

type Pushed = {title: string; body: string};

type HighlightLists = {
	global?: string;
	globalExceptions?: string;
	network?: string;
	networkExceptions?: string;
	ignoreGlobal?: boolean;
	ignoreNicks?: string;
	globalIgnoreNicks?: string;
};

function setup(notifyAllMessages?: boolean, highlights: HighlightLists = {}) {
	const isEnabled: (name: string) => boolean = () => false;
	const irc = Object.assign(new EventEmitter(), {
		user: {nick: "me"},
		network: {cap: {isEnabled}},
	});
	const chan = new Chan({name: "#test", state: ChanState.JOINED});
	const network = new Network({host: "example.com", channels: [chan]});
	network.highlightRegex = /\bme\b/i;
	network.customHighlightRegex = compileHighlightRegex(highlights.network);
	network.customHighlightExceptionRegex = compileHighlightRegex(highlights.networkExceptions);
	network.ignoreGlobalHighlights = !!highlights.ignoreGlobal;
	network.highlightIgnoreMatcher = compileNickMatcher(highlights.ignoreNicks);

	const pushed: Pushed[] = [];
	const client = {
		idMsg: 1,
		getHistoryClearedAt: () => 0,
		attachedClients: {},
		messageStorage: [],
		mentions: [],
		config: {clientSettings: {notifyAllMessages}},
		highlightRegex: compileHighlightRegex(highlights.global),
		highlightExceptionRegex: compileHighlightRegex(highlights.globalExceptions),
		highlightIgnoreMatcher: compileNickMatcher(highlights.globalIgnoreNicks),
		manager: {
			webPush: {
				push(_client: unknown, payload: Pushed) {
					pushed.push(payload);
				},
			},
		},
		saved: 0,
		createChannel: (attr: Partial<Chan>) => new Chan(attr),
		save() {
			client.saved++;
		},
		emit() {},
	};

	message.call(
		client as unknown as Client,
		irc as unknown as Parameters<typeof message>[0],
		network as Parameters<typeof message>[1]
	);

	const say = (text: string, extra: Record<string, unknown> = {}) =>
		irc.emit("privmsg", {nick: "bob", target: "#test", message: text, ...extra});

	return {irc, chan, network, client, pushed, say};
}

describe("message event ZNC playback", function () {
	it("discards replay through the clear time and keeps later messages", function () {
		const {irc, client, say} = setup();
		const messages: string[] = [];
		Object.assign(client, {
			emit(event: string, data: {msg: {text: string}}) {
				if (event === "msg") {
					messages.push(data.msg.text);
				}
			},
		});
		const clearedAt = Date.now() - 500;
		irc.network.cap.isEnabled = (cap) => cap === "znc.in/playback";
		client.getHistoryClearedAt = () => clearedAt;

		say("cleared history", {time: clearedAt});
		say("new history", {time: clearedAt + 1});

		expect(messages).to.deep.equal(["new history"]);
	});
});

describe("message event web push", function () {
	it("pushes highlights only by default", function () {
		const {pushed, say} = setup();

		say("hello everyone");
		say("hello me");

		expect(pushed.map((p) => p.body)).to.deep.equal(["bob: hello me"]);
	});

	it("pushes every message when notify for all messages is on", function () {
		const {pushed, say} = setup(true);

		say("hello everyone");

		expect(pushed).to.have.lengthOf(1);
		expect(pushed[0]).to.include({title: "#test", body: "bob: hello everyone"});
	});

	it("still leaves out own, muted, old and non-message lines", function () {
		const {irc, chan, pushed, say} = setup(true);

		say("my own line", {nick: "me"});
		say("from the bouncer buffer", {time: Date.now() - 60 * 60 * 1000});
		irc.emit("notice", {nick: "bob", target: "#test", message: "a notice"});
		chan.muted = true;
		say("in a muted channel");

		expect(pushed).to.have.lengthOf(0);
	});

	it("leaves out mentions already read on another client", function () {
		const {chan, pushed, say} = setup();
		const now = Date.now();
		chan.readMarker = now - 1000;

		// Played back by the bouncer, read on the phone meanwhile
		say("hello me", {time: now - 60 * 1000});
		expect(pushed).to.have.lengthOf(0);

		say("hello me again", {time: now});
		expect(pushed.map((p) => p.body)).to.deep.equal(["bob: hello me again"]);
	});
});

describe("message event read marker", function () {
	it("asks for the marker of a conversation that starts mid-session", function () {
		const {irc, network, client} = setup();
		const raw: string[][] = [];
		Object.assign(irc, {
			connection: {registered: 1},
			network: {cap: {isEnabled: (name: string) => name === READ_MARKER_CAP}},
			raw: (...args: string[]) => raw.push(args),
		});
		network.irc = irc as unknown as Network["irc"];

		irc.emit("privmsg", {nick: "carol", target: "me", message: "while you were away"});

		expect(network.getChannel("carol")?.type).to.equal(ChanType.QUERY);
		expect(raw).to.deep.include(["MARKREAD", "carol"]);
		// The new query, then the time of its first message
		expect(client.saved).to.be.at.least(1);
	});
});

describe("message event custom highlights", function () {
	// Only highlights get pushed by default, so the pushes show what was highlighted
	const highlighted = (highlights: HighlightLists, lines: string[]) => {
		const {pushed, say} = setup(false, highlights);

		lines.forEach((line) => say(line));

		// Pushes after the first say "… and N other messages" on later lines
		return pushed.map((p) => p.body.split("\n")[0].replace(/^bob: /, ""));
	};

	it("highlights words from the network's own list", function () {
		expect(
			highlighted({network: "deploy, oncall"}, ["the deploy is done", "lunch?"])
		).to.deep.equal(["the deploy is done"]);
	});

	it("uses the global list and the network list together", function () {
		expect(
			highlighted({global: "release", network: "deploy"}, [
				"release time",
				"deploy time",
				"nap time",
			])
		).to.deep.equal(["release time", "deploy time"]);
	});

	it("lets the network's exceptions cancel a global highlight", function () {
		expect(
			highlighted({global: "release", networkExceptions: "release notes"}, [
				"release time",
				"see the release notes",
			])
		).to.deep.equal(["release time"]);
	});

	it("lets the network's exceptions cancel a nick highlight", function () {
		expect(highlighted({networkExceptions: "bot"}, ["hello me", "bot: ping me"])).to.deep.equal(
			["hello me"]
		);
	});

	it("skips global highlights on a network that opts out", function () {
		expect(
			highlighted({global: "release", network: "deploy", ignoreGlobal: true}, [
				"release time",
				"deploy time",
				"hello me",
			])
		).to.deep.equal(["deploy time", "hello me"]);
	});

	it("keeps global exceptions on a network that opts out of global highlights", function () {
		expect(
			highlighted({globalExceptions: "bot", ignoreGlobal: true}, ["hello me", "bot: ping me"])
		).to.deep.equal(["hello me"]);
	});

	it("still applies global exceptions to the network's highlights", function () {
		expect(
			highlighted({network: "deploy", globalExceptions: "dry run"}, [
				"deploy now",
				"deploy dry run",
			])
		).to.deep.equal(["deploy now"]);
	});

	describe("from ignored nicks", function () {
		const highlightsFrom = (ignoreNicks: string, lines: [string, string][]) => {
			const {pushed, irc} = setup(false, {global: "release", ignoreNicks});

			lines.forEach(([nick, text]) =>
				irc.emit("privmsg", {nick, target: "#test", message: text})
			);

			return pushed.map((p) => p.body.split("\n")[0]);
		};

		it("never highlights, by nick, word or wildcard", function () {
			expect(
				highlightsFrom("MouseBot, spam*", [
					["mousebot", "hello me"],
					["mousebot", "release time"],
					["spammer", "hello me"],
					["bob", "hello me"],
				])
			).to.deep.equal(["bob: hello me"]);
		});

		it("uses the global list and the network list together", function () {
			const {pushed, irc} = setup(false, {
				globalIgnoreNicks: "mousebot",
				ignoreNicks: "spammer",
				ignoreGlobal: true,
			});

			for (const nick of ["mousebot", "spammer", "bob"]) {
				irc.emit("privmsg", {nick, target: "#test", message: "hello me"});
			}

			// Ignoring global highlight words leaves the global ignore list on
			expect(pushed.map((p) => p.body.split("\n")[0])).to.deep.equal(["bob: hello me"]);
		});

		it("never highlights a reply to one of ours", function () {
			// Public mode, as the test config has it, keeps no messages to reply to
			const wasPublic = Config.values.public;
			Config.values.public = false;

			try {
				const {irc, chan} = setup(false, {ignoreNicks: "mousebot"});
				const send = (nick: string, text: string, tags: Record<string, string>) =>
					irc.emit("privmsg", {nick, target: "#test", message: text, tags});

				send("me", "hi", {msgid: "a"});
				send("mousebot", "hi back", {msgid: "b", "+reply": "a"});
				send("bob", "hi too", {msgid: "c", "+reply": "a"});

				expect(chan.messages.map((m) => m.highlight)).to.deep.equal([false, false, true]);
			} finally {
				Config.values.public = wasPublic;
			}
		});

		it("never highlights a bridged message from them", function () {
			expect(
				highlightsFrom("alice", [
					["willie", "\x0309[SB]\x03 alice: hello me"],
					["willie", "\x0309[SB]\x03 carol: hello me"],
				])
			).to.have.length(1);
		});
	});
});

describe("message event msgid", function () {
	// Public mode, as the test config has it, keeps no messages in memory
	let wasPublic: boolean;

	beforeEach(function () {
		wasPublic = Config.values.public;
		Config.values.public = false;
	});

	afterEach(function () {
		Config.values.public = wasPublic;
	});

	const tagged = (msgid: string, tags: Record<string, string> = {}) => ({
		tags: {msgid, ...tags},
	});

	it("drops a message played back with a msgid the channel already has", function () {
		const {network, pushed, say} = setup(true);
		const chan = network.getChannel("#test")!;

		say("hello", tagged("a"));
		say("hello", tagged("a"));
		say("hello", tagged("b"));

		expect(chan.messages.map((m) => m.msgid)).to.deep.equal(["a", "b"]);
		expect(pushed).to.have.lengthOf(2);
	});

	describe("played back without a msgid", function () {
		const second = Date.parse("2026-12-03T11:37:14.000Z");
		const history = (id: string, time = second) => ({
			time,
			batch: {id, type: "chathistory", params: ["#test"]},
		});

		it("drops a line the channel already has from that second", function () {
			const {network, say} = setup();
			const chan = network.getChannel("#test")!;

			say("did you help test it?", {...tagged("live"), time: second + 420});
			say("did you help test it?", history("1"));

			expect(chan.messages.map((m) => m.msgid)).to.deep.equal(["live"]);
		});

		it("drops it when the live line had no msgid either", function () {
			const {network, say} = setup();
			const chan = network.getChannel("#test")!;

			say("hi", {time: second});
			say("hi", history("1"));

			expect(chan.messages).to.have.lengthOf(1);
		});

		it("keeps a line from another second, sender or text", function () {
			const {network, say} = setup();
			const chan = network.getChannel("#test")!;

			say("hi", {...tagged("live"), time: second});
			say("hi", history("1", second + 1000));
			say("hi", {...history("1"), nick: "carol"});
			say("hello", history("1"));

			expect(chan.messages).to.have.lengthOf(4);
		});

		it("keeps both of two identical lines in one playback", function () {
			const {network, say} = setup();
			const chan = network.getChannel("#test")!;

			say("lol", history("1"));
			say("lol", history("1"));
			// A later playback of the same lines repeats them
			say("lol", history("2"));

			expect(chan.messages).to.have.lengthOf(2);
		});

		it("keeps a live line without a msgid", function () {
			const {network, say} = setup();
			const chan = network.getChannel("#test")!;

			say("lol", {time: second});
			say("lol", {time: second + 300});

			expect(chan.messages).to.have.lengthOf(2);
		});
	});

	it("fills in the parent of a reply", function () {
		const {network, say} = setup();
		const chan = network.getChannel("#test")!;

		say("the question", {...tagged("parent"), nick: "me"});
		say("the answer", tagged("reply", {"+reply": "parent"}));

		const reply = chan.messages[1];
		expect(reply.replyTo).to.equal("parent");
		expect(reply.replyToNick).to.equal("me");
		expect(reply.replyToText).to.equal("the question");
		// A reply to one of ours highlights
		expect(reply.highlight).to.equal(true);
	});

	it("reads the pre-ratification +draft/reply tag too", function () {
		const {network, say} = setup();
		const chan = network.getChannel("#test")!;

		say("the question", tagged("parent"));
		say("the answer", tagged("reply", {"+draft/reply": "parent"}));

		expect(chan.messages[1].replyTo).to.equal("parent");
		expect(chan.messages[1].replyToText).to.equal("the question");
	});
});

describe("message event channel-context", function () {
	// Which window each message was shown in
	const whisper = (context: ReturnType<typeof setup>) => {
		const shownIn: string[] = [];
		const push = vi.spyOn(Chan.prototype, "pushMessage").mockImplementation(function (
			this: Chan
		) {
			shownIn.push(this.name);
		});

		try {
			context.irc.emit("privmsg", {
				nick: "bob",
				target: "me",
				message: "psst",
				tags: {"+channel-context": "#test"},
			});
		} finally {
			push.mockRestore();
		}

		return shownIn;
	};

	it("shows the message in the channel when the sender is in it", function () {
		const context = setup();
		context.chan.setUser(new User({nick: "bob"}, new Prefix([])));

		expect(whisper(context)).to.deep.equal(["#test"]);
	});

	it("keeps the message in a query when the sender is not in the channel", function () {
		expect(whisper(setup())).to.deep.equal(["bob"]);
	});
});

describe("message to a channel we weren't told we joined", function () {
	const setupRaw = () => {
		const made = setup();
		const raw: string[][] = [];
		const who: string[] = [];
		Object.assign(made.irc, {
			raw: (...args: string[]) => raw.push(args),
			who: (name: string) => who.push(name),
		});
		made.network.irc = made.irc as unknown as Network["irc"];
		return {...made, raw, who};
	};

	it("opens it as a channel and asks who is there", function () {
		const {network, client, say, raw, who} = setupRaw();
		const messages: {text: string; highlight: boolean}[] = [];
		Object.assign(client, {
			emit(event: string, data: {msg: {text: string; highlight: boolean}}) {
				if (event === "msg") {
					messages.push(data.msg);
				}
			},
		});
		say("hello", {target: "#spam"});

		const chan = network.getChannel("#spam")!;
		expect(chan.type).to.equal(ChanType.CHANNEL);
		expect(chan.state).to.equal(ChanState.JOINED);
		expect(messages).to.have.length(1);
		expect(messages[0].text).to.equal("hello");
		expect(!!messages[0].highlight).to.equal(false);
		expect(raw).to.deep.equal([
			["MODE", "#spam"],
			["NAMES", "#spam"],
		]);
		expect(who).to.deep.equal(["#spam"]);

		say("again", {target: "#spam"});
		expect(raw).to.have.length(2);
	});

	it("marks one in the list as joined and asks who is there", function () {
		const {network, client, chan, say, raw, who} = setupRaw();
		const states: unknown[] = [];
		Object.assign(client, {
			emit: (event: string, data: unknown) => event === "channel:state" && states.push(data),
		});
		chan.state = ChanState.PARTED;

		say("hello", {nick: "me"});
		say("earlier", {batch: {id: "1", type: "chathistory"}});
		expect(chan.state).to.equal(ChanState.PARTED);

		say("hello");
		say("again");
		expect(network.getChannel("#test")!.state).to.equal(ChanState.JOINED);
		expect(states).to.deep.equal([{chan: chan.id, state: ChanState.JOINED}]);
		expect(raw).to.deep.equal([
			["MODE", "#test"],
			["NAMES", "#test"],
		]);
		expect(who).to.deep.equal(["#test"]);
	});

	it("doesn't take our own message for being in there", function () {
		const {network, say, raw} = setupRaw();
		say("hello", {nick: "me", target: "#spam"});

		const chan = network.getChannel("#spam")!;
		expect(chan.type).to.equal(ChanType.CHANNEL);
		expect(chan.state).to.equal(ChanState.PARTED);
		expect(raw).to.deep.equal([]);
	});

	it("still opens people as private conversations", function () {
		const {network, say, raw} = setupRaw();
		say("hello", {target: "me"});
		expect(network.getChannel("bob")?.type).to.equal(ChanType.QUERY);
		expect(raw).to.deep.equal([]);
	});
});

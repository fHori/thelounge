import {expect} from "chai";
import {vi} from "vitest";
import {EventEmitter} from "events";
import IrcFramework from "irc-framework";
import util from "../util";
import type Client from "../../server/client";
import Chan from "../../server/models/chan";
import User from "../../server/models/user";
import Config from "../../server/config";
import storage from "../../server/plugins/storage";
import avatars, {MAX_BYTES} from "../../server/plugins/metadataAvatars";
import {ensureNames} from "../../server/plugins/lazyNames";
import metadataEvents from "../../server/plugins/irc-events/metadata";
import {
	expectReplies,
	filterMetadataCaps,
	flushUpdate,
	keysToSubscribe,
	lookupUser,
	metadataErrorsWanted,
	metadataFor,
	parseMetadataCap,
	SUBSCRIBE_KEYS,
	trackAvatars,
} from "../../server/plugins/metadata";
import {
	avatarUrl,
	cleanText,
	foldName,
	hexColor,
	safeUrl,
	userTextFields,
} from "../../shared/metadata";
import {ChanState, ChanType} from "../../shared/types/chan";

// Exported by irc-framework, missing from its types
const parseLine = (IrcFramework as unknown as {ircLineParser: (line: string) => unknown})
	.ircLineParser;

type Emitted = {
	target: string;
	key: string;
	value: string | null;
	push: boolean;
	batch: {type: string; params: string[]};
	metadata?: Record<string, string>;
	[key: string]: unknown;
};

type CommandHandler = {
	on(event: "all", fn: (name: string, data: Emitted) => void): void;
	dispatch(message: unknown): void;
};

function frameworkClient() {
	const client = new IrcFramework.Client({}) as unknown as {command_handler: CommandHandler};
	const events: Array<[string, Emitted]> = [];
	client.command_handler.on("all", (name, data) => events.push([name, data]));

	const feed = (...lines: string[]) => {
		lines.forEach((line) => client.command_handler.dispatch(parseLine(line)));
	};

	const of = (name: string): Emitted[] =>
		events.filter(([n]) => n === name).map(([, data]) => data);

	return {feed, of};
}

describe("IRCv3 metadata", function () {
	describe("capability", function () {
		it("reads the capability value", function () {
			expect(parseMetadataCap("before-connect,max-subs=100,max-keys=20")).to.deep.equal({
				beforeConnect: true,
				maxSubs: 100,
				maxKeys: 20,
				maxValueBytes: null,
			});
			expect(parseMetadataCap("max-keys=0,max-value-bytes=1,foo=bar,baz")).to.deep.equal({
				beforeConnect: false,
				maxSubs: null,
				maxKeys: 0,
				maxValueBytes: 1,
			});
			expect(parseMetadataCap(undefined).maxSubs).to.equal(null);
			expect(parseMetadataCap("max-subs=lots").maxSubs).to.equal(null);
		});

		it("subscribes within max-subs", function () {
			expect(keysToSubscribe(parseMetadataCap("max-subs=2"))).to.deep.equal([
				"avatar",
				"display-name",
			]);
			expect(keysToSubscribe(parseMetadataCap("max-subs=0"))).to.deep.equal([]);
			expect(keysToSubscribe(parseMetadataCap(""))).to.deep.equal(SUBSCRIBE_KEYS);
		});

		it("asks for one metadata capability, only with the experiment on", function () {
			const both = new Map([
				["draft/metadata-2", ""],
				["draft/metadata-3", ""],
			]);
			const requested = ["batch", "draft/metadata-3", "draft/metadata-2"];

			expect(filterMetadataCaps(requested, both, false)).to.deep.equal(["batch"]);
			expect(filterMetadataCaps(requested, both, true)).to.deep.equal([
				"batch",
				"draft/metadata-3",
			]);
			expect(
				filterMetadataCaps(requested, new Map([["draft/metadata-2", ""]]), true)
			).to.deep.equal(["batch", "draft/metadata-2"]);
			expect(filterMetadataCaps(requested, new Map(), true)).to.deep.equal(["batch"]);
		});
	});

	describe("capabilities offered later", function () {
		const offer = (enabled: string[], offered: string, on = true) => {
			const written: string[] = [];
			const irc: any = new IrcFramework.Client({});
			irc.options.cap_request_filter = (names: string[], available: Map<string, string>) =>
				filterMetadataCaps(names, available, on);
			irc.connection.options = irc.options;

			irc.connection.write = (line: string) => {
				written.push(line);
			};

			irc.command_handler.requestExtraCaps(["draft/metadata-3", "draft/metadata-2"]);
			irc.network.cap.enabled = enabled;
			enabled.forEach((name) => {
				irc.network.cap.available.set(name, "");
			});
			irc.command_handler.dispatch(parseLine(`:srv CAP me NEW :${offered}`));
			return written;
		};

		it("go through the request filter too", function () {
			expect(
				offer([], "draft/metadata-2=max-subs=5 setname away-notify", false)
			).to.deep.equal(["CAP REQ :away-notify"]);
			expect(offer([], "draft/metadata-2 draft/metadata-3")).to.deep.equal([
				"CAP REQ :draft/metadata-3",
			]);
			expect(offer(["draft/metadata-3"], "draft/metadata-2")).to.deep.equal([]);
		});

		it("are not asked for when already enabled", function () {
			expect(offer(["draft/metadata-2"], "draft/metadata-2=max-keys=9")).to.deep.equal([]);
		});
	});

	describe("irc-framework replies", function () {
		it("reads Ergo's numeric pushes and replies", function () {
			const {feed, of} = frameworkClient();
			feed(
				":ergo.test 761 * mdB status * :hello there",
				":ergo.test 766 * mdB status :Key deleted",
				":ergo.test 761 me me avatar * https://x.test/b.png",
				":mdB!u@h METADATA #chan url * :https://example.com",
				":mdB!u@h METADATA mdB status *"
			);

			expect(
				of("metadata").map(({target, key, value, push}) => [target, key, value, push])
			).to.deep.equal([
				["mdB", "status", "hello there", true],
				["mdB", "status", null, true],
				["me", "avatar", "https://x.test/b.png", false],
				["#chan", "url", "https://example.com", true],
				["mdB", "status", null, true],
			]);
		});

		it("marks values from a batch with it", function () {
			const {feed, of} = frameworkClient();
			feed(
				":ergo.test BATCH +1 metadata #chan",
				"@batch=1 :ergo.test 761 * mdA pronouns * they/them",
				"@batch=1 :ergo.test 766 me mdA status :Key is not set",
				":ergo.test BATCH -1"
			);

			const [first, second] = of("metadata");
			expect(first).to.include({target: "mdA", value: "they/them", push: false});
			expect(first.batch).to.include({type: "metadata"});
			expect(first.batch.params).to.deep.equal(["#chan"]);
			expect(second).to.include({key: "status", value: null, push: false});
		});

		it("reads subscription replies in both forms", function () {
			const {feed, of} = frameworkClient();
			feed(
				":ergo.test 770 me avatar pronouns",
				":ergo.test 770 me :status bot",
				":ergo.test 771 me bot",
				":ergo.test 772 me avatar pronouns status"
			);

			expect(of("metadata subs")).to.deep.equal([
				{action: "sub", keys: ["avatar", "pronouns"]},
				{action: "sub", keys: ["status", "bot"]},
				{action: "unsub", keys: ["bot"]},
				{action: "list", keys: ["avatar", "pronouns", "status"]},
			]);
		});

		it("reads sync-later with and without a delay", function () {
			const {feed, of} = frameworkClient();
			feed(
				":ergo.test 774 me #big 4",
				":ergo.test 774 * *ALL 0 :Try again later",
				":ergo.test 774 me #big",
				":ergo.test 774 me #big :soon"
			);

			expect(of("metadata sync later")).to.deep.equal([
				{target: "#big", retryAfter: 4},
				{target: "*ALL", retryAfter: 0},
				{target: "#big", retryAfter: null},
				{target: "#big", retryAfter: null},
			]);
		});

		it("adds RPL_WHOISKEYVALUE to the whois reply", function () {
			const {feed, of} = frameworkClient();
			feed(
				":ergo.test 311 me mdB ~u host * :real",
				":ergo.test 760 me mdB pronouns * :they/them",
				":ergo.test 760 me mdB status * :away for lunch",
				":ergo.test 318 me mdB :End of /WHOIS list"
			);

			expect(of("whois")[0].metadata).to.deep.equal({
				pronouns: "they/them",
				status: "away for lunch",
			});
		});

		it("passes FAIL METADATA on as a standard reply", function () {
			const {feed, of} = frameworkClient();
			feed(":ergo.test FAIL METADATA KEY_INVALID avatar :Invalid key");

			expect(of("standard reply")[0]).to.include({command: "METADATA", code: "KEY_INVALID"});
		});
	});

	describe("values", function () {
		it("only takes http(s) addresses without credentials", function () {
			expect(safeUrl("https://example.com/a")).to.equal("https://example.com/a");
			expect(safeUrl("http://example.com/a")).to.equal("http://example.com/a");
			expect(safeUrl("javascript:alert(1)")).to.equal(undefined);
			expect(safeUrl("data:text/html,hi")).to.equal(undefined);
			expect(safeUrl("https://user:pw@example.com/")).to.equal(undefined);
			expect(safeUrl("https://example.com/a b")).to.equal(undefined);
			expect(safeUrl('https://example.com/"><script>')).to.equal(undefined);
			expect(safeUrl("//example.com/a")).to.equal(undefined);
		});

		it("takes https avatars only, with the size filled in", function () {
			expect(avatarUrl("https://example.com/{size}/a.png")).to.equal(
				"https://example.com/160/a.png"
			);
			expect(avatarUrl("http://example.com/a.png")).to.equal(undefined);
			expect(avatarUrl("data:image/svg+xml,<svg/>")).to.equal(undefined);
			expect(avatarUrl("javascript:alert(1)")).to.equal(undefined);
			expect(avatarUrl("https://example.com/" + "a".repeat(2000))).to.equal(undefined);
		});

		it("cleans text to one plain line", function () {
			expect(cleanText("\u0002bold\u000f ‮mirror‬\r\nnext", 64)).to.equal("bold mirror next");
			expect(cleanText("   ", 10)).to.equal(undefined);
			expect(cleanText("abcdef", 4)).to.equal("abc…");
			expect(cleanText(42, 4)).to.equal(undefined);
		});

		it("keeps only known text fields", function () {
			expect(
				userTextFields({
					pronouns: "they/them",
					homepage: "javascript:alert(1)",
					bot: "",
					avatar: "https://example.com/a.png",
					secret: "x",
				})
			).to.deep.equal({pronouns: "they/them", bot: "bot"});
			expect(userTextFields({url: "https://example.com"})).to.deep.equal({
				homepage: "https://example.com/",
			});
		});

		it("reads colours as #rrggbb and nothing else", function () {
			expect(hexColor("#A3E317")).to.equal("#a3e317");
			expect(hexColor(" #fa0 ")).to.equal("#ffaa00");

			for (const value of ["red", "a3e317", "#a3e31", "#a3e317;x:url(//x)", undefined]) {
				expect(hexColor(value)).to.equal(undefined);
			}

			expect(userTextFields({color: "#A3E317"})).to.deep.equal({color: "#a3e317"});
			expect(userTextFields({color: "url(//x)"})).to.deep.equal({});
		});

		it("folds names by casemapping", function () {
			expect(foldName("Nick[]^", "rfc1459")).to.equal("nick{}~");
			expect(foldName("Nick[]^", "strict-rfc1459")).to.equal("nick{}^");
			expect(foldName("Nick[]^", "ascii")).to.equal("nick[]^");
		});
	});

	describe("on a network", function () {
		let client: any;
		let network: any;
		let irc: any;
		let raw: string[][];
		let chan: Chan;
		let updates: any[];
		let caps: string[];

		beforeEach(function () {
			vi.useFakeTimers();
			client = util.createClient();
			client.config.clientSettings.experimentalMetadata = true;
			client.config.clientSettings.showAvatars = false;
			updates = [];
			client.on("metadata:update", (data: any) => updates.push(data));

			raw = [];
			caps = ["draft/metadata-3"];
			irc = Object.assign(new EventEmitter(), {
				user: {nick: "me"},
				connection: {connected: true},
				network: {
					cap: {
						isEnabled: (name: string) => caps.includes(name),
						available: new Map([["draft/metadata-3", "before-connect,max-subs=3"]]),
					},
					supports: (token: string) => (token === "CASEMAPPING" ? "rfc1459" : false),
				},
				raw: (...args: string[]) => raw.push(args),
			});

			network = util.createNetwork();
			network.irc = irc;
			chan = network.channels[1];
			chan.type = ChanType.CHANNEL;
			chan.setUser(new User({nick: "me"}));
			chan.setUser(new User({nick: "Alice"}));
			chan.setUser(new User({nick: "bob"}));

			metadataEvents.call(client, irc, network);
		});

		afterEach(function () {
			vi.useRealTimers();
		});

		const meta = (target: string, key: string, value: string | null, extra = {}) => {
			irc.emit("metadata", {target, key, value, push: true, ...extra});
		};

		it("isn't changed by replayed history", function () {
			const batch = {type: "chathistory", params: ["#chan"]};
			meta("Alice", "status", "here");
			meta("bob", "status", "here");
			chan.removeUser(chan.findUser("Alice")!);
			irc.emit("part", {nick: "Alice", channel: chan.name, batch});
			irc.emit("kick", {kicked: "Alice", channel: chan.name, batch});
			irc.emit("quit", {nick: "bob", batch});
			irc.emit("nick", {nick: "bob", new_nick: "rob", batch});
			expect([...metadataFor(network).users.keys()]).to.deep.equal(["alice", "bob"]);

			irc.emit("part", {nick: "Alice", channel: chan.name});
			irc.emit("nick", {nick: "bob", new_nick: "rob"});
			expect([...metadataFor(network).users.keys()]).to.deep.equal(["rob"]);
		});

		it("follows a channel rename", function () {
			meta(chan.name, "status", "topic of the day");
			const old = chan.name;
			chan.name = "#renamed";
			irc.emit("channel rename", {channel: old, new_channel: "#renamed"});
			expect([...metadataFor(network).channels.keys()]).to.deep.equal(["#renamed"]);
		});

		it("keeps users of channels whose list isn't loaded yet", function () {
			caps.push("no-implicit-names");
			const unopened = new Chan({name: "#unopened"});
			unopened.state = ChanState.JOINED;
			network.channels.push(unopened);
			meta("carol", "status", "here");
			vi.advanceTimersByTime(25 * 60 * 1000);
			expect(metadataFor(network).users.has("carol")).to.equal(true);

			irc.connection.registered = true;
			expect(ensureNames(network, unopened)).to.equal(true);
			vi.advanceTimersByTime(11 * 60 * 1000);
			expect(metadataFor(network).users.has("carol")).to.equal(false);
		});

		it("subscribes on connect, within max-subs", function () {
			irc.emit("registered");
			expect(raw).to.deep.equal([
				["METADATA", "*", "SUB", "avatar", "display-name", "pronouns"],
				["METADATA", "*", "LIST"],
			]);
		});

		it("sends the browsers a state to update on connect, and again with other nick rules", function () {
			const states: {casemapping: string}[] = [];
			let casemapping = "rfc1459";
			client.on("metadata:state", (data: any) => states.push(data));
			irc.network.supports = (token: string) =>
				token === "CASEMAPPING" ? casemapping : false;

			irc.emit("registered");
			expect(states).to.deep.equal([
				{network: network.uuid, casemapping: "rfc1459", users: {}, channels: {}},
			]);

			casemapping = "ascii";
			irc.emit("server options");
			irc.emit("server options");
			expect(states.map((data) => data.casemapping)).to.deep.equal(["rfc1459", "ascii"]);

			client.config.clientSettings.experimentalMetadata = false;
			irc.emit("registered");
			expect(states).to.have.length(2);
		});

		it("doesn't subscribe with the experiment off or without the capability", function () {
			client.config.clientSettings.experimentalMetadata = false;
			irc.emit("registered");
			client.config.clientSettings.experimentalMetadata = true;
			caps = [];
			irc.emit("registered");
			expect(raw).to.deep.equal([]);
		});

		it("stores values for channel members and sends cleaned changes", function () {
			meta("Alice", "pronouns", "they/them");
			meta("Alice", "homepage", "javascript:alert(1)");
			meta("Alice", "status", "\u00034red\u0003 text");
			vi.advanceTimersByTime(300);

			expect(updates).to.have.length(1);
			expect(updates[0].users).to.deep.equal({
				alice: {pronouns: "they/them", status: "4red text"},
			});
		});

		it("doesn't keep users it shares nothing with, unless a batch brought them", function () {
			meta("stranger", "pronouns", "he/him");
			expect(metadataFor(network).users.size).to.equal(0);

			meta("joiner", "pronouns", "she/her", {
				push: false,
				batch: {type: "metadata", params: ["#test-channel"]},
			});
			expect(metadataFor(network).users.has("joiner")).to.equal(true);
		});

		it("follows nick changes", function () {
			meta("Alice", "pronouns", "they/them");
			flushUpdate(client, network);
			irc.emit("nick", {nick: "Alice", new_nick: "Alicia"});
			flushUpdate(client, network);

			expect(metadataFor(network).users.get("alicia")?.values).to.deep.equal({
				pronouns: "they/them",
			});
			expect(updates.at(-1).users).to.deep.equal({
				alice: null,
				alicia: {pronouns: "they/them"},
			});
		});

		it("forgets users who quit or no longer share a channel", function () {
			meta("Alice", "pronouns", "they/them");
			meta("bob", "pronouns", "he/him");

			irc.emit("quit", {nick: "Alice"});
			expect(metadataFor(network).users.has("alice")).to.equal(false);

			// Still in another channel: kept
			const other = new Chan({name: "#other", type: ChanType.CHANNEL});
			other.setUser(new User({nick: "bob"}));
			network.channels.push(other);
			chan.removeUser(chan.findUser("bob")!);
			irc.emit("part", {nick: "bob", channel: "#test-channel"});
			expect(metadataFor(network).users.has("bob")).to.equal(true);

			other.removeUser(other.findUser("bob")!);
			irc.emit("kick", {kicked: "bob", channel: "#other"});
			expect(metadataFor(network).users.has("bob")).to.equal(false);
		});

		it("forgets everyone it no longer sees when leaving a channel", function () {
			meta("Alice", "pronouns", "they/them");
			meta("#test-channel", "display-name", "Test");
			network.channels.splice(1, 1);
			irc.emit("part", {nick: "me", channel: "#test-channel"});

			expect(metadataFor(network).users.size).to.equal(0);
			expect(metadataFor(network).channels.size).to.equal(0);
		});

		it("syncs later as asked, backing off and giving up", function () {
			irc.emit("metadata sync later", {target: "#test-channel", retryAfter: 4});
			vi.advanceTimersByTime(3900);
			expect(raw).to.deep.equal([]);
			vi.advanceTimersByTime(200);
			expect(raw).to.deep.equal([["METADATA", "#test-channel", "SYNC"]]);

			// No delay given: 5s, then 10s, …
			raw.length = 0;
			irc.emit("metadata sync later", {target: "*ALL", retryAfter: null});
			vi.advanceTimersByTime(5000);
			expect(raw).to.deep.equal([["METADATA", "*ALL", "SYNC"]]);

			for (let i = 0; i < 6; i++) {
				irc.emit("metadata sync later", {target: "#test-channel", retryAfter: 0});
				vi.advanceTimersByTime(120 * 1000);
			}

			// Five tries in all for one target
			expect(raw.filter(([, target]) => target === "#test-channel")).to.have.length(4);
		});

		it("starts over once the batch arrives", function () {
			for (let i = 0; i < 5; i++) {
				irc.emit("metadata sync later", {target: "#test-channel", retryAfter: 1});
			}

			irc.emit("batch start metadata", {params: ["#test-channel"]});
			raw.length = 0;
			irc.emit("metadata sync later", {target: "#test-channel", retryAfter: 1});
			vi.advanceTimersByTime(1000);
			expect(raw).to.deep.equal([["METADATA", "#test-channel", "SYNC"]]);
		});

		it("doesn't sync a channel it has left", function () {
			irc.emit("metadata sync later", {target: "#gone", retryAfter: 1});
			vi.advanceTimersByTime(1000);
			expect(raw).to.deep.equal([]);
		});

		it("looks users up once in a while, only for subscribed keys", function () {
			expect(lookupUser(client, network, "carol")).to.equal(false);

			irc.emit("metadata subs", {action: "sub", keys: ["avatar", "pronouns"]});
			expect(lookupUser(client, network, "carol")).to.equal(true);
			expect(lookupUser(client, network, "Carol")).to.equal(false);
			expect(lookupUser(client, network, "#chan")).to.equal(false);
			expect(lookupUser(client, network, "a b")).to.equal(false);
			expect(lookupUser(client, network, "me")).to.equal(false);
			expect(raw).to.deep.equal([["METADATA", "carol", "GET", "avatar", "pronouns"]]);

			for (let i = 0; i < 30; i++) {
				lookupUser(client, network, `user${i}`);
			}

			expect(raw).to.have.length(20);
		});

		const reply = (nick: string, value: string) =>
			meta(nick, "pronouns", value, {
				push: false,
				batch: {type: "metadata", params: [nick]},
			});

		it("forgets users it wouldn't see leaving after a while, and asks again for a query", function () {
			network.channels.push(new Chan({name: "zed", type: ChanType.QUERY}));
			irc.emit("metadata subs", {action: "sub", keys: ["pronouns"]});
			reply("zed", "old");
			reply("stranger", "old");
			reply("alice", "kept");
			vi.advanceTimersByTime(9 * 60 * 1000);
			expect([...metadataFor(network).users.keys()]).to.deep.equal([
				"zed",
				"stranger",
				"alice",
			]);

			vi.advanceTimersByTime(2 * 60 * 1000);
			expect([...metadataFor(network).users.keys()]).to.deep.equal(["alice"]);
			expect(updates.at(-1).users).to.deep.equal({zed: null, stranger: null});
			expect(raw).to.deep.equal([["METADATA", "zed", "GET", "pronouns"]]);
		});

		it("keeps monitored queries until they go offline, and asks once they are back", function () {
			network.channels.push(new Chan({name: "zed", type: ChanType.QUERY}));
			network.monitorList = ["zed"];
			irc.emit("metadata subs", {action: "sub", keys: ["pronouns"]});
			reply("zed", "old");
			vi.advanceTimersByTime(25 * 60 * 1000);
			expect(metadataFor(network).users.has("zed")).to.equal(true);

			irc.emit("users online", {nicks: ["zed"]});
			expect(raw).to.deep.equal([]);
			irc.emit("users offline", {nicks: ["zed", "alice"]});
			expect(metadataFor(network).users.has("zed")).to.equal(false);
			irc.emit("users online", {nicks: ["zed"]});
			expect(raw).to.deep.equal([["METADATA", "zed", "GET", "pronouns"]]);
		});

		it("shows FAIL METADATA only for a /metadata command", function () {
			expect(metadataErrorsWanted(network)).to.equal(false);
			expectReplies(network, "*", chan.id);
			expect(metadataErrorsWanted(network)).to.equal(true);
			vi.advanceTimersByTime(6000);
			expect(metadataErrorsWanted(network)).to.equal(false);
		});

		it("forgets everything when the connection closes", function () {
			const states: any[] = [];
			client.on("metadata:state", (data: any) => states.push(data));
			meta("Alice", "pronouns", "they/them");
			irc.emit("socket close");

			expect(metadataFor(network).users.size).to.equal(0);
			expect(states[0].users).to.deep.equal({});
		});
	});

	describe("avatars", function () {
		const png = Buffer.concat([
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			Buffer.alloc(32),
		]);
		const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
		let prefetchStorage: boolean;
		let dropped: string[];

		beforeEach(function () {
			prefetchStorage = Config.values.prefetchStorage;
			Config.values.prefetchStorage = true;
			avatars.reset();
			avatars.inUse = () => new Set();
			avatars.replaced = () => undefined;
			vi.spyOn(storage, "store").mockImplementation((data, extension, callback) =>
				callback(`storage/aa/bb/${"c".repeat(60)}.${extension}`)
			);
			dropped = [];
			vi.spyOn(storage, "dereference").mockImplementation((path: string) => {
				dropped.push(path);
			});
		});

		afterEach(function () {
			Config.values.prefetchStorage = prefetchStorage;
			vi.restoreAllMocks();
		});

		const loaded = (url: string) =>
			new Promise<string | undefined>((resolve) => {
				const now = avatars.get(url, () => resolve(avatars.get(url)));

				if (now) {
					resolve(now);
				}
			});

		it("stores raster images and hands out the stored copy", async function () {
			avatars.fetcher = () =>
				Promise.resolve({data: png, type: "image/png", size: png.length});
			expect(await loaded("https://example.com/a.png")).to.match(/^storage\/.*\.png$/);
		});

		it("refuses SVG, whatever the type says", async function () {
			avatars.fetcher = () =>
				Promise.resolve({data: svg, type: "image/png", size: svg.length});
			expect(await loaded("https://example.com/a.svg")).to.equal(undefined);
		});

		it("stores images up to 3 MB, whatever the limit for previews is", async function () {
			const sized = (size: number) => () =>
				Promise.resolve({
					data: Buffer.concat([png], size),
					type: "image/gif",
					size,
				});
			const previews = Config.values.prefetchMaxImageSize;
			Config.values.prefetchMaxImageSize = 100;

			try {
				avatars.fetcher = sized(MAX_BYTES);
				expect(await loaded("https://example.com/3mb")).to.match(/^storage/);
				avatars.fetcher = sized(MAX_BYTES + 1);
				expect(await loaded("https://example.com/over")).to.equal(undefined);
			} finally {
				Config.values.prefetchMaxImageSize = previews;
			}
		});

		it("refuses images cut off at the size limit", async function () {
			avatars.fetcher = () =>
				Promise.resolve({data: png, type: "image/png", size: png.length + 10});
			expect(await loaded("https://example.com/big.png")).to.equal(undefined);
		});

		const image = (text: string) => {
			const data = Buffer.concat([png, Buffer.from(text)]);
			return {data, type: "image/png", size: data.length};
		};

		const storeByContent = () =>
			vi
				.spyOn(storage, "store")
				.mockImplementation((data, extension, callback) =>
					callback(`storage/${data.subarray(png.length)}.${extension}`)
				);

		// Asks again each time it is told to, as a browser update does
		const loadedWhenAsked = (url: string) =>
			new Promise<string>((resolve) => {
				const ask = () => {
					const path = avatars.get(url, ask);

					if (path) {
						resolve(path);
					}
				};

				ask();
			});

		it("fetches what didn't fit in the queue once there is room", async function () {
			storeByContent();
			avatars.fetcher = (url) => Promise.resolve(image(url.slice(-4)));
			const urls = Array.from({length: 1000}, (_, i) => `https://example.com/${1000 + i}`);
			const paths = await Promise.all(urls.map((url) => loadedWhenAsked(url)));
			expect(new Set(paths).size).to.equal(1000);
		});

		it("drops old copies nobody is shown, and never one in use", async function () {
			storeByContent();
			avatars.fetcher = (url) => Promise.resolve(image(url.slice(-4)));
			const url = (i: number) => `https://example.com/${1000 + i}`;
			let used = new Set([url(0), url(1)]);
			avatars.inUse = () => used;

			for (let i = 0; i < 2000; i++) {
				await loadedWhenAsked(url(i));
			}

			await loadedWhenAsked(url(2000));
			expect(dropped).to.have.length(200);
			expect(dropped).to.not.include("storage/1000.png");
			expect(dropped).to.include("storage/1002.png");

			// All in use: nothing goes, and nothing new comes
			for (let i = 2001; i < 2200; i++) {
				await loadedWhenAsked(url(i));
			}

			used = new Set(Array.from({length: 2200}, (_, i) => url(i)));
			dropped = [];
			expect(avatars.get(url(5000))).to.equal(undefined);
			expect(dropped).to.have.length(0);
		});

		it("tells everyone shown a picture when it changed", async function () {
			storeByContent();
			const client: any = util.createClient();
			client.config.clientSettings.experimentalMetadata = true;
			const network: any = util.createNetwork();
			client.networks = [network];
			trackAvatars(() => [client as Client]);
			const url = "https://example.com/a.png";
			metadataFor(network).set("alice", "avatar", url, false);
			metadataFor(network).changedUsers.clear();
			expect([...avatars.inUse()]).to.deep.equal([url]);

			avatars.fetcher = () => Promise.resolve(image("one"));
			await loadedWhenAsked(url);
			expect(metadataFor(network).changedUsers.size).to.equal(0);

			const now = Date.now();
			vi.spyOn(Date, "now").mockReturnValue(now + 25 * 60 * 60 * 1000);
			avatars.fetcher = () => Promise.resolve(image("two"));
			avatars.get(url);
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect([...metadataFor(network).changedUsers]).to.deep.equal(["alice"]);
			metadataFor(network).reset();
		});

		it("fetches nothing without prefetch storage", function () {
			Config.values.prefetchStorage = false;
			const fetcher = vi.fn();
			avatars.fetcher = fetcher;
			expect(avatars.get("https://example.com/a.png")).to.equal(undefined);
			expect(fetcher.mock.calls).to.have.length(0);
		});
	});
});

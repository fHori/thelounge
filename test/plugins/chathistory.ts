import {expect} from "chai";
import IrcFramework from "irc-framework";
import type Network from "../../server/models/network.js";
import {
	onHistoryBatch,
	onTargetsBatch,
	pageSize,
	preferChathistory,
	requestHistory,
	requestTargets,
} from "../../server/plugins/chathistory.js";

function setup(opts: {caps?: string[]; isupport?: string; channels?: string[]} = {}) {
	const caps = opts.caps ?? ["draft/chathistory"];
	const raw: string[][] = [];
	const channels = (opts.channels ?? []).map((name) => name.toLowerCase());
	const network = {
		name: "soju",
		irc: {
			connected: true,
			user: {nick: "me"},
			network: {
				cap: {isEnabled: (name: string) => caps.includes(name)},
				supports(token: string) {
					if (token === "CHATHISTORY") {
						return opts.isupport ?? "1000";
					}

					return token === "CHANTYPES" ? "#" : false;
				},
			},
			raw: (...args: string[]) => raw.push(args),
		},
		getChannel: (name: string) => (channels.includes(name.toLowerCase()) ? {name} : undefined),
	} as unknown as Network;

	return {network, raw};
}

// Exported by irc-framework, missing from its types
const parseLine = (IrcFramework as unknown as {ircLineParser: (line: string) => unknown})
	.ircLineParser;

type BatchInfo = {type?: string; parent?: BatchInfo | null};

const at = (iso: string) => `timestamp=${iso}`;

describe("chathistory", function () {
	it("caps a page at the advertised limit", function () {
		expect(pageSize(setup({isupport: "50"}).network.irc!)).to.equal(50);
		expect(pageSize(setup({isupport: "0"}).network.irc!)).to.equal(100);
		expect(pageSize(setup({isupport: "1000"}).network.irc!)).to.equal(100);
	});

	it("uses chathistory when playback is enabled too", function () {
		const {network, raw} = setup({caps: ["draft/chathistory", "znc.in/playback"]});

		requestHistory(network, "#chan", 0);

		expect(raw).to.deep.equal([["CHATHISTORY", "LATEST", "#chan", "*", "100"]]);
	});

	it("drops the znc.in/playback request when chathistory is on offer", function () {
		expect(preferChathistory(["batch", "znc.in/playback", "draft/chathistory"])).to.deep.equal([
			"batch",
			"draft/chathistory",
		]);
		expect(preferChathistory(["batch", "znc.in/playback"])).to.deep.equal([
			"batch",
			"znc.in/playback",
		]);
	});

	it("asks for the next page after a full one", function () {
		const {network, raw} = setup({isupport: "2"});

		requestHistory(network, "#Chan", Date.parse("2026-12-03T04:00:00Z"));
		onHistoryBatch(network, "#chan", Date.parse("2026-12-03T04:10:00Z"), 2);
		onHistoryBatch(network, "#chan", Date.parse("2026-12-03T04:20:00Z"), 1);
		// Nothing pending for it any more
		onHistoryBatch(network, "#chan", Date.parse("2026-12-03T04:30:00Z"), 2);

		expect(raw).to.deep.equal([
			["CHATHISTORY", "AFTER", "#Chan", at("2026-12-03T04:00:00.000Z"), "2"],
			["CHATHISTORY", "AFTER", "#chan", at("2026-12-03T04:10:00.000Z"), "2"],
		]);
	});

	it("stops paging after ten pages", function () {
		const {network, raw} = setup({isupport: "1"});

		requestHistory(network, "nick", 0);

		for (let i = 1; i <= 20; i++) {
			onHistoryBatch(network, "nick", i * 1000, 1);
		}

		expect(raw).to.have.lengthOf(10);
	});

	it("doesn't page batches it didn't ask for", function () {
		const {network, raw} = setup({isupport: "1"});

		onHistoryBatch(network, "#chan", 1000, 1);

		expect(raw).to.deep.equal([]);
	});

	it("fetches private conversations that started while away", function () {
		const {network, raw} = setup({channels: ["#chan", "Open"]});
		const since = Date.parse("2026-12-03T04:40:00Z");

		requestTargets(network, since);
		expect(raw[0].slice(0, 3)).to.deep.equal([
			"CHATHISTORY",
			"TARGETS",
			at("2026-12-03T04:40:00.000Z"),
		]);
		raw.length = 0;

		onTargetsBatch(network, ["#chan", "#other", "open", "me", "red"]);

		expect(raw).to.deep.equal([
			["CHATHISTORY", "AFTER", "red", at("2026-12-03T04:40:00.000Z"), "100"],
		]);
	});

	it("doesn't ask for targets with nothing stored to start from", function () {
		const {network, raw} = setup();

		requestTargets(network, 0);
		onTargetsBatch(network, ["red"]);

		expect(raw).to.deep.equal([]);
	});
});

describe("chathistory batches in irc-framework", function () {
	function replay(lines: string[]) {
		const irc = new IrcFramework.Client({enable_multiline: true});
		irc.network.cap.enabled = ["batch", "draft/multiline", "message-tags", "server-time"];
		const seen: {text: string; types: string[]; time?: number}[] = [];
		let count = -1;

		irc.on("privmsg", (m: {message: string; time?: number; batch?: BatchInfo}) =>
			seen.push({
				text: m.message,
				types: [m.batch?.type, m.batch?.parent?.type].filter((t) => t) as string[],
				time: m.time,
			})
		);
		irc.on("batch end chathistory", (b: {commands: unknown[]}) => (count = b.commands.length));

		const handler = (irc as unknown as {command_handler: {dispatch(m: unknown): void}})
			.command_handler;

		for (const line of lines) {
			handler.dispatch(parseLine(line));
		}

		return {seen, count};
	}

	it("keeps a multiline message nested in a replay", function () {
		const {seen, count} = replay([
			"BATCH +ch chathistory #test",
			"@batch=ch;time=2026-12-03T05:00:00.000Z :a!a@h PRIVMSG #test :before",
			"@batch=ch;time=2026-12-03T05:00:01.000Z :a!a@h BATCH +ml draft/multiline #test",
			"@batch=ml :a!a@h PRIVMSG #test :line one",
			"@batch=ml :a!a@h PRIVMSG #test :line two",
			"@batch=ch BATCH -ml",
			"@batch=ch;time=2026-12-03T05:00:02.000Z :a!a@h PRIVMSG #test :after",
			"BATCH -ch",
		]);

		expect(seen).to.deep.equal([
			{text: "before", types: ["chathistory"], time: Date.parse("2026-12-03T05:00:00Z")},
			{
				text: "line one\nline two",
				types: ["draft/multiline", "chathistory"],
				time: Date.parse("2026-12-03T05:00:01Z"),
			},
			{text: "after", types: ["chathistory"], time: Date.parse("2026-12-03T05:00:02Z")},
		]);
		// Counted once, like the server counts it against the page size
		expect(count).to.equal(3);
	});

	it("still handles a multiline message on its own", function () {
		const {seen} = replay([
			":a!a@h BATCH +ml draft/multiline #test",
			"@batch=ml :a!a@h PRIVMSG #test :one",
			"@batch=ml :a!a@h PRIVMSG #test :two",
			"BATCH -ml",
		]);

		expect(seen.map((m) => [m.text, m.types])).to.deep.equal([
			["one\ntwo", ["draft/multiline"]],
		]);
	});
});

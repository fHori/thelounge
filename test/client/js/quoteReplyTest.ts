import {expect} from "vitest";
import {
	buildQuote,
	findQuoted,
	parseQuoteReply,
	QUOTE_MAX,
	quoteSearchWords,
	withoutQuote,
	startsWithNick,
} from "../../../client/js/helpers/quoteReply";

describe("Quote replies", function () {
	it("reads the formatted quote", function () {
		expect(
			parseQuoteReply(
				'\x02carol\x02: \x0314,99"\x1Dthe coffee machine is broken\x1D"\x03 same here'
			)
		).toEqual({nick: "carol", quote: "the coffee machine is broken", rest: "same here"});

		expect(
			parseQuoteReply('\x02carol\x02: \x0314,99"\x1D\x02bold\x1D"\x03\x0f plain reply')
		).toEqual({nick: "carol", quote: "\x02bold", rest: "plain reply"});
	});

	it("keeps a quote of a quote whole", function () {
		const inner = '\x02xhyperelectric\x02: \x0314,99"\x1Diron7 thank you\x1D"\x03 uwu';
		const outer = `\x02dapspman\x02: \x0314,99"\x1D${inner}\x1D"\x03 hi there`;

		expect(parseQuoteReply(outer)).toEqual({nick: "dapspman", quote: inner, rest: "hi there"});
		expect(withoutQuote(inner)).toBe("uwu");
	});

	it("doesn't read a quote that never ends", function () {
		expect(parseQuoteReply('\x02carol\x02: \x0314,99"\x1Dunfinished')).toBe(null);
	});

	it("reads the plain quote", function () {
		expect(parseQuoteReply('bob: (re: "what time is it") noon')).toEqual({
			nick: "bob",
			quote: "what time is it",
			rest: "noon",
		});
	});

	it("leaves ordinary messages alone", function () {
		expect(parseQuoteReply('carol: "quoted" without the markers')).toBe(null);
		expect(parseQuoteReply("hello")).toBe(null);
		expect(parseQuoteReply('bob: (re: "") empty')).toBe(null);
		expect(parseQuoteReply(undefined)).toBe(null);
	});

	it("finds the newest matching message before the reply", function () {
		const messages = [
			{id: 1, time: 1000, from: {nick: "carol"}, text: "same words"},
			{id: 2, time: 2000, from: {nick: "bob"}, text: "same words"},
			{id: 3, time: 3000, from: {nick: "Carol"}, text: "\x02same\x02 words"},
			{id: 4, time: 9000, from: {nick: "carol"}, text: "same words"},
		];
		const quote = {nick: "carol", quote: "same words", rest: ""};

		expect(findQuoted(messages, quote, 5000)?.id).to.equal(3);
		expect(findQuoted(messages, quote, 1500)?.id).to.equal(1);
		expect(findQuoted(messages, {nick: "dave", quote: "same words", rest: ""}, 9999)).toBe(
			undefined
		);
	});

	it("finds a quoted message that is itself a quote reply", function () {
		const messages = [
			{id: 1, time: 1000, from: {nick: "alice"}, text: "original"},
			{
				id: 2,
				time: 2000,
				from: {nick: "bob"},
				text: '\x02alice\x02: \x0314,99"\x1Doriginal\x1D"\x03\x0f follow-up',
			},
		];

		expect(
			findQuoted(messages, {nick: "bob", quote: "follow-up", rest: ""}, 3000)?.id
		).to.equal(2);
	});

	it("reads a plain quote whose text holds a closing quote and bracket", function () {
		expect(parseQuoteReply('bob: (re: "call f("x") now") ok')).toEqual({
			nick: "bob",
			quote: 'call f("x") now',
			rest: "ok",
		});
		// No ") leaves the quotes paired: the first one ends it
		expect(parseQuoteReply('bob: (re: "it"s") ok')).toEqual({
			nick: "bob",
			quote: 'it"s',
			rest: "ok",
		});
		expect(parseQuoteReply('bob: (re: "") nothing')).toBe(null);
	});

	it("quotes a long message shortened, so it fits on one line", function () {
		const long = "\x02word\x02 ".repeat(60).trim();
		const quote = buildQuote("carol", long);
		const parsed = parseQuoteReply(quote + "reply")!;

		expect(parsed.rest).toBe("reply");
		expect(parsed.quote.endsWith("\u2026")).toBe(true);
		expect(new TextEncoder().encode(parsed.quote).length).toBeLessThanOrEqual(QUOTE_MAX);
		expect(parsed.quote).not.toContain("\x02");
		expect(new TextEncoder().encode(quote + "a short reply").length).toBeLessThan(350);

		// A short one keeps its formatting
		expect(buildQuote("carol", "\x02hi\x02")).toBe(
			'\x02carol\x02: \x0314,99"\x1D\x02hi\x02\x1D"\x03\x0f '
		);
		expect(buildQuote("carol", "hi", true)).toBe('carol: (re: "hi") ');
	});

	it("finds the message a shortened quote was taken from", function () {
		const long = "lorem ipsum ".repeat(30).trim();
		const messages = [{id: 7, time: 1000, from: {nick: "carol"}, text: long}];
		const parsed = parseQuoteReply(buildQuote("carol", long) + "reply")!;

		expect(findQuoted(messages, parsed, 2000)?.id).to.equal(7);
		expect(quoteSearchWords(parsed.quote)).toBe(
			"lorem ipsum lorem ipsum lorem ipsum lorem ipsum"
		);
	});

	it("finds a quoted message as it's shown, such as a shoutbox user's", function () {
		const messages = [
			{id: 1, time: 1000, from: {nick: "bridgebot"}, text: "[dave] the build is green"},
		];
		const view = (m: (typeof messages)[number]) => ({
			...m,
			from: {nick: "dave"},
			text: m.text.replace(/^\[dave\] /, ""),
		});
		const quote = {nick: "dave", quote: "the build is green", rest: ""};

		expect(findQuoted(messages, quote, 2000)).toBe(undefined);
		expect(findQuoted(messages, quote, 2000, view)?.id).to.equal(1);
	});

	it("sees a message that already names who it answers", function () {
		expect(startsWithNick("chris: hi", "chris")).toBe(true);
		expect(startsWithNick("Chris, hi", "chris")).toBe(true);
		expect(startsWithNick("@chris hi", "chris")).toBe(true);
		expect(startsWithNick("chris", "chris")).toBe(true);
		expect(startsWithNick("chrissy: hi", "chris")).toBe(false);
		expect(startsWithNick("hi chris", "chris")).toBe(false);
	});

	it("shortens by bytes, so a quote in other scripts fits on one line", function () {
		const quote = buildQuote("chris", "透明な僕".repeat(40));
		const parsed = parseQuoteReply(quote + "reply")!;

		expect(parsed.quote.endsWith("\u2026")).toBe(true);
		expect(new TextEncoder().encode(parsed.quote).length).toBeLessThanOrEqual(QUOTE_MAX);
		expect(new TextEncoder().encode(quote + "a short reply").length).toBeLessThan(350);
		expect(buildQuote("chris", "😀".repeat(40))).toContain("\u2026");
	});

	it("prefers the message a quote is word for word over one it may be cut from", function () {
		const messages = [
			{id: 1, time: 1000, from: {nick: "bob"}, text: "well\u2026"},
			{id: 2, time: 2000, from: {nick: "bob"}, text: "well whatever"},
		];
		const quote = {nick: "bob", quote: "well\u2026", rest: ""};

		expect(findQuoted(messages, quote, 3000)?.id).to.equal(1);
	});

	it("knows where a nick ends", function () {
		expect(startsWithNick("chris! hi", "chris")).toBe(true);
		expect(startsWithNick("chris_ hi", "chris")).toBe(false);
		expect(startsWithNick("chris| hi", "chris")).toBe(false);
	});
});

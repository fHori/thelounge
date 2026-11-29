import {expect} from "vitest";
import {findQuoted, parseQuoteReply} from "../../../client/js/helpers/quoteReply";

describe("Quote replies", function () {
	it("reads the formatted quote", function () {
		expect(
			parseQuoteReply(
				'\x02carol\x02: \x0314,99"\x1Dthe coffee machine is broken\x1D"\x03 same here'
			)
		).toEqual({nick: "carol", quote: "the coffee machine is broken", rest: "same here"});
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
});

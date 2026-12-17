import {expect} from "chai";
import IrcFramework from "irc-framework";

type Line = {command: string; params: string[]};

// Exported by irc-framework, missing from its types
const parseLine = (IrcFramework as unknown as {ircLineParser: (line: string) => Line})
	.ircLineParser;

describe("IRC line parser", function () {
	it("strips newlines around the line, not inside it", function () {
		const {command, params} = parseLine("\r\n\nPRIVMSG #chan :one\rtwo\r\n\r\n");

		expect(command).to.equal("PRIVMSG");
		expect(params).to.deep.equal(["#chan", "one\rtwo"]);
	});

	it("accepts a line of only newlines", function () {
		expect(parseLine("\r\n\r\n").command).to.equal("");
	});

	it("stays fast on a long run of newlines", function () {
		const text = "\n".repeat(200_000) + "x";
		const start = performance.now();

		expect(parseLine("PRIVMSG #chan :a" + text).params[1]).to.equal("a" + text);
		expect(performance.now() - start).to.be.lessThan(1000);
	});
});

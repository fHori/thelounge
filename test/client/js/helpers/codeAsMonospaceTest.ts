import {expect} from "vitest";
import {codeAsMonospace} from "../../../../client/js/helpers/codeAsMonospace";

describe("codeAsMonospace", function () {
	it("adds monospace inside backticks, keeping them", function () {
		expect(codeAsMonospace("run `yarn test` and ``a`b`` now")).toBe(
			"run `\x11yarn test\x11` and ``\x11a`b\x11`` now"
		);
	});

	it("leaves text without code alone", function () {
		expect(codeAsMonospace("it`s fine, no code")).toBe("it`s fine, no code");
	});

	it("puts each line of a fenced block in monospace, fences as typed", function () {
		expect(codeAsMonospace("look:\n```sh\nexport A=1\n\n  run\n```\ndone `x`")).toBe(
			"look:\n```sh\n\x11export A=1\x11\n\n\x11  run\x11\n```\ndone `\x11x\x11`"
		);
	});

	it("treats an unclosed fence as text", function () {
		expect(codeAsMonospace("```\nnot `closed`")).toBe("```\nnot `\x11closed\x11`");
	});
});

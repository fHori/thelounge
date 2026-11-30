import {expect} from "vitest";
import {carryFormatting} from "../../shared/ircFormatting.js";

describe("carryFormatting", function () {
	it("leaves unformatted lines alone", function () {
		expect(carryFormatting(["one", "", "two"])).toEqual(["one", "", "two"]);
	});

	it("reopens monospace on every line of a block, resetting at each end", function () {
		expect(carryFormatting(["\x11a", "b", "c\x11", "d"])).toEqual([
			"\x11a\x0f",
			"\x11b\x0f",
			"\x11c\x11",
			"d",
		]);
	});

	it("leaves blank lines blank and adds nothing after the last line", function () {
		expect(carryFormatting(["\x11a", "", "b", ""])).toEqual(["\x11a\x0f", "", "\x11b", ""]);
	});

	it("carries the toggles, and stops after a reset", function () {
		expect(carryFormatting(["\x02\x1d\x1f\x1ex", "y\x0f", "z"])).toEqual([
			"\x02\x1d\x1f\x1ex\x0f",
			"\x02\x1d\x1f\x1ey\x0f",
			"z",
		]);
	});

	it("carries colours, padded so the next line can't extend them", function () {
		expect(carryFormatting(["\x034,2red", "more"])).toEqual([
			"\x034,2red\x0f",
			"\x0304,02more",
		]);
		expect(carryFormatting(["\x0312x", "5 apples"])).toEqual([
			"\x0312x\x0f",
			"\x0312\x02\x025 apples",
		]);
		expect(carryFormatting(["\x0312x\x03", "y"])).toEqual(["\x0312x\x03", "y"]);
		expect(carryFormatting(["\x04ff0000,00ff00x", "y"])).toEqual([
			"\x04ff0000,00ff00x\x0f",
			"\x04ff0000,00ff00y",
		]);
	});

	it("keeps a background set before a later foreground", function () {
		expect(carryFormatting(["\x031,2a\x035b", "c"])).toEqual([
			"\x031,2a\x035b\x0f",
			"\x0305,02c",
		]);
	});

	it("doesn't read colour digits as text", function () {
		expect(carryFormatting(["\x0311", "x"])).toEqual(["\x0311\x0f", "\x0311x"]);
	});
});

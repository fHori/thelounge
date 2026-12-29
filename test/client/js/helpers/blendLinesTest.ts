import {expect} from "vitest";
import {blendLines, BLEND_MAX_LINES} from "../../../../client/js/helpers/blendLines";

const at = (s: number) => new Date(Date.UTC(2026, 10, 30, 12, 0, s)).toISOString();
const line = (text: string, s: number, nick = "hori", extra = {}) => ({
	type: "message",
	text,
	time: at(s),
	from: {nick},
	...extra,
});

const summary = (rows: ReturnType<typeof blendLines>) =>
	rows.map((r) =>
		r.fence ? "fence" : `${r.continued ? "+" : "|"}${r.code ? ":" + r.code : ""}`
	);

describe("blendLines", function () {
	it("joins quick lines from one person", function () {
		const rows = blendLines([line("a", 0), line("b", 1), line("c", 2)]);
		expect(summary(rows)).toEqual(["|", "+", "+"]);
		expect(rows.map((r) => r.continues)).toEqual([true, true, false]);
	});

	it("splits on another person, a slow line or another type", function () {
		expect(
			summary(
				blendLines([
					line("a", 0),
					line("b", 1, "dave"),
					line("c", 2, "dave"),
					line("d", 10, "dave"),
					{type: "join", time: at(10), from: {nick: "dave"}},
					line("e", 11, "dave"),
				])
			)
		).toEqual(["|", "|", "+", "|", "|", "|"]);
	});

	it("starts again on a line replying to something else", function () {
		expect(summary(blendLines([line("a", 0), line("b", 0, "hori", {replyTo: "x"})]))).toEqual([
			"|",
			"|",
		]);
	});

	it("caps a group", function () {
		const many = Array.from({length: BLEND_MAX_LINES + 1}, (_, i) => line(String(i), 0));
		const rows = blendLines(many);
		expect(rows[BLEND_MAX_LINES].continued).toBe(false);
		expect(rows[BLEND_MAX_LINES - 1].continued).toBe(true);
	});

	it("turns a fenced block into code, hiding the fences", function () {
		expect(
			summary(
				blendLines([
					line("look:", 0),
					line("```sh", 0),
					line("one", 1),
					line("  two", 1),
					line("three", 2),
					line("```", 2),
					line("done", 3),
				])
			)
		).toEqual(["|", "fence", "+:first", "+:middle", "+:last", "fence", "+"]);
	});

	it("gives the code rows the language the fence names", function () {
		const rows = blendLines([line("```py", 0), line("x = 1", 0), line("```", 0)]);
		expect(rows[1].language).toBe("py");
		expect(blendLines([line("```", 0), line("x", 0), line("```", 0)])[1].language).toBe(
			undefined
		);
	});

	it("shows the nick on the first line when the group opens with a fence", function () {
		expect(summary(blendLines([line("```", 0), line("x", 0), line("```", 1)]))).toEqual([
			"fence",
			"|:only",
			"fence",
		]);
	});

	it("leaves an unclosed fence alone", function () {
		expect(summary(blendLines([line("```", 0), line("x", 0)]))).toEqual(["|", "+"]);
	});

	it("leaves an empty fenced block visible", function () {
		expect(summary(blendLines([line("```", 0), line("```", 0)]))).toEqual(["|", "+"]);
	});

	it("joins whole-line monospace into a block", function () {
		expect(
			summary(blendLines([line("\x11a", 0), line("\x11b\x11", 0), line("not code", 0)]))
		).toEqual(["|:first", "+:last", "+"]);
	});

	it("can leave fences alone", function () {
		expect(
			summary(blendLines([line("```", 0), line("x", 0), line("```", 0)], {fences: false}))
		).toEqual(["|", "+", "+"]);
	});

	it("leaves a single line alone", function () {
		expect(summary(blendLines([line("\x11a\x11", 0)]))).toEqual(["|"]);
	});
});

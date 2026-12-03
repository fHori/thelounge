import {expect} from "vitest";
import {
	clearSelection,
	colorSelection,
	selectionColors,
	FormatEdit,
	hasFormatting,
	isFormatted,
	rainbowSelection,
	toggleFormat,
} from "../../../../client/js/helpers/formatSelection";

const apply = (text: string, edit: FormatEdit) => {
	const out = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
	return {text: out, selected: out.slice(edit.selStart, edit.selEnd)};
};

describe("formatSelection", function () {
	it("wraps the selection and keeps the text selected", function () {
		const text = "say hello now";
		const edit = toggleFormat(text, 4, 9, "bold");
		expect(apply(text, edit)).toEqual({text: "say \x02hello\x02 now", selected: "hello"});
	});

	it("unwraps when the codes are just outside the selection", function () {
		const text = "say \x02hello\x02 now";
		expect(isFormatted(text, 5, 10, "bold")).toBe(true);
		const edit = toggleFormat(text, 5, 10, "bold");
		expect(apply(text, edit)).toEqual({text: "say hello now", selected: "hello"});
	});

	it("unwraps when the selection includes the codes", function () {
		const text = "say \x1Dhello\x1D now";
		const edit = toggleFormat(text, 4, 11, "italic");
		expect(apply(text, edit)).toEqual({text: "say hello now", selected: "hello"});
	});

	it("toggling twice gives back the original text", function () {
		const text = "a b c";
		const first = toggleFormat(text, 2, 3, "underline");
		const once = apply(text, first).text;
		const second = toggleFormat(once, first.selStart, first.selEnd, "underline");
		expect(apply(once, second).text).toBe(text);
	});

	it("does not mistake another format for this one", function () {
		expect(isFormatted("\x02hi\x02", 1, 3, "italic")).toBe(false);
	});

	it("ends a spoiler so a digit after it stays text", function () {
		const text = "the answer 42";
		const edit = toggleFormat(text, 4, 10, "spoiler");
		expect(apply(text, edit).text).toBe("the \x0301,01answer\x03 42");

		const tight = "x9";
		const tightEdit = toggleFormat(tight, 0, 1, "spoiler");
		const out = apply(tight, tightEdit).text;
		expect(out).toBe("\x0301,01x\x03\x02\x029");
		expect(isFormatted(out, tightEdit.selStart, tightEdit.selEnd, "spoiler")).toBe(true);
		expect(
			apply(out, toggleFormat(out, tightEdit.selStart, tightEdit.selEnd, "spoiler")).text
		).toBe(tight);
	});

	it("rainbows only the selection, and the colour stops after it", function () {
		const text = "ab cd";
		const edit = rainbowSelection(text, 0, 2);
		expect(apply(text, edit).text).toBe("\x034a\x037b\x03 cd");
		expect(rainbowSelection("ab1", 0, 2).insert).toBe("\x034a\x037b\x03\x02\x02");
		expect(rainbowSelection("ab", 0, 2).insert).toBe("\x034a\x037b");
	});

	it("clears formatting inside the selection", function () {
		const text = "\x02bo\x02 \x0304red\x03 x";
		const edit = clearSelection(text, 0, text.length - 2);
		expect(apply(text, edit).text).toBe("bo red x");
		expect(hasFormatting(apply(text, edit).text)).toBe(false);
	});
});

describe("colorSelection", function () {
	it("colours the selection with a two-digit code", function () {
		const text = "go 2 now";
		const edit = colorSelection(text, 3, 4, {fg: 4});
		const out = apply(text, edit);
		expect(out).toEqual({text: "go \x03042\x03 now", selected: "2"});
		expect(selectionColors(out.text, edit.selStart, edit.selEnd)).toEqual({fg: 4});
	});

	it("changes the colour instead of nesting another one", function () {
		const text = "a \x0304red\x03 b";
		const edit = colorSelection(text, 5, 8, {fg: 12});
		expect(apply(text, edit)).toEqual({text: "a \x0312red\x03 b", selected: "red"});
		const inside = colorSelection(text, 2, 9, {fg: 3});
		expect(apply(text, inside).text).toBe("a \x0303red\x03 b");
	});

	it("ends the colour before a digit", function () {
		expect(apply("ab1", colorSelection("ab1", 0, 2, {fg: 7})).text).toBe(
			"\x0307ab\x03\x02\x021"
		);
	});

	it("reports no colour for plain text", function () {
		expect(selectionColors("plain", 0, 5)).toBe(null);
	});

	it("adds a background, keeping the text colour", function () {
		const text = "a \x0304red\x03 b";
		const edit = colorSelection(text, 5, 8, {bg: 8});
		const out = apply(text, edit);
		expect(out).toEqual({text: "a \x0304,08red\x03 b", selected: "red"});
		expect(selectionColors(out.text, edit.selStart, edit.selEnd)).toEqual({fg: 4, bg: 8});
		expect(
			apply(out.text, colorSelection(out.text, edit.selStart, edit.selEnd, {fg: 2})).text
		).toBe("a \x0302,08red\x03 b");
	});

	it("uses the default text colour for a background on plain text", function () {
		expect(apply("x", colorSelection("x", 0, 1, {bg: 4})).text).toBe("\x0399,04x\x03");
	});

	it("keeps a comma after the code from reading as a background", function () {
		const out = apply(",5", colorSelection(",5", 0, 2, {fg: 4}));
		expect(out.text).toBe("\x0304\x02\x02,5\x03");
		expect(selectionColors("\x0304\x02\x02,5\x03", 5, 7)).toEqual({fg: 4});
	});
});

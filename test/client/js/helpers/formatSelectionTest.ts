import {expect} from "vitest";
import {
	clearSelection,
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

import {rainbow} from "../../../shared/rainbow";

// Replace text[from, to) with insert, then select [selStart, selEnd)
export type FormatEdit = {
	from: number;
	to: number;
	insert: string;
	selStart: number;
	selEnd: number;
};

export type Format = {
	open: string;
	close: string;
};

export const formats = {
	bold: {open: "\x02", close: "\x02"},
	italic: {open: "\x1D", close: "\x1D"},
	underline: {open: "\x1F", close: "\x1F"},
	strikethrough: {open: "\x1E", close: "\x1E"},
	monospace: {open: "\x11", close: "\x11"},
	// Black on black: the usual IRC spoiler, readable once selected
	spoiler: {open: "\x0301,01", close: "\x03"},
} satisfies Record<string, Format>;

export type FormatName = keyof typeof formats;

const formattingRx = /\x03(?:\d{1,2}(?:,\d{1,2})?)?|[\x02\x0F\x11\x16\x1D\x1E\x1F]/g;

export const hasFormatting = (text: string) => new RegExp(formattingRx.source).test(text);

export const stripFormatting = (text: string) => text.replace(formattingRx, "");

// A colour reset right before a digit would read the digit as a colour
// ("\x03" + "5" is colour 5), so it gets an empty bold toggle after it
function close(format: Format, next: string) {
	return format.close === "\x03" && /^[0-9]/.test(next) ? "\x03\x02\x02" : format.close;
}

type Wrapped = {
	// The codes sit just outside the selection, or are its first and last characters
	outside: boolean;
	open: number;
	close: number;
};

function findWrap(text: string, start: number, end: number, format: Format): Wrapped | null {
	const {open} = format;
	const closeAt = (i: number) =>
		text.startsWith("\x03\x02\x02", i) && format.close === "\x03"
			? 3
			: text.startsWith(format.close, i) &&
				  !(format.close === "\x03" && /[0-9]/.test(text[i + 1] ?? ""))
				? format.close.length
				: 0;

	if (start >= open.length && text.slice(start - open.length, start) === open) {
		const closeLen = closeAt(end);

		if (closeLen) {
			return {outside: true, open: open.length, close: closeLen};
		}
	}

	const selected = text.slice(start, end);

	if (selected.startsWith(open)) {
		for (const len of format.close === "\x03" ? [3, 1] : [format.close.length]) {
			const at = end - len;

			if (at >= start + open.length && closeAt(at) === len) {
				return {outside: false, open: open.length, close: len};
			}
		}
	}

	return null;
}

export function isFormatted(text: string, start: number, end: number, name: FormatName) {
	return start !== end && findWrap(text, start, end, formats[name]) !== null;
}

// Wrap the selection in a format, or unwrap it if it already has it
export function toggleFormat(
	text: string,
	start: number,
	end: number,
	name: FormatName
): FormatEdit {
	const format = formats[name];
	const wrap = findWrap(text, start, end, format);

	if (wrap?.outside) {
		const from = start - wrap.open;
		const inner = text.slice(start, end);
		return {
			from,
			to: end + wrap.close,
			insert: inner,
			selStart: from,
			selEnd: from + inner.length,
		};
	}

	if (wrap) {
		const inner = text.slice(start + wrap.open, end - wrap.close);
		return {from: start, to: end, insert: inner, selStart: start, selEnd: start + inner.length};
	}

	const inner = text.slice(start, end);
	const insert = format.open + inner + close(format, text.slice(end));
	const selStart = start + format.open.length;
	return {from: start, to: end, insert, selStart, selEnd: selStart + inner.length};
}

// Colour each character of the selection; the colour stops after it
export function rainbowSelection(text: string, start: number, end: number): FormatEdit {
	const coloured = rainbow(stripFormatting(text.slice(start, end)));
	const after = text.slice(end);
	const insert = after.length > 0 ? coloured + close(formats.spoiler, after) : coloured;
	return {from: start, to: end, insert, selStart: start, selEnd: start + insert.length};
}

export function clearSelection(text: string, start: number, end: number): FormatEdit {
	const insert = stripFormatting(text.slice(start, end));
	return {from: start, to: end, insert, selStart: start, selEnd: start + insert.length};
}

// Apply an edit to a textarea so it can be undone, and tell Vue it changed
export function applyEdit(input: HTMLTextAreaElement, edit: FormatEdit) {
	input.focus();
	input.setSelectionRange(edit.from, edit.to);

	let inserted = false;

	try {
		// Deprecated, but the only way to keep the browser's undo history
		inserted =
			edit.insert.length > 0
				? document.execCommand("insertText", false, edit.insert)
				: document.execCommand("delete", false);
	} catch {
		inserted = false;
	}

	if (!inserted) {
		input.setRangeText(edit.insert, edit.from, edit.to, "end");
		input.dispatchEvent(new Event("input", {bubbles: true}));
	}

	input.setSelectionRange(edit.selStart, edit.selEnd);
}

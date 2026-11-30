// IRC formatting codes apply until they're switched off or the line ends.
// Each line of a multi-line paste is its own message on the wire, even in a
// multiline batch, and many clients and bouncers start each unformatted
// again; carryFormatting reopens at the start of each line
// whatever was still on at the end of the line before, so that a pasted block
// wrapped in one pair of monospace codes stays monospace on every line.

const BOLD = "\x02";
const COLOR = "\x03";
const HEX_COLOR = "\x04";
const RESET = "\x0f";
const REVERSE = "\x16";
const ITALIC = "\x1d";
const UNDERLINE = "\x1f";
const STRIKETHROUGH = "\x1e";
const MONOSPACE = "\x11";

const colorRx = /^(\d{1,2})(?:,(\d{1,2}))?/;
const hexColorRx = /^([0-9a-f]{6})(?:,([0-9a-f]{6}))?/i;

type FormattingState = {
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strikethrough: boolean;
	monospace: boolean;
	reverse: boolean;
	fg?: string;
	bg?: string;
	hexFg?: string;
	hexBg?: string;
};

const plain = (): FormattingState => ({
	bold: false,
	italic: false,
	underline: false,
	strikethrough: false,
	monospace: false,
	reverse: false,
});

/** The formatting still on at the end of `line`, starting from `state` */
function formattingAfter(line: string, state: FormattingState): FormattingState {
	const s = {...state};

	for (let i = 0; i < line.length; i++) {
		switch (line[i]) {
			case RESET:
				Object.assign(s, plain(), {
					fg: undefined,
					bg: undefined,
					hexFg: undefined,
					hexBg: undefined,
				});
				break;
			case BOLD:
				s.bold = !s.bold;
				break;
			case ITALIC:
				s.italic = !s.italic;
				break;
			case UNDERLINE:
				s.underline = !s.underline;
				break;
			case STRIKETHROUGH:
				s.strikethrough = !s.strikethrough;
				break;
			case MONOSPACE:
				s.monospace = !s.monospace;
				break;
			case REVERSE:
				s.reverse = !s.reverse;
				break;

			case COLOR: {
				const match = colorRx.exec(line.slice(i + 1));

				if (match) {
					s.fg = match[1];

					if (match[2] !== undefined) {
						s.bg = match[2];
					}

					i += match[0].length;
				} else {
					s.fg = undefined;
					s.bg = undefined;
				}

				break;
			}

			case HEX_COLOR: {
				const match = hexColorRx.exec(line.slice(i + 1));

				if (match) {
					s.hexFg = match[1];

					if (match[2] !== undefined) {
						s.hexBg = match[2];
					}

					i += match[0].length;
				} else {
					s.hexFg = undefined;
					s.hexBg = undefined;
				}

				break;
			}
		}
	}

	return s;
}

/** The codes that switch `state` on, from unformatted text */
function reopen(state: FormattingState, nextText: string): string {
	let codes = "";

	if (state.bold) {
		codes += BOLD;
	}

	if (state.italic) {
		codes += ITALIC;
	}

	if (state.underline) {
		codes += UNDERLINE;
	}

	if (state.strikethrough) {
		codes += STRIKETHROUGH;
	}

	if (state.monospace) {
		codes += MONOSPACE;
	}

	if (state.reverse) {
		codes += REVERSE;
	}

	let endsInColor = false;

	if (state.fg !== undefined || state.bg !== undefined) {
		// 99 is "default colour", for a background with no foreground
		codes += COLOR + (state.fg ?? "99").padStart(2, "0");

		if (state.bg !== undefined) {
			codes += "," + state.bg.padStart(2, "0");
		}

		endsInColor = true;
	}

	if (state.hexFg !== undefined) {
		codes += HEX_COLOR + state.hexFg;

		if (state.hexBg !== undefined) {
			codes += "," + state.hexBg;
		}

		endsInColor = true;
	}

	// Text starting with digits or a comma would read as part of the colour
	if (endsInColor && /^[\d,]/.test(nextText)) {
		codes += BOLD + BOLD;
	}

	return codes;
}

const isPlain = (state: FormattingState) =>
	!state.bold &&
	!state.italic &&
	!state.underline &&
	!state.strikethrough &&
	!state.monospace &&
	!state.reverse &&
	state.fg === undefined &&
	state.bg === undefined &&
	state.hexFg === undefined &&
	state.hexBg === undefined;

/**
 * Each line, prefixed with the formatting the lines before it left on. A line
 * that ends with formatting on also ends with a reset, so a client reading the
 * lines as one text (a multiline batch) doesn't see the reopening codes as
 * switching it off. Blank lines stay blank.
 */
export function carryFormatting(lines: string[]): string[] {
	let state = plain();
	const lastText = lines.findLastIndex((line) => line.length > 0);

	return lines.map((line, i) => {
		if (!line) {
			return line;
		}

		let carried = reopen(state, line) + line;
		state = formattingAfter(carried, plain());

		if (i < lastText && !isPlain(state)) {
			carried += RESET;
		}

		return carried;
	});
}

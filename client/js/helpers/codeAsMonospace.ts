// "Send code as IRC monospace": code typed with backticks also goes out in
// IRC's monospace style (\x11), for clients that show it. The backticks stay,
// so clients without monospace still see where code starts and ends.

const MONOSPACE = "\x11";

// `code`, or ``code with a ` in it``: a run of backticks, then text that
// doesn't start or end with one, then the same run. A lone backtick is text.
export const inlineCodeRx = /(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g;

const openingFenceRx = /^\s*```[\w+#.-]*\s*$/;
const closingFenceRx = /^\s*```\s*$/;

const wrapInline = (line: string) =>
	line.replace(
		inlineCodeRx,
		(_, ticks: string, code: string) => `${ticks}${MONOSPACE}${code}${MONOSPACE}${ticks}`
	);

/** `text` with its code also in IRC monospace */
export function codeAsMonospace(text: string): string {
	const lines = text.split("\n");
	const result: string[] = [];

	for (let i = 0; i < lines.length; i++) {
		const close = openingFenceRx.test(lines[i])
			? lines.findIndex((line, j) => j > i && closingFenceRx.test(line))
			: -1;

		if (close !== -1) {
			// Fences as typed, each line between in monospace; blank lines
			// stay blank, they aren't sent
			result.push(lines[i]);

			for (let j = i + 1; j < close; j++) {
				result.push(lines[j] ? MONOSPACE + lines[j] + MONOSPACE : "");
			}

			result.push(lines[close]);
			i = close;
			continue;
		}

		result.push(wrapInline(lines[i]));
	}

	return result.join("\n");
}

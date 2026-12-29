// Longer than any real nick, ident, host or channel name. The text comes from
// the IRC server, which may send lines of any length.
const maxLength = 1024;

/**
 * Whether `text` matches `pattern`, where * is any run of characters and ? is
 * any single one. Case-sensitive: lowercase both first to ignore case.
 *
 * Not a regular expression on purpose: with several wildcards one could take
 * minutes to give up on a text, holding up the whole server. This only ever
 * goes back to the last *, so it takes at most pattern × text steps.
 */
export function wildcardMatch(pattern: string, text: string): boolean {
	pattern = pattern.slice(0, maxLength);
	text = text.slice(0, maxLength);

	let p = 0;
	let t = 0;
	let star = -1;
	let starText = 0;

	while (t < text.length) {
		if (pattern[p] === "*") {
			star = p++;
			starText = t;
		} else if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
			p++;
			t++;
		} else if (star !== -1) {
			// Let the last * take one character more
			p = star + 1;
			t = ++starText;
		} else {
			return false;
		}
	}

	while (pattern[p] === "*") {
		p++;
	}

	return p === pattern.length;
}

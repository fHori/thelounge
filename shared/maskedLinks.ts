export type TextPart = {text: string; href?: string};

const maskedLink = /\[([^[\]]+)\]\((https:\/\/[^\s()]+)\)/g;

function safeHref(raw: string): string | undefined {
	try {
		const url = new URL(raw);
		// A name before the host can pass for the host itself
		return url.username || url.password ? undefined : url.href;
	} catch {
		return undefined;
	}
}

/**
 * Splits text with masked links, `[text](https://…)`, into plain parts and
 * links. Anything else that looks like one (other protocols) stays as written.
 */
export function parseMaskedLinks(text: string): TextPart[] {
	const parts: TextPart[] = [];
	let end = 0;

	for (const match of text.matchAll(maskedLink)) {
		const href = safeHref(match[2]);

		if (!href) {
			continue;
		}

		if (match.index > end) {
			parts.push({text: text.slice(end, match.index)});
		}

		parts.push({text: match[1], href});
		end = match.index + match[0].length;
	}

	if (end < text.length) {
		parts.push({text: text.slice(end)});
	}

	return parts;
}

/** The same text for a terminal: `text (https://…)`. */
export const maskedLinksAsText = (text: string) =>
	parseMaskedLinks(text)
		.map((part) => (part.href ? `${part.text} (${part.href})` : part.text))
		.join("");

import {Parser} from "htmlparser2";

export type PageMeta = {
	title: string;
	// The `content` of every <meta property="…">, in page order
	property(name: string): (string | undefined)[];
	// The same for the first <meta name="…">
	name(name: string): string | undefined;
	// <link rel="image_src">
	imageSrc?: string;
};

/**
 * Reads what a link preview needs from a page. Only the tags are looked at
 * and no document is built: the page is whatever a link in a message points
 * at, and building one from thousands of nested tags took over half a second,
 * with the whole server waiting.
 */
export function readPageMeta(html: string): PageMeta {
	const properties = new Map<string, (string | undefined)[]>();
	const names = new Map<string, string | undefined>();
	const title: string[] = [];
	let titleState: "before" | "inside" | "done" = "before";
	let imageSrc: string | undefined;
	let hasImageSrc = false;

	const parser = new Parser({
		onopentag(tag, attribs) {
			if (tag === "title" && titleState === "before") {
				titleState = "inside";
			} else if (tag === "meta") {
				if (attribs.property !== undefined) {
					const values = properties.get(attribs.property);

					if (values) {
						values.push(attribs.content);
					} else {
						properties.set(attribs.property, [attribs.content]);
					}
				}

				if (attribs.name !== undefined && !names.has(attribs.name)) {
					names.set(attribs.name, attribs.content);
				}
			} else if (
				tag === "link" &&
				!hasImageSrc &&
				attribs.rel?.toLowerCase() === "image_src"
			) {
				hasImageSrc = true;
				imageSrc = attribs.href;
			}
		},
		ontext(text) {
			if (titleState === "inside") {
				title.push(text);
			}
		},
		onclosetag(tag) {
			if (tag === "title" && titleState === "inside") {
				titleState = "done";
			}
		},
	});

	parser.end(html);

	return {
		title: title.join(""),
		property: (name) => properties.get(name) ?? [],
		name: (name) => names.get(name),
		imageSrc,
	};
}

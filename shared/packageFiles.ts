/**
 * Files a package serves, as listed in its package.json `files`: a name, or a
 * path with folders ("fonts/mono.woff2"). `x/` is taken by packages' own
 * public routes, so a file can't be in a top folder of that name.
 */
const segment = "[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}";
const patternFor = (extension: string) =>
	new RegExp(`^(?!x/)(?:${segment}/){0,5}${segment}\\.${extension}$`);

export const cssFilePattern = patternFor("css");
export const scriptFilePattern = patternFor("m?js");

/** The file's address, relative to the page. `name` is already URL-encoded. */
export function packageFileUrl(name: string, file: string) {
	return `packages/${name}/${file.split("/").map(encodeURIComponent).join("/")}`;
}

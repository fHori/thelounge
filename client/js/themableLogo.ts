// The logo SVG made themable for inline use: the orange half follows
// --logo-accent-color (the accent, once a theme or the user sets one) and the
// other half --logo-color. Classes become inline fills, since a <style> inside
// an inline SVG would apply to the whole page. Used by ThemedLogo.vue and, at
// build time, for the loading screen in index.html.
export function themableLogo(source: string, attributes = ""): string {
	const fills: Record<string, string> = {};

	for (const [, name, color] of source.matchAll(/\.(\w+)\{fill:(#[0-9a-f]+)\}/gi)) {
		fills[name] =
			color.toLowerCase() === "#ff9e18"
				? `var(--logo-accent-color, ${color})`
				: `var(--logo-color, ${color})`;
	}

	return source
		.replace(/<style>[^<]*<\/style>/, "")
		.replace(/class="(\w+)"/g, (match, name: string) =>
			fills[name] ? `style="fill:${fills[name]}"` : match
		)
		.replace(
			"<svg ",
			`<svg aria-hidden="true" focusable="false" ${attributes}`.trimEnd() + " "
		);
}

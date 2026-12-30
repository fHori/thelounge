import storage from "./localStorage";

/**
 * What the selected theme put on the page the last time: loading-error-handlers.js
 * puts it back before the first paint, as the theme's options and client module
 * are only known once the server has answered.
 */
export type ThemeStartup = {
	theme: string;
	attributes: Record<string, string>;
	vars: Record<string, string>;
	stylesheets: string[];
	module: string | null;
};

const key = "thelounge.theme";

export function loadThemeStartup(): ThemeStartup | null {
	try {
		return JSON.parse(storage.get(key) || "null") as ThemeStartup | null;
	} catch {
		return null;
	}
}

export function saveThemeStartup(startup: ThemeStartup) {
	const value = JSON.stringify(startup);

	if (storage.get(key) !== value) {
		storage.set(key, value);
	}
}

let moduleLoading: Promise<unknown> = Promise.resolve();

/** The selected theme's client module, being loaded. */
export function setThemeModuleLoading(loading: Promise<unknown>) {
	moduleLoading = loading;
}

function stylesheetLoaded(link: HTMLLinkElement): Promise<void> {
	if (link.sheet) {
		return Promise.resolve();
	}

	return new Promise((resolve) => {
		link.addEventListener("load", () => resolve(), {once: true});
		link.addEventListener("error", () => resolve(), {once: true});
	});
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Two frames draw what the module added and scroll the messages to the end.
// A background tab has no frames, so not only by those.
const drawn = () =>
	Promise.race([
		new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
		),
		delay(100),
	]);

/** Resolves once the theme's stylesheets and module are in place, or after the timeout. */
export async function themeLoaded(timeout: number): Promise<void> {
	const links = document.querySelectorAll<HTMLLinkElement>("#theme, link[data-theme-option]");

	await Promise.race([
		Promise.allSettled([moduleLoading, ...[...links].map(stylesheetLoaded)]),
		delay(timeout),
	]);
	await drawn();
}

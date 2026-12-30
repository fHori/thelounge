import type {TypedStore} from "./store";
import {
	parseThemeOptionsSetting,
	resolveThemeOptionValues,
	themeOptionAttribute,
	ThemeOptionValue,
	ThemeOptionValues,
} from "../../shared/themeOptions";
import {packageFileUrl} from "../../shared/packageFiles";
import type {ConfigTheme} from "../../shared/types/config";
import {loadThemeStartup, saveThemeStartup} from "./themeStartup";

/**
 * Applies the selected theme's options (see shared/themeOptions.ts): data
 * attributes on <html>, CSS variables, and option stylesheets right after the
 * theme's own. Whatever the previous theme or value set is removed first.
 * `onStylesheet` runs when a stylesheet added here has loaded.
 */

// Starts with what loading-error-handlers.js put on the page
const startup = loadThemeStartup();
const appliedAttributes = new Set<string>(Object.keys(startup?.attributes ?? {}));
const appliedVars = new Set<string>(Object.keys(startup?.vars ?? {}));

export function selectedTheme(store: TypedStore): ConfigTheme | undefined {
	return store.state.serverConfiguration?.themes?.find(
		(t) => t.name === store.state.settings.theme
	);
}

/** The selected theme, when its options are on a settings page of their own. */
export function themeWithPage(store: TypedStore): ConfigTheme | undefined {
	const theme = selectedTheme(store);
	return theme?.settingsPage && Object.keys(theme.options || {}).length > 0 ? theme : undefined;
}

export function themeOptionValues(store: TypedStore, theme: ConfigTheme): ThemeOptionValues {
	const stored = parseThemeOptionsSetting(store.state.settings.themeOptions)[theme.name];
	return resolveThemeOptionValues(theme.options || {}, stored);
}

export function applyThemeOptions(store: TypedStore, onStylesheet: () => void) {
	const root = document.documentElement;
	const theme = selectedTheme(store);
	const options = theme?.options || {};
	const values = theme ? themeOptionValues(store, theme) : {};

	const attributes = new Map<string, string>();
	const vars = new Map<string, string>();
	const stylesheets: string[] = [];

	for (const [key, option] of Object.entries(options)) {
		const value = values[key];
		attributes.set(themeOptionAttribute(key), String(value));

		if ((option.type === "color" || option.type === "range") && option.cssVar) {
			vars.set(
				option.cssVar,
				option.type === "range" ? `${value}${option.unit || ""}` : String(value)
			);
		}

		const file = option.css?.[String(value)];

		if (theme && file) {
			stylesheets.push(packageFileUrl(theme.name, file));
		}
	}

	if (theme) {
		saveThemeStartup({
			theme: theme.name,
			attributes: Object.fromEntries(attributes),
			vars: Object.fromEntries(vars),
			stylesheets,
			module: theme.client ? packageFileUrl(theme.name, theme.client) : null,
		});
	}

	for (const name of appliedAttributes) {
		if (!attributes.has(name)) {
			root.removeAttribute(name);
		}
	}

	appliedAttributes.clear();

	for (const [name, value] of attributes) {
		root.setAttribute(name, value);
		appliedAttributes.add(name);
	}

	for (const name of appliedVars) {
		if (!vars.has(name)) {
			root.style.removeProperty(name);
		}
	}

	appliedVars.clear();

	for (const [name, value] of vars) {
		root.style.setProperty(name, value);
		appliedVars.add(name);
	}

	// Keep links that stay, so switching one option doesn't reload the others
	const existing = [...document.querySelectorAll<HTMLLinkElement>("link[data-theme-option]")];

	for (const link of existing) {
		if (!stylesheets.includes(link.getAttribute("href") || "")) {
			link.remove();
		}
	}

	let after: Element | null = document.getElementById("theme");

	for (const href of stylesheets) {
		let link = existing.find((l) => l.isConnected && l.getAttribute("href") === href);

		if (!link) {
			link = document.createElement("link");
			link.rel = "stylesheet";
			link.dataset.themeOption = "";
			link.addEventListener("load", onStylesheet, {once: true});
			link.setAttribute("href", href);
		} else if (!link.sheet) {
			// Put there by loading-error-handlers.js, and still on its way
			link.addEventListener("load", onStylesheet, {once: true});
		}

		if (after) {
			// Moving a stylesheet, even to where it is, loads it again
			if (after.nextElementSibling !== link) {
				after.after(link);
			}
		} else {
			document.head.appendChild(link);
		}

		after = link;
	}
}

/** Saves one option of the selected theme, storing only non-default values. */
export function setThemeOption(store: TypedStore, key: string, value: ThemeOptionValue) {
	const theme = selectedTheme(store);
	const option = theme?.options?.[key];

	if (!theme || !option) {
		return;
	}

	const all = parseThemeOptionsSetting(store.state.settings.themeOptions);
	const mine = {...(all[theme.name] || {})};

	if (value === option.default) {
		delete mine[key];
	} else {
		mine[key] = value;
	}

	if (Object.keys(mine).length > 0) {
		all[theme.name] = mine;
	} else {
		delete all[theme.name];
	}

	void store.dispatch("settings/update", {
		name: "themeOptions",
		value: Object.keys(all).length > 0 ? JSON.stringify(all) : "",
		sync: true,
	});
}

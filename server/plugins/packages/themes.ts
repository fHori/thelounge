import {parseGithubSource} from "../../command-line/githubPackage.js";
import fs from "fs";
import path from "path";
import _ from "lodash";

import log from "../../log.js";
import Config from "../../config.js";
import Utils from "../../command-line/utils.js";
import {
	parseCoreSettings,
	parseCustomColors,
	parseThemeOptions,
	type ThemeColorKey,
	type ThemeCoreSettings,
	ThemeOptions,
} from "../../../shared/themeOptions.js";
import {scriptFilePattern} from "../../../shared/packageFiles.js";
import {parseFeatureValues, type FeatureValues} from "../../../shared/features.js";
import type {ThemePreview, ThemeStyleGroup} from "../../../shared/types/config.js";

type Module = {
	type?: string;
	name?: string;
};

type ThemeModule = Module & {
	type: "theme";
	themeColor: string;
	css: string;
	files?: string[];
	options?: unknown;
	settingsPage?: unknown;
	features?: unknown;
	client?: unknown;
	recommends?: unknown;
	styles?: unknown;
	preview?: unknown;
	drawsAvatars?: unknown;
	customColors?: unknown;
	coreSettings?: unknown;
	// From package.json itself, not its "thelounge" field
	author?: unknown;
	repository?: unknown;
	homepage?: unknown;
	version?: unknown;
	description?: unknown;
};

export type ThemeRecommendation = {
	name: string;
	description?: string;
	// How to install it, shown as given (default: `thelounge install <name>`)
	install?: string;
	installed?: boolean;
};

const themeStyleGroups: readonly ThemeStyleGroup[] = [
	"font",
	"rounded",
	"glow",
	"shadows",
	"layout",
];

/** A theme's "styles": the style groups it changes, each of which the user can turn off. */
export function parseStyles(raw: unknown): ThemeStyleGroup[] {
	if (!Array.isArray(raw)) {
		return [];
	}

	// "effects" was glows and shadows in one group
	const listed = raw.includes("effects") ? [...raw, "glow", "shadows"] : raw;
	return themeStyleGroups.filter((group) => listed.includes(group));
}

const previewKeys = ["side", "window", "line", "accent"] as const;

/** A theme's "preview": the colours of its tile in Settings, each a #rrggbb. */
export function parsePreview(raw: unknown): ThemePreview | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return undefined;
	}

	const colors = raw as Record<string, unknown>;
	const isHex = (value: unknown) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

	if (!previewKeys.every((key) => isHex(colors[key]))) {
		return undefined;
	}

	return Object.fromEntries(previewKeys.map((key) => [key, colors[key]])) as ThemePreview;
}

const packageNameRegex = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

const versionRegex = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/;
// Control characters and those that reorder text: these are printed in a terminal
const unprintable = /[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu;

/** Whether a recommended install command names a package and nothing else: people paste it into a shell. */
function isInstallCommand(command: string) {
	const source = /^thelounge install (\S+)$/.exec(command)?.[1];

	// An option isn't a package, though the name's pattern allows it
	if (!source || source.startsWith("-")) {
		return false;
	}

	if (source.startsWith("github:")) {
		try {
			return parseGithubSource(source) !== null;
		} catch {
			return false;
		}
	}

	const at = source.indexOf("@", 1);
	return at === -1
		? packageNameRegex.test(source)
		: packageNameRegex.test(source.slice(0, at)) && versionRegex.test(source.slice(at + 1));
}

/** A theme's "recommends": package names, or {name, description, install}. The description may have masked links. */
export function parseRecommends(raw: unknown): ThemeRecommendation[] {
	if (!Array.isArray(raw)) {
		return [];
	}

	const result: ThemeRecommendation[] = [];

	for (const entry of raw.slice(0, 5)) {
		const item: Record<string, unknown> =
			typeof entry === "string"
				? {name: entry}
				: entry && typeof entry === "object"
					? entry
					: {};

		if (
			typeof item.name !== "string" ||
			item.name.length > 214 ||
			!packageNameRegex.test(item.name)
		) {
			continue;
		}

		const rec: ThemeRecommendation = {name: item.name};

		if (typeof item.description === "string" && item.description.length <= 500) {
			rec.description = item.description.replace(unprintable, " ").trim();
		}

		if (
			typeof item.install === "string" &&
			item.install.length <= 200 &&
			isInstallCommand(item.install)
		) {
			rec.install = item.install;
		}

		result.push(rec);
	}

	return result;
}

export type ThemeForClient = {
	displayName: string;
	filename?: string;
	name: string;
	themeColor: string | null;
	options?: ThemeOptions;
	// Its options are on a settings page of their own instead of under Appearance
	settingsPage?: true;
	// Feature defaults for this theme's users (see shared/features.ts)
	features?: FeatureValues;
	// The theme's client module, a file among its public files
	client?: string;
	// Packages that go well with the theme; `installed` is filled in per request
	recommends?: ThemeRecommendation[];
	author?: string;
	repositoryUrl?: string;
	version?: string;
	description?: string;
	styles?: ThemeStyleGroup[];
	preview?: ThemePreview;
	// The theme draws profile pictures itself, so core doesn't (see client/js/avatars.ts)
	drawsAvatars?: true;
	// Core colour settings the theme supports; undefined is all of them
	customColors?: ThemeColorKey[];
	// Core settings the theme sets while it's selected
	coreSettings?: ThemeCoreSettings;
};

const themes = new Map<string, ThemeForClient>();

// Names and browser toolbar colours for the themes in public/themes, in the
// order they're offered. Other files there are listed after them by file name.
const builtInThemes: Record<
	string,
	{displayName: string; themeColor: string | null; styles?: ThemeStyleGroup[]}
> = {
	default: {displayName: "Default", themeColor: null},
	morning: {displayName: "Morning", themeColor: null},
	horizon: {
		displayName: "Horizon",
		themeColor: "#0a0d11",
		styles: ["font", "rounded", "glow", "shadows", "layout"],
	},
	xseek: {
		displayName: "xseek",
		themeColor: "#020202",
		styles: ["font", "rounded", "glow", "shadows", "layout", "ripples"],
	},
	midnight: {
		displayName: "Midnight",
		themeColor: "#0e0a19",
		styles: ["rounded", "glow", "shadows", "layout"],
	},
	graphite: {
		displayName: "Graphite",
		themeColor: "#232428",
		styles: ["rounded", "shadows", "layout"],
	},
	daylight: {
		displayName: "Daylight",
		themeColor: "#f3f4f6",
		styles: ["rounded", "shadows", "layout"],
	},
};
const builtInOrder = Object.keys(builtInThemes);

export default {
	addTheme,
	getAll,
	getByName,
	loadLocalThemes,
};

function loadLocalThemes() {
	const localThemeFiles = fs.readdirSync(Utils.getFileFromRelativeToRoot("public", "themes"));

	localThemeFiles
		.filter((theme) => theme.endsWith(".css"))
		.map(makeLocalThemeObject)
		.forEach((theme) => themes.set(theme.name, theme));
}

function addTheme(packageName: string, packageObject: ThemeModule) {
	const theme = makePackageThemeObject(packageName, packageObject);

	if (theme) {
		themes.set(theme.name, theme);
	}
}

function getAll() {
	const filteredThemes: ThemeForClient[] = [];

	for (const theme of themes.values()) {
		filteredThemes.push(
			_.pick(theme, [
				"displayName",
				"name",
				"themeColor",
				"styles",
				"preview",
				"drawsAvatars",
				"customColors",
				"coreSettings",
				"options",
				"settingsPage",
				"features",
				"client",
				"recommends",
				"author",
				"repositoryUrl",
				"version",
				"description",
			])
		);
	}

	return _.sortBy(
		filteredThemes,
		(theme) => {
			const index = builtInOrder.indexOf(theme.name);
			return index === -1 ? builtInOrder.length : index;
		},
		(theme) => theme.displayName.toLowerCase()
	);
}

function getByName(name: string) {
	return themes.get(name);
}

function makeLocalThemeObject(css: string) {
	const themeName = css.slice(0, -4);
	const builtIn = Object.hasOwn(builtInThemes, themeName) ? builtInThemes[themeName] : undefined;
	return {
		displayName: builtIn?.displayName ?? themeName.charAt(0).toUpperCase() + themeName.slice(1),
		name: themeName,
		themeColor: builtIn?.themeColor ?? null,
		...(builtIn?.styles ? {styles: builtIn.styles} : {}),
	};
}

function makePackageThemeObject(
	moduleName: string,
	module: ThemeModule
): ThemeForClient | undefined {
	if (!module || module.type !== "theme") {
		return;
	}

	const themeColor = /^#[0-9A-F]{6}$/i.test(module.themeColor) ? module.themeColor : null;
	const modulePath = Config.getPackageModulePath(moduleName);
	const theme: ThemeForClient = {
		displayName: module.name || moduleName,
		filename: path.join(modulePath, module.css),
		name: encodeURIComponent(moduleName),
		themeColor: themeColor,
	};

	const {options, errors} = parseThemeOptions(module.options, module.files || []);

	for (const error of errors) {
		log.warn(`Theme ${moduleName}: ${error}`);
	}

	if (Object.keys(options).length > 0) {
		theme.options = options;
	}

	if (module.settingsPage === true) {
		theme.settingsPage = true;
	}

	const styles = parseStyles(module.styles);

	if (styles.length > 0) {
		theme.styles = styles;
	}

	const customColors = parseCustomColors(module.customColors);

	const coreSettings = parseCoreSettings(module.coreSettings);

	if (coreSettings) {
		theme.coreSettings = coreSettings;
	}

	if (customColors) {
		theme.customColors = customColors;
	}

	const preview = parsePreview(module.preview);

	if (preview) {
		theme.preview = preview;
	}

	if (module.drawsAvatars === true) {
		theme.drawsAvatars = true;
	}

	const recommends = parseRecommends(module.recommends);

	if (recommends.length > 0) {
		theme.recommends = recommends;
	}

	const featureDefaults = parseFeatureValues(module.features);

	if (Object.keys(featureDefaults).length > 0) {
		theme.features = featureDefaults;
	}

	if (module.client !== undefined) {
		const files = module.files || [];

		if (
			typeof module.client === "string" &&
			scriptFilePattern.test(module.client) &&
			files.includes(module.client)
		) {
			theme.client = module.client;
		} else {
			log.warn(
				`Theme ${moduleName}: "client" must be a .js file listed in the package's "files"`
			);
		}
	}

	const author = authorName(module.author);
	const repositoryUrl = sourceUrl(module.repository) || sourceUrl(module.homepage);

	if (author) {
		theme.author = author;
	}

	if (repositoryUrl) {
		theme.repositoryUrl = repositoryUrl;
	}

	if (typeof module.version === "string") {
		theme.version = module.version;
	}

	const description = descriptionText(module.description);

	if (description) {
		theme.description = description;
	}

	return theme;
}

// A package.json field that is either a string or an object with `key`
const stringOr = (value: unknown, key: string): unknown =>
	typeof value === "string"
		? value
		: value && typeof value === "object"
			? (value as Record<string, unknown>)[key]
			: undefined;

/** package.json "description", kept to a length that fits a list. */
export function descriptionText(description: unknown): string | undefined {
	const text = typeof description === "string" ? description.trim() : "";
	return text.length > 300 ? `${text.slice(0, 299).trimEnd()}…` : text || undefined;
}

/** package.json "author": "Name <email> (url)" or {name}. Never the email. */
export function authorName(author: unknown): string | undefined {
	const raw = stringOr(author, "name");

	if (typeof raw !== "string") {
		return undefined;
	}

	// "Name <email> (url)": the name is what comes before either
	const name = raw.split(/[<(]/, 1)[0].trim();
	return name && name.length <= 80 ? name : undefined;
}

/**
 * package.json "repository" (string, {url}, "github:owner/repo" or
 * "owner/repo") or "homepage", as an https URL to show, or undefined.
 */
export function sourceUrl(repository: unknown): string | undefined {
	const picked = stringOr(repository, "url");

	if (typeof picked !== "string" || picked.length > 300) {
		return undefined;
	}

	let raw = picked.trim();
	const shorthand = /^(?:(github|gitlab|bitbucket):)?([\w.-]+)\/([\w.-]+)$/.exec(raw);

	if (shorthand) {
		const host = {github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org"}[
			shorthand[1] || "github"
		];
		return `https://${host}/${shorthand[2]}/${shorthand[3].replace(/\.git$/, "")}`;
	}

	raw = raw.replace(/^git\+/, "").replace(/^git:\/\//, "https://");

	try {
		const url = new URL(raw);

		if (url.protocol !== "https:" || url.username || url.password) {
			return undefined;
		}

		url.pathname = url.pathname.replace(/\.git$/, "");
		url.hash = "";
		return url.href;
	} catch {
		return undefined;
	}
}

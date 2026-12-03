import fs from "fs";
import path from "path";
import _ from "lodash";

import Config from "../../config.js";
import Utils from "../../command-line/utils.js";
import type {ThemeStyleGroup} from "../../../shared/types/config.js";

type Module = {
	type?: string;
	name?: string;
};

type ThemeModule = Module & {
	type: "theme";
	themeColor: string;
	css: string;
};

export type ThemeForClient = {
	displayName: string;
	filename?: string;
	name: string;
	themeColor: string | null;
	styles?: ThemeStyleGroup[];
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
		filteredThemes.push(_.pick(theme, ["displayName", "name", "themeColor", "styles"]));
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
	return {
		displayName: module.name || moduleName,
		filename: path.join(modulePath, module.css),
		name: encodeURIComponent(moduleName),
		themeColor: themeColor,
	};
}

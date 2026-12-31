import {ref} from "vue";

// Per-theme colour overrides: an accent, and a few base colours under Custom.
// Stored in the themeCustom setting as JSON, {themeName: {field: "#rrggbb"}},
// so each theme keeps its own changes when the user switches between them.

export type ThemeColorField = {
	key: string;
	label: string;
	// The custom property it sets; the accent sets several, see accentProperties
	property: string;
	// Checked for contrast against this field's colour (or the theme's)
	contrastWith?: string;
};

export const accentField: ThemeColorField = {
	key: "accent",
	label: "Accent",
	property: "--button-color",
	contrastWith: "window",
};

export const customFields: ThemeColorField[] = [
	{key: "window", label: "Background", property: "--window-bg-color"},
	{key: "sidebar", label: "Sidebar", property: "--sidebar-bg-color"},
	{key: "surface", label: "Menus", property: "--surface-color"},
	{key: "border", label: "Borders", property: "--border-color"},
	{key: "text", label: "Text", property: "--body-color", contrastWith: "window"},
	{key: "muted", label: "Secondary text", property: "--body-color-muted", contrastWith: "window"},
	{
		key: "sidebarText",
		label: "Sidebar text",
		property: "--sidebar-text-color",
		contrastWith: "sidebar",
	},
	{key: "highlight", label: "Mentions", property: "--highlight-bg-color"},
	{key: "highlightBorder", label: "Mention marker", property: "--highlight-border-color"},
];

const allFields = [accentField, ...customFields];
const fieldKeys = new Set(allFields.map((field) => field.key));

export type ThemeColors = Partial<Record<string, string>>;
export type ThemeCustom = Record<string, ThemeColors>;

export function normalizeHex(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}

	const trimmed = value.trim().toLowerCase();
	const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;

	if (/^#[0-9a-f]{6}$/.test(withHash)) {
		return withHash;
	}

	if (/^#[0-9a-f]{3}$/.test(withHash)) {
		return `#${[...withHash.slice(1)].map((c) => c + c).join("")}`;
	}

	return null;
}

// Drops anything that isn't a known field with a #rrggbb value
export function parseThemeCustom(raw: unknown): ThemeCustom {
	if (typeof raw !== "string" || raw === "") {
		return {};
	}

	let value: unknown;

	try {
		value = JSON.parse(raw);
	} catch {
		return {};
	}

	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return {};
	}

	const result: ThemeCustom = {};

	for (const [theme, colors] of Object.entries(value as Record<string, unknown>)) {
		if (!colors || typeof colors !== "object" || Array.isArray(colors)) {
			continue;
		}

		const clean: ThemeColors = {};

		for (const [key, color] of Object.entries(colors as Record<string, unknown>)) {
			const hex = normalizeHex(color);

			if (fieldKeys.has(key) && hex) {
				clean[key] = hex;
			}
		}

		if (Object.keys(clean).length > 0) {
			result[theme] = clean;
		}
	}

	return result;
}

/**
 * Keeps only the colours a theme supports (its "customColors"; undefined is
 * all), so values saved for the rest are neither shown nor applied.
 */
export function supportedThemeColors(
	colors: ThemeColors | undefined,
	supported: readonly string[] | undefined
): ThemeColors {
	if (!colors || !supported) {
		return colors ?? {};
	}

	return Object.fromEntries(Object.entries(colors).filter(([key]) => supported.includes(key)));
}

export function serializeThemeCustom(custom: ThemeCustom): string {
	const kept = Object.entries(custom).filter(([, colors]) => Object.keys(colors).length > 0);
	return kept.length > 0 ? JSON.stringify(Object.fromEntries(kept)) : "";
}

type Rgb = [number, number, number];

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

const toHex = (rgb: Rgb) =>
	"#" +
	rgb
		.map((c) =>
			Math.round(Math.min(255, Math.max(0, c)))
				.toString(16)
				.padStart(2, "0")
		)
		.join("");

// Linear sRGB mix, like color-mix(in srgb); amount is the share of `to`
export function mix(from: string, to: string, amount: number): string {
	const a = toRgb(from);
	const b = toRgb(to);
	return toHex(a.map((c, i) => c + (b[i] - c) * amount) as Rgb);
}

function luminance(hex: string) {
	const [r, g, b] = toRgb(hex).map((c) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (high + 0.05) / (low + 0.05);
}

// The smallest step toward `to` that reaches the target contrast against `against`
export function lift(color: string, to: string, against: string, target: number): string {
	for (let step = 0; step <= 20; step++) {
		const candidate = mix(color, to, step / 20);

		if (contrast(candidate, against) >= target) {
			return candidate;
		}
	}

	return to;
}

let canvasContext: CanvasRenderingContext2D | null | undefined;

// Any CSS colour (rgb(), color-mix(), names...) to #rrggbb, flattened onto `under`
export function cssColorToHex(value: string, under = "#ffffff"): string | null {
	const trimmed = value.trim();

	if (!trimmed) {
		return null;
	}

	const direct = normalizeHex(trimmed);

	if (direct) {
		return direct;
	}

	if (canvasContext === undefined) {
		canvasContext = document
			.createElement("canvas")
			.getContext("2d", {willReadFrequently: true});
	}

	if (!canvasContext) {
		return null;
	}

	const ctx = canvasContext;
	ctx.canvas.width = 1;
	ctx.canvas.height = 1;
	ctx.fillStyle = under;
	ctx.fillRect(0, 0, 1, 1);
	// An invalid colour leaves fillStyle unchanged; check it took
	ctx.fillStyle = "#010203";
	ctx.fillStyle = trimmed;

	if (ctx.fillStyle === "#010203" && trimmed.toLowerCase() !== "#010203") {
		return null;
	}

	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
	return toHex([r, g, b]);
}

const styleId = "theme-custom-colors";

function styleElement(): HTMLStyleElement {
	let element = document.getElementById(styleId) as HTMLStyleElement | null;

	if (!element) {
		element = document.createElement("style");
		element.id = styleId;
		// After the theme, before the user's own stylesheet so that still wins
		const userCss = document.getElementById("user-specified-css");
		document.head.insertBefore(element, userCss);
	}

	return element;
}

// The theme's own colours, without the user's changes
export function readThemeColors(): Record<string, string> {
	const element = styleElement();
	const wasDisabled = element.disabled;
	element.disabled = true;
	const style = getComputedStyle(document.documentElement);
	const window = cssColorToHex(style.getPropertyValue("--window-bg-color")) ?? "#ffffff";
	const result: Record<string, string> = {window};

	for (const field of allFields) {
		if (field.key === "window") {
			continue;
		}

		result[field.key] =
			cssColorToHex(style.getPropertyValue(field.property), window) ?? "#000000";
	}

	// Sidebar text sits on the sidebar, not the window
	result.sidebarText =
		cssColorToHex(style.getPropertyValue("--sidebar-text-color"), result.sidebar) ??
		result.sidebarText;
	element.disabled = wasDisabled;
	return result;
}

// Everything the accent drives, picked so text stays readable on it and around it
export function accentProperties(accent: string, base: Record<string, string>) {
	const window = base.window;
	const onAccent = ["#ffffff", "#111111", window, base.text].reduce((best, candidate) =>
		contrast(candidate, accent) > contrast(best, accent) ? candidate : best
	);
	const towardText =
		contrast("#ffffff", window) > contrast("#000000", window) ? "#ffffff" : "#000000";
	const [r, g, b] = toRgb(accent);

	return {
		"--button-color": accent,
		"--button-text-color-hover": onAccent,
		"--link-color": lift(accent, towardText, window, 4.5),
		"--focus-ring-color": `rgb(${r} ${g} ${b} / 45%)`,
		"--logo-accent-color": accent,
	};
}

export function themeColorsCss(colors: ThemeColors, base: Record<string, string>): string {
	const properties: Record<string, string> = {};
	const effective = {...base, ...colors} as Record<string, string>;

	for (const field of customFields) {
		const value = colors[field.key];

		if (value) {
			properties[field.property] = value;
		}
	}

	if (colors.accent) {
		Object.assign(properties, accentProperties(colors.accent, effective));
	}

	const lines = Object.entries(properties).map(([name, value]) => `\t${name}: ${value};`);
	return lines.length > 0 ? `:root {\n${lines.join("\n")}\n}\n` : "";
}

// Issues worth a warning next to a field
export function contrastIssue(
	field: ThemeColorField,
	colors: Record<string, string>
): string | null {
	if (!field.contrastWith) {
		return null;
	}

	const ratio = contrast(colors[field.key], colors[field.contrastWith]);
	const target = field.key === "accent" ? 3 : field.key === "muted" ? 3 : 4.5;
	return ratio < target ? `Low contrast (${ratio.toFixed(1)}:1)` : null;
}

/** The main window's colour now, which names are drawn on (see nickColor.ts) */
export const windowColor = ref("#ffffff");

export function applyThemeColors(colors: ThemeColors | undefined) {
	const element = styleElement();
	element.textContent =
		colors && Object.keys(colors).length > 0 ? themeColorsCss(colors, readThemeColors()) : "";

	const style = getComputedStyle(document.documentElement);
	windowColor.value = cssColorToHex(style.getPropertyValue("--window-bg-color")) ?? "#ffffff";
}

// Style groups a theme changes beyond colour; the user can switch each per theme.
// Themes guard those rules with :root:not(.theme-no-<group>); "shadows" also
// clears --shadow-color, so core's popup shadows go too. Opt-in groups start
// off and set .theme-<group> when switched on instead.
export const styleGroups = [
	{key: "font", label: "Theme font", optIn: false},
	{key: "rounded", label: "Rounded corners", optIn: false},
	{key: "glow", label: "Glows", optIn: false},
	{key: "shadows", label: "Shadows", optIn: false},
	{key: "layout", label: "Layout details", optIn: false},
	{key: "ripples", label: "Ripples", optIn: true},
] as const;

export type StyleGroup = (typeof styleGroups)[number]["key"];
const groupKeys = new Set<string>(styleGroups.map((group) => group.key));

// {themeName: ["font", ...]}, the groups switched away from their default
// (off for most, on for opt-in groups)
export type ThemeStyleOff = Record<string, StyleGroup[]>;

export function parseThemeStyleOff(raw: unknown): ThemeStyleOff {
	if (typeof raw !== "string" || raw === "") {
		return {};
	}

	let value: unknown;

	try {
		value = JSON.parse(raw);
	} catch {
		return {};
	}

	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return {};
	}

	const result: ThemeStyleOff = {};

	for (const [theme, groups] of Object.entries(value as Record<string, unknown>)) {
		if (!Array.isArray(groups)) {
			continue;
		}

		// "effects" was glows and shadows in one switch
		const expanded = groups.flatMap((g: unknown) =>
			g === "effects" ? ["glow", "shadows"] : [g]
		);
		const clean = [
			...new Set(
				expanded.filter((g): g is StyleGroup => typeof g === "string" && groupKeys.has(g))
			),
		];

		if (clean.length > 0) {
			result[theme] = clean;
		}
	}

	return result;
}

export function serializeThemeStyleOff(off: ThemeStyleOff): string {
	const kept = Object.entries(off).filter(([, groups]) => groups.length > 0);
	return kept.length > 0 ? JSON.stringify(Object.fromEntries(kept)) : "";
}

export function isStyleOn(group: StyleGroup, flipped: StyleGroup[]) {
	const optIn = styleGroups.find((g) => g.key === group)?.optIn ?? false;
	return flipped.includes(group) === optIn;
}

export function applyThemeStyleOff(groups: StyleGroup[] | undefined) {
	const root = document.documentElement;

	for (const group of styleGroups) {
		const flipped = !!groups?.includes(group.key);
		root.classList.toggle(
			group.optIn ? `theme-${group.key}` : `theme-no-${group.key}`,
			flipped
		);
	}
}

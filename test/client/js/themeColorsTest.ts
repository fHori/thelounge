import {expect} from "vitest";
import {
	accentProperties,
	contrast,
	contrastIssue,
	accentField,
	customFields,
	normalizeHex,
	parseThemeCustom,
	isStyleOn,
	parseThemeStyleOff,
	serializeThemeStyleOff,
	serializeThemeCustom,
	supportedThemeColors,
	themeColorsCss,
} from "../../../client/js/themeColors";
import {themeColorKeys} from "../../../shared/themeOptions";

const darkBase = {
	window: "#0e1217",
	text: "#f2f5f8",
	muted: "#a8b4c4",
	sidebar: "#0a0d11",
	sidebarText: "#a8b4c4",
	accent: "#a78bfa",
};

describe("Theme colours", function () {
	it("normalizes hex values and rejects anything else", function () {
		expect(normalizeHex("#ABCDEF")).toBe("#abcdef");
		expect(normalizeHex("abcdef")).toBe("#abcdef");
		expect(normalizeHex("#abc")).toBe("#aabbcc");
		expect(normalizeHex("red")).toBeNull();
		expect(normalizeHex("#abcd")).toBeNull();
		expect(normalizeHex(42)).toBeNull();
	});

	it("keeps only known fields with valid colours, per theme", function () {
		const parsed = parseThemeCustom(
			JSON.stringify({
				horizon: {accent: "#FF0000", text: "nope", bogus: "#000000"},
				empty: {accent: "x"},
				broken: "#fff",
				daylight: {window: "#fafafa"},
			})
		);
		expect(parsed).toEqual({horizon: {accent: "#ff0000"}, daylight: {window: "#fafafa"}});
		expect(parseThemeCustom("not json")).toEqual({});
		expect(parseThemeCustom("")).toEqual({});
		expect(parseThemeCustom("[1]")).toEqual({});
	});

	it("drops themes with no changes when saving", function () {
		expect(serializeThemeCustom({a: {}, b: {accent: "#123456"}})).toBe(
			'{"b":{"accent":"#123456"}}'
		);
		expect(serializeThemeCustom({a: {}})).toBe("");
	});

	it("derives readable button text and links from the accent", function () {
		const light = accentProperties("#ffd400", {
			...darkBase,
			window: "#ffffff",
			text: "#222222",
		});
		expect(light["--button-color"]).toBe("#ffd400");
		// Dark text on a yellow button
		expect(contrast(light["--button-text-color-hover"], "#ffd400")).toBeGreaterThan(4.5);
		// A yellow link is darkened until it reads on white
		expect(contrast(light["--link-color"], "#ffffff")).toBeGreaterThanOrEqual(4.5);

		const dark = accentProperties("#3b0a8f", darkBase);
		// A dark purple link is lightened on a dark window
		expect(contrast(dark["--link-color"], darkBase.window)).toBeGreaterThanOrEqual(4.5);
		expect(dark["--focus-ring-color"]).toBe("rgb(59 10 143 / 45%)");
		// The logo's orange half follows the accent too
		expect(dark["--logo-accent-color"]).toBe("#3b0a8f");
	});

	it("writes only the colours the user changed", function () {
		expect(themeColorsCss({}, darkBase)).toBe("");
		const css = themeColorsCss({window: "#101010", accent: "#e5484d"}, darkBase);
		expect(css).toContain("--window-bg-color: #101010;");
		expect(css).toContain("--button-color: #e5484d;");
		expect(css).toContain("--link-color:");
		expect(css).not.toContain("--body-color:");
	});

	it("warns about text that doesn't stand out from its background", function () {
		const text = customFields.find((field) => field.key === "text")!;
		expect(contrastIssue(text, {...darkBase, text: "#1a1f25"})).toMatch(/^Low contrast/);
		expect(contrastIssue(text, darkBase)).toBeNull();
		expect(contrastIssue(accentField, {...darkBase, accent: "#141a21"})).toMatch(/Low/);
	});

	it("keeps only known style groups that are switched off, per theme", function () {
		expect(
			parseThemeStyleOff(
				JSON.stringify({
					xseek: ["font", "bogus", "font", "glow"],
					horizon: [],
					x: "font",
				})
			)
		).toEqual({xseek: ["font", "glow"]});
		expect(parseThemeStyleOff('{"midnight":["effects","glow"]}')).toEqual({
			midnight: ["glow", "shadows"],
		});
		expect(parseThemeStyleOff("{")).toEqual({});
		expect(serializeThemeStyleOff({a: [], b: ["layout"]})).toBe('{"b":["layout"]}');
		expect(serializeThemeStyleOff({a: []})).toBe("");
	});

	it("has the same colour keys as the theme manifest's customColors", function () {
		expect([accentField, ...customFields].map((field) => field.key)).toEqual([
			...themeColorKeys,
		]);
	});

	it("keeps only the colours a theme supports", function () {
		const colors = {accent: "#ff0000", window: "#000000", border: "#111111"};
		expect(supportedThemeColors(colors, undefined)).toEqual(colors);
		expect(supportedThemeColors(colors, ["accent", "window"])).toEqual({
			accent: "#ff0000",
			window: "#000000",
		});
		expect(supportedThemeColors(colors, [])).toEqual({});
		expect(supportedThemeColors(undefined, ["accent"])).toEqual({});
	});

	it("starts opt-in groups off and others on", function () {
		expect(isStyleOn("glow", [])).toBe(true);
		expect(isStyleOn("glow", ["glow"])).toBe(false);
		expect(isStyleOn("ripples", [])).toBe(false);
		expect(isStyleOn("ripples", ["ripples"])).toBe(true);
		expect(parseThemeStyleOff('{"xseek":["ripples"]}')).toEqual({xseek: ["ripples"]});
	});
});

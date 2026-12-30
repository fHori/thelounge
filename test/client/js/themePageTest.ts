// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from "vitest";
import {mount} from "@vue/test-utils";

const replace = vi.fn();
vi.mock("vue-router", async (original) => ({
	...(await original<typeof import("vue-router")>()),
	useRouter: () => ({replace}),
}));
vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));

import {key, store} from "../../../client/js/store.js";
import {searchSettings, settingsPages} from "../../../client/js/helpers/settingsPages";
import ThemeOptions from "../../../client/components/Settings/ThemeOptions.vue";
import ThemePage from "../../../client/components/Settings/ThemePage.vue";

const options = {
	density: {
		type: "select",
		label: "Density",
		default: "roomy",
		choices: {roomy: "Roomy", tight: "Tight"},
	},
	glow: {type: "boolean", label: "Neon glow", default: false, group: "Effects"},
};

const themes = [
	{name: "plain", displayName: "Plain", themeColor: null, options},
	{name: "fancy", displayName: "Fancy", themeColor: null, options, settingsPage: true},
	{name: "empty", displayName: "Empty", themeColor: null, settingsPage: true},
];

const global = {
	plugins: [[store, key] as never],
	stubs: {RouterLink: {template: "<a class='link'><slot /></a>"}},
};

describe("Theme settings page", function () {
	beforeEach(function () {
		store.state.serverConfiguration = {public: false, themes} as never;
		store.state.settings.theme = "plain";
		replace.mockClear();
	});

	const names = () => settingsPages().map((page) => page.name);

	it("is listed only for a theme that asks for it and has options", function () {
		expect(names()).not.toContain("Plain");
		store.state.settings.theme = "fancy";
		expect(names().slice(0, 3)).toEqual(["Appearance", "Fancy", "Messages"]);
		store.state.settings.theme = "empty";
		expect(names()).not.toContain("Empty");
	});

	it("finds the theme's options on the page they're on", function () {
		const found = () => searchSettings("neon").map((e) => [e.page, e.setting]);
		expect(found()).toEqual([["", "themeOption-glow"]]);
		store.state.settings.theme = "fancy";
		expect(found()).toEqual([["theme", "themeOption-glow"]]);
	});

	it("moves the options from Appearance, leaving a row that opens the page", async function () {
		const wrapper = mount(ThemeOptions, {props: {about: true}, global});
		expect(wrapper.find("[data-setting=themeOption-density]").exists()).toBe(true);
		expect(wrapper.find(".link").exists()).toBe(false);

		store.state.settings.theme = "fancy";
		await wrapper.vm.$nextTick();
		expect(wrapper.find("[data-setting=themeOption-density]").exists()).toBe(false);
		expect(wrapper.text()).toContain("Customise Fancy");
		expect(wrapper.find(".link").exists()).toBe(true);
		wrapper.unmount();
	});

	it("shows a select with colours as squares, under Appearance too", async function () {
		const look = {
			type: "select",
			label: "Look",
			default: "dark",
			choices: {light: "Light", dark: "Dark"},
			swatches: {light: "#ffffff", dark: "#000000"},
			group: "Colours",
		};
		store.state.serverConfiguration = {
			public: false,
			themes: [
				{name: "plain", displayName: "Plain", themeColor: null, options: {look}},
				{...themes[1], options: {...options, look}},
			],
		} as never;
		store.state.settings.theme = "fancy";
		const wrapper = mount(ThemeOptions, {props: {about: true}, global});
		const squares = wrapper.findAll<HTMLInputElement>(".theme-swatch input");
		expect(squares.map((s) => s.attributes("aria-label"))).toEqual(["Light", "Dark"]);
		expect(squares.map((s) => s.element.checked)).toEqual([false, true]);
		expect(wrapper.find("select").exists()).toBe(false);
		expect(wrapper.text()).toContain("Customise Fancy");

		await squares[0].trigger("change");
		expect(JSON.parse(store.state.settings.themeOptions)).toEqual({fancy: {look: "light"}});
		wrapper.unmount();
		store.state.settings.themeOptions = "";
	});

	it("lists a select's choices as radios, with its description in view", async function () {
		const density = {
			type: "select",
			label: "Density",
			description: "Space between rows.",
			default: "normal",
			choices: {tight: "Tight", normal: "Normal"},
			display: "radios",
		};
		store.state.serverConfiguration = {
			public: false,
			themes: [{name: "plain", displayName: "Plain", themeColor: null, options: {density}}],
		} as never;
		store.state.settings.theme = "plain";
		const wrapper = mount(ThemeOptions, {global});
		expect(wrapper.text()).toContain("Space between rows.");
		expect(wrapper.find("select").exists()).toBe(false);
		const radios = wrapper.findAll<HTMLInputElement>(".setting-radios input");
		expect(radios.map((r) => r.element.checked)).toEqual([false, true]);

		await radios[0].trigger("change");
		expect(JSON.parse(store.state.settings.themeOptions)).toEqual({plain: {density: "tight"}});
		wrapper.unmount();
		store.state.settings.themeOptions = "";
	});

	it("shows every option by section, and leaves when the theme changes", async function () {
		store.state.settings.theme = "fancy";
		const wrapper = mount(ThemePage, {global});
		expect(wrapper.find("h1").text()).toBe("Fancy");
		expect(wrapper.findAll("h2").map((h) => h.text())).toEqual(["General", "Effects"]);
		expect(wrapper.find("[data-setting=themeOption-density]").exists()).toBe(true);
		expect(wrapper.find("[data-setting=themeOption-glow]").exists()).toBe(true);

		store.state.settings.theme = "plain";
		await wrapper.vm.$nextTick();
		expect(replace).toHaveBeenCalledWith({name: "Appearance"});
		wrapper.unmount();
	});
});

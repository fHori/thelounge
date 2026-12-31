// @vitest-environment jsdom
import {expect} from "vitest";
import {store} from "../../../client/js/store";
import {applyState} from "../../../client/js/metadata";
import {avatarStyle} from "../../../client/js/avatars";
import {nickColorClass, ownNickColor, readableColor} from "../../../client/js/nickColor";
import {contrast, windowColor} from "../../../client/js/themeColors";
import colorClass from "../../../client/js/helpers/colorClass";

describe("name colours people set on IRC", function () {
	beforeEach(function () {
		store.state.settings.experimentalMetadata = true;
		store.state.settings.ownNickColors = true;
		windowColor.value = "#1a1a1e";
		applyState({
			network: "irc",
			casemapping: "rfc1459",
			users: {alice: {color: "#800080"}, bob: {pronouns: "they/them"}},
			channels: {},
		});
	});

	afterEach(function () {
		store.state.settings.experimentalMetadata = false;
		windowColor.value = "#ffffff";
	});

	it("are kept when readable, and moved until they are when not", function () {
		expect(readableColor("#a3e317", "#1a1a1e")).toBe("#a3e317");

		for (const background of ["#1a1a1e", "#ffffff", "#808080"]) {
			for (const color of ["#800080", "#a3e317", "#000000", "#ffffff"]) {
				expect(contrast(readableColor(color, background), background)).toBeGreaterThan(4.5);
			}
		}
	});

	it("follow the theme's window colour", function () {
		const dark = ownNickColor("irc", "Alice");
		windowColor.value = "#ffffff";
		expect(ownNickColor("irc", "Alice")).toBe("#800080");
		expect(dark).not.toBe("#800080");
	});

	it("give the name its class and colour, and others the theme's", function () {
		expect(nickColorClass("irc", "Alice")).toBe("color-own");
		expect(avatarStyle("irc", "Alice")).toMatchObject({
			"--nick-color": ownNickColor("irc", "Alice"),
		});
		expect(nickColorClass("irc", "bob")).toBe(colorClass("bob"));
		expect(nickColorClass("other", "Alice")).toBe(colorClass("Alice"));
	});

	it("are off with their switch", function () {
		store.state.settings.ownNickColors = false;
		expect(nickColorClass("irc", "Alice")).toBe(colorClass("Alice"));
		expect(avatarStyle("irc", "Alice")?.["--nick-color"]).toBe(undefined);
	});
});

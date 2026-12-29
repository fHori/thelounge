// @vitest-environment jsdom
import {expect} from "vitest";
import {store} from "../../../client/js/store";
import {applyState, applyUpdate} from "../../../client/js/metadata";
import {
	avatarStyle,
	avatarUrl,
	clearAvatars,
	coreAvatarUrl,
	hasAvatarSources,
	roomForAvatar,
	setAvatars,
} from "../../../client/js/avatars";

describe("avatars people set on IRC", function () {
	const stored = `storage/ab/cd/${"0".repeat(20)}.png`;
	const user = (avatar?: string) => ({
		network: "irc",
		casemapping: "rfc1459",
		users: {"bob{": {avatar}},
		channels: {},
	});

	beforeEach(function () {
		store.state.settings.experimentalMetadata = true;
		store.state.settings.showAvatars = true;
		store.state.settings.theme = "t";
		applyState(user(stored));
	});

	afterEach(function () {
		clearAvatars("pkg");
		store.state.settings.experimentalMetadata = false;
		store.state.settings.showAvatars = true;
		store.state.serverConfiguration = null;
	});

	it("are drawn by core, by the network's own nick rules", function () {
		expect(coreAvatarUrl("irc", "Bob[")).toContain(stored);
		expect(coreAvatarUrl("other", "Bob[")).toBe(null);
		expect(roomForAvatar("irc")).toBe(true);
		expect(roomForAvatar("other")).toBe(false);
		expect(hasAvatarSources.value).toBe(true);
	});

	it("reach a theme that draws pictures itself", function () {
		store.state.serverConfiguration = {themes: [{name: "t", drawsAvatars: true}]} as never;
		expect(coreAvatarUrl("irc", "bob{")).toBe(null);
		expect(avatarStyle("irc", "bob{")!["--tl-avatar"]).toContain(stored);
		applyUpdate({network: "irc", users: {"bob{": null}, channels: {}});
		expect(avatarStyle("irc", "bob{")).toEqual({"--tl-initials": '"B"'});
	});

	it("give way to a package's picture", function () {
		setAvatars("pkg", [{network: "irc", nick: "bob{", url: "packages/pkg/bob.png"}]);
		expect(avatarUrl("irc", "bob{")).toContain("packages/pkg/bob.png");
		setAvatars("pkg", [{network: "irc", nick: "bob{", url: null}]);
		expect(avatarUrl("irc", "bob{")).toContain(stored);
	});

	it("are off with either switch, and only from this server's storage", function () {
		store.state.settings.showAvatars = false;
		expect(avatarUrl("irc", "bob{")).toBe(null);
		store.state.settings.showAvatars = true;
		store.state.settings.experimentalMetadata = false;
		expect(avatarUrl("irc", "bob{")).toBe(null);
		store.state.settings.experimentalMetadata = true;
		applyState(user("https://evil.example/a.png"));
		expect(avatarUrl("irc", "bob{")).toBe(null);
	});
});

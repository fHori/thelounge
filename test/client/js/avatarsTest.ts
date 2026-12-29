import {expect} from "vitest";
import {store} from "../../../client/js/store";
import {
	avatarStyle,
	avatarUrl,
	clearAvatars,
	coreAvatarUrl,
	initialsFor,
	roomForAvatar,
	setAvatars,
	usableAvatarUrl,
} from "../../../client/js/avatars";

const image = "packages/pics/x/img/a.png";
const other = "packages/other/x/img/b.png";
const absolute = (path: string) => new URL(path, document.baseURI).href;

describe("profile pictures", function () {
	const configuration = store.state.serverConfiguration;

	afterEach(function () {
		clearAvatars("pics");
		clearAvatars("a-other");
		store.state.settings.showAvatars = true;
		store.state.serverConfiguration = configuration;
		store.state.settings.theme = "default";
	});

	it("takes only addresses this Lounge serves for packages and stored files", function () {
		expect(usableAvatarUrl(image)).toBe(absolute(image));
		expect(usableAvatarUrl("storage/aa/bb.png")).toBe(absolute("storage/aa/bb.png"));

		for (const url of [
			"https://evil.example/packages/a.png",
			"//evil.example/packages/a.png",
			"javascript:alert(1)",
			"data:image/png;base64,AAAA",
			"packages/../logout",
			"settings",
			null,
			7,
		]) {
			expect(usableAvatarUrl(url), String(url)).toBeNull();
		}
	});

	it("finds pictures by network and nick, in package-name order", function () {
		setAvatars("pics", [{network: "n1", nick: "Bob", url: image}]);
		expect(avatarUrl("n1", "bOB")).toBe(absolute(image));
		expect(avatarUrl("n2", "bob")).toBeNull();

		setAvatars("a-other", [{network: "n1", nick: "bob", url: other}]);
		expect(avatarUrl("n1", "bob")).toBe(absolute(other));

		setAvatars("a-other", [{network: "n1", nick: "bob", url: null}]);
		expect(avatarUrl("n1", "bob")).toBe(absolute(image));

		store.state.settings.showAvatars = false;
		expect(avatarUrl("n1", "bob")).toBeNull();
	});

	it("skips entries that make no sense", function () {
		setAvatars("pics", [null, {}, {network: "n1", nick: "", url: image}] as never);
		setAvatars("pics", "nope" as never);
		expect(avatarUrl("n1", "")).toBeNull();
	});

	it("leaves drawing to a theme that says it draws them", function () {
		setAvatars("pics", [{network: "n1", nick: "bob", url: image}]);
		expect(coreAvatarUrl("n1", "bob")).toBe(absolute(image));
		expect(avatarStyle("n1", "bob")).toBeUndefined();
		expect(roomForAvatar("n1")).toBe(true);
		expect(roomForAvatar("n3")).toBe(false);

		store.state.serverConfiguration = {
			themes: [{name: "drawer", displayName: "D", themeColor: null, drawsAvatars: true}],
		} as never;
		store.state.settings.theme = "drawer";
		expect(coreAvatarUrl("n1", "bob")).toBeNull();
		expect(avatarStyle("n1", "bob")).toEqual({
			"--tl-avatar": `url("${absolute(image)}")`,
			"--tl-initials": '""',
		});
		expect(avatarStyle("n1", "BareMetal")).toEqual({"--tl-initials": '"BM"'});
	});

	it("makes initials", function () {
		expect(initialsFor("BareMetal")).toBe("BM");
		expect(initialsFor("sable")).toBe("S");
		expect(initialsFor("foo_bar_baz")).toBe("FB");
		expect(initialsFor("__")).toBe("__");
	});
});

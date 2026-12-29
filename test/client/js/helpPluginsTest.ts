import {expect, vi} from "vitest";
import {mount} from "@vue/test-utils";

const emit = vi.hoisted(() => vi.fn());
vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit},
}));

import Plugins from "../../../client/components/Help/Plugins.vue";
import {packageTitle} from "../../../client/js/helpers/installedPackages";
import {helpPages} from "../../../client/js/helpers/helpPages";
import {key, store} from "../../../client/js/store";

const builtIn = {name: "default", displayName: "Default", themeColor: null};

const configure = (config: object) => {
	store.state.serverConfiguration = config as any;
};

describe("the plugins and themes page", function () {
	afterEach(function () {
		store.state.serverConfiguration = null;
		store.state.versionData = null;
		store.state.settings.theme = "default";
	});

	it("lists plugins and installed themes with their details", async function () {
		configure({
			themes: [
				builtIn,
				{
					name: "%40x%2Fnight",
					displayName: "Night",
					themeColor: null,
					version: "1.2.0",
					repositoryUrl: "https://github.com/x/night",
				},
			],
			plugins: [
				{
					name: "thelounge-dice",
					displayName: "thelounge-dice",
					version: "0.4.0",
					upstream: true,
					description: "Rolls dice",
					author: "Sable",
					commands: ["roll"],
				},
			],
		});
		store.state.settings.theme = "%40x%2Fnight";
		const wrapper = mount(Plugins, {global: {plugins: [[store, key]]}});
		const [dice, night] = wrapper.findAll(".help-package");

		expect(wrapper.findAll(".help-package")).to.have.length(2);
		expect(dice.text()).to.match(/Dice.*4\.x.*Rolls dice.*\/roll.*0\.4\.0.*by Sable/s);
		expect(dice.find("a").exists()).to.equal(false);
		expect(night.text()).to.match(/Night.*In use.*1\.2\.0.*GitHub/s);
		expect(night.find("a").attributes("href")).to.equal("https://github.com/x/night");
		expect(emit.mock.calls).to.deep.equal([["changelog"]]);
		expect(wrapper.text()).to.not.contain("Update available");

		store.state.versionData = {packageUpdates: ["@x/night"]};
		await wrapper.vm.$nextTick();
		expect(night.text()).to.contain("Update available");
		expect(dice.text()).to.not.contain("Update available");
		expect(wrapper.text()).to.contain("thelounge upgrade");
	});

	it("is in the menu when there is something to list", function () {
		const listed = () => helpPages().some((page) => page.path === "plugins");

		configure({themes: [builtIn], plugins: []});
		expect(listed()).to.equal(false);
		configure({themes: [builtIn, {...builtIn, name: "night", version: "1.0.0"}], plugins: []});
		expect(listed()).to.equal(true);
	});

	it("shortens package names only when they have no name of their own", function () {
		const same = (name: string) => packageTitle(name, name);
		expect(same("thelounge-tracker-avatars")).to.equal("Tracker avatars");
		expect(same("@x/thelounge-plugin-dice")).to.equal("Dice");
		expect(same("am")).to.equal("am");
		expect(packageTitle("thelounge-dice", "Dice Roller")).to.equal("Dice Roller");
	});
});

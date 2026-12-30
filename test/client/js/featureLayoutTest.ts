import {beforeEach, afterEach, describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";
import {store, key} from "../../../client/js/store";
import storage from "../../../client/js/localStorage";
import HomeDirectMessages from "../../../client/components/HomeDirectMessages.vue";

const global = {
	plugins: [[store, key]] as never,
	stubs: {Channel: {props: ["channel"], template: "<i>{{ channel.name }}</i>"}},
};
const chan = (id: number, name: string, type: string, unread = 0) => ({
	id,
	name,
	type,
	unread,
	highlight: unread,
	muted: false,
	messages: [],
	users: [],
});

describe("features on themes without their own layout for them", function () {
	beforeEach(function () {
		storage.set("thelounge.state.homeDmsCollapsed", "false");
		store.commit("networks", [
			{
				uuid: "n",
				name: "net",
				channels: [chan(1, "net", "lobby"), chan(2, "bob", "query", 3)],
			},
		] as never);
		store.state.settings.theme = "t";
		store.commit("homeOpen", false);
	});

	afterEach(function () {
		store.state.serverConfiguration = null;
		store.commit("networks", []);
	});

	it("folds the direct messages of every network, and remembers it", async function () {
		const wrapper = mount(HomeDirectMessages, {global});
		const button = wrapper.find(".home-button");
		expect(wrapper.text()).toContain("bob");
		expect(button.attributes("aria-expanded")).toBe("true");

		await button.trigger("click");
		expect(wrapper.text()).not.toContain("bob");
		expect(wrapper.find(".home-unread").text()).toBe("1");
		expect(store.state.homeOpen).toBe(false);
		wrapper.unmount();

		expect(mount(HomeDirectMessages, {global}).text()).not.toContain("bob");
	});

	it("opens the theme's own place for them instead, when it has one", async function () {
		store.state.serverConfiguration = {
			themes: [{name: "t", features: {homeDms: true}}],
		} as never;
		const wrapper = mount(HomeDirectMessages, {global});
		await wrapper.find(".home-button").trigger("click");
		expect(store.state.homeOpen).toBe(true);
		expect(wrapper.text()).toContain("bob");
		expect(wrapper.find(".home-button").attributes("aria-expanded")).toBeUndefined();
	});
});

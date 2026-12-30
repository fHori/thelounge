import {expect, vi} from "vitest";
import {mount} from "@vue/test-utils";
import {createMemoryHistory, createRouter} from "vue-router";

const {emit, signout} = vi.hoisted(() => ({emit: vi.fn(), signout: vi.fn()}));
vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit},
}));
vi.mock("../../../client/js/auth", () => ({default: {signout}}));

import Settings from "../../../client/components/Windows/Settings.vue";
import eventbus from "../../../client/js/eventbus";
import {key, store} from "../../../client/js/store";

const open = (config: object) => {
	store.state.serverConfiguration = {version: "1.2.3", gitCommit: null, ...config} as never;
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [{path: "/:any(.*)*", component: {template: "<i />"}}],
	});

	return mount(Settings, {
		global: {plugins: [router, [store, key]], stubs: {SidebarToggle: true, ThemeSlot: true}},
	});
};

describe("the settings menu", function () {
	afterEach(function () {
		store.state.serverConfiguration = null;
	});

	it("logs out only after a yes", async function () {
		let answer: (yes: boolean) => void = () => undefined;
		const asked = vi.fn((_options: object, callback: typeof answer) => {
			answer = callback;
		});
		eventbus.on("confirm-dialog", asked);
		const wrapper = open({public: false});

		await wrapper.find(".icon-log-out").trigger("click");
		expect(asked.mock.calls).to.have.length(1);
		answer(false);
		expect(emit.mock.calls).to.deep.equal([]);
		expect(signout.mock.calls).to.have.length(0);

		answer(true);
		expect(emit.mock.calls).to.deep.equal([["sign-out"]]);
		expect(signout.mock.calls).to.have.length(1);
		eventbus.off("confirm-dialog", asked);
	});

	it("has no way to log out in public mode", function () {
		expect(open({public: true}).find(".icon-log-out").exists()).to.equal(false);
	});

	it("shows the version", function () {
		const foot = (config: object) => open(config).find(".settings-nav-foot").text();

		expect(foot({})).to.equal("v1.2.3");
		expect(foot({gitCommit: "abc1234"})).to.equal("v1.2.3 (abc1234)");
	});
});

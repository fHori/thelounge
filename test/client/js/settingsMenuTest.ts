import {expect, vi} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";
import {createMemoryHistory, createRouter} from "vue-router";

const {emit, signout} = vi.hoisted(() => ({emit: vi.fn(), signout: vi.fn()}));
vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit},
}));
vi.mock("../../../client/js/auth", () => ({default: {signout}}));

import Settings from "../../../client/components/Windows/Settings.vue";
import eventbus from "../../../client/js/eventbus";
import {key, store} from "../../../client/js/store";

const open = (config: object, page: object = {template: "<i />"}) => {
	store.state.serverConfiguration = {version: "1.2.3", gitCommit: null, ...config} as never;
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [{path: "/:any(.*)*", component: page}],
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

	it("lists the open page's sections, and goes to one", async function () {
		const wrapper = open(
			{public: false},
			{
				template: "<div><h2>First</h2><h2><span>Second</span> on</h2></div>",
			}
		);
		const scrolled = vi.fn();
		await flushPromises();

		const items = () => wrapper.findAll(".settings-nav-sections button");
		expect(items().map((item) => item.text())).to.deep.equal(["First", "Second"]);

		wrapper.findAll("h2")[1].element.scrollIntoView = scrolled;
		await items()[1].trigger("click");
		expect(scrolled.mock.calls).to.have.length(1);
		expect(items()[1].attributes("aria-current")).to.equal("location");

		await wrapper.find("input[type=search]").setValue("theme");
		expect(items()).to.have.length(0);
	});

	it("doesn't list a single section", async function () {
		const wrapper = open({public: false}, {template: "<div><h2>Only</h2></div>"});
		await flushPromises();
		expect(wrapper.find(".settings-nav-sections").exists()).to.equal(false);
	});

	it("shows the version, and copies it", async function () {
		const version = (config: object) => open(config).find(".settings-nav-version");

		expect(version({}).text()).to.equal("v1.2.3");

		const wrapper = open({gitCommit: "abc1234"});
		const button = wrapper.find(".settings-nav-version");
		expect(button.text()).to.equal("v1.2.3 (abc1234)");

		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", {clipboard: {writeText}});
		await button.trigger("click");
		await flushPromises();
		vi.unstubAllGlobals();

		expect(writeText).toHaveBeenCalledWith("v1.2.3 (abc1234)");
		const tip = wrapper.find(".settings-nav-foot .tooltipped");
		expect(tip.attributes("aria-label")).to.equal("Copied");
		await tip.trigger("mouseleave");
		expect(tip.attributes("aria-label")).to.equal("Click to copy version");
	});

	it("copies without the clipboard API, and says when it can't", async function () {
		const wrapper = open({});
		const exec = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
		document.execCommand = exec;
		vi.stubGlobal("navigator", {});
		const tip = wrapper.find(".settings-nav-foot .tooltipped");

		for (const label of ["Copied", "Couldn't copy"]) {
			await wrapper.find(".settings-nav-version").trigger("click");
			await flushPromises();
			expect(tip.attributes("aria-label")).to.equal(label);
		}

		vi.unstubAllGlobals();
		expect(exec).toHaveBeenCalledWith("copy");
		expect(document.querySelector("body > textarea")).to.equal(null);
	});

	it("links to the project and About", function () {
		const links = open({}).findAll(".settings-nav-links a");

		expect(links.map((a) => a.attributes("href"))).to.deep.equal([
			"https://github.com/fHori/thelounge",
			"/help",
		]);
	});

	describe("you, over it", function () {
		beforeEach(function () {
			Element.prototype.scrollTo = vi.fn() as never; // jsdom has none
		});

		afterEach(function () {
			store.state.networks = [];
			store.state.username = null;
		});

		it("shows your account and opens the account page", async function () {
			store.state.networks = [{uuid: "a", name: "Example", nick: "other"}] as never;
			store.state.username = "BlueMoon";
			const wrapper = open({public: false}, {template: "<b>{{ $route.path }}</b>"});
			const user = wrapper.find("button.settings-user");
			expect(user.find(".settings-user-name").text()).to.equal("BlueMoon");
			expect(user.find(".settings-user-picture").text()).to.equal("BM");
			expect(user.find(".settings-user-about").text()).to.equal("Edit account");

			await user.trigger("click");
			await flushPromises();
			expect(wrapper.find("b").text()).to.equal("/settings/account");
		});

		it("shows the account's name without networks", function () {
			store.state.username = "sable";
			expect(open({public: false}).find(".settings-user-name").text()).to.equal("sable");
		});

		it("has no account to open in public mode", function () {
			expect(open({public: true}).find(".settings-user").exists()).to.equal(false);
			store.state.networks = [{uuid: "a", name: "Example", nick: "BlueMoon"}] as never;
			const user = open({public: true}).find(".settings-user");
			expect(user.element.tagName).to.equal("DIV");
			expect(user.find(".settings-user-about").text()).to.equal("Example");
		});
	});
});

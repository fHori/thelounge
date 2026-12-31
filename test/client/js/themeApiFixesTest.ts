// @vitest-environment jsdom
import {expect, vi} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";
import {defineComponent, h, nextTick} from "vue";
import socket from "../../../client/js/socket";
import {store, key} from "../../../client/js/store";

// The socket is a stand-in without events: keep the handlers to call them
const handlers = new Map<string, ((data?: unknown) => void)[]>();
vi.spyOn(socket, "on").mockImplementation(((event: string, fn: () => void) => {
	handlers.set(event, [...(handlers.get(event) || []), fn]);
	return socket;
}) as never);
const receive = (event: string, data?: unknown) => handlers.get(event)?.forEach((fn) => fn(data));

const {getProfile} = await import("../../../client/js/profiles");
const {networkFavicon} = await import("../../../client/js/packageStorage");
const {apiFor, slots} = await import("../../../client/js/themeModules");
const {router} = await import("../../../client/js/router");
const {applyThemeOptions} = await import("../../../client/js/themeOptions");
const {default: QuickSwitcher} = await import("../../../client/components/QuickSwitcher.vue");
const {default: ThemeSlot} = await import("../../../client/components/ThemeSlot.vue");
const {default: Username} = await import("../../../client/components/Username.vue");
const {default: DetailsMembers} = await import("../../../client/components/DetailsMembers.vue");
const {default: ConversationDetails} =
	await import("../../../client/components/Windows/ConversationDetails.vue");

const global = {plugins: [[store, key]] as never};
const chan = (id: number, name: string, type = "channel") => ({
	id,
	name,
	type,
	topic: "",
	unread: 0,
	highlight: 0,
	muted: false,
	users: [] as unknown[],
	messages: [],
});

const setNetwork = (...channels: ReturnType<typeof chan>[]) => {
	const network = {uuid: "n", name: "net", nick: "me", status: {connected: true}, channels};
	store.commit("networks", [network] as never);
	return store.state.networks[0];
};

describe("theme API", function () {
	const emit = vi.spyOn(socket, "emit");
	const sent = (event: string) =>
		emit.mock.calls
			.filter(([name]) => name === event)
			.map(([, data]) => data as Record<string, unknown>);

	beforeEach(function () {
		emit.mockClear();
	});

	afterEach(function () {
		vi.useRealTimers();
		store.state.activeChannel = undefined;
		store.state.serverConfiguration = null;
	});

	it("stops loading a profile without an answer, and asks again once reconnected", function () {
		vi.useFakeTimers();
		expect(getProfile(1, "bob").loading).toBe(true);
		vi.advanceTimersByTime(10000);
		expect(getProfile(1, "bob").loading).toBe(false);
		expect(sent("profile:get")).toHaveLength(1);

		receive("init");
		expect(getProfile(1, "bob").loading).toBe(true);
		receive("disconnect");
		expect(getProfile(1, "bob").loading).toBe(false);
		expect(sent("profile:get")).toHaveLength(2);
	});

	it("asks the server for a new profile on refresh", function () {
		getProfile(2, "bob");
		receive("profile:info", {target: 2, nick: "bob", profile: {nick: "bob"}});
		getProfile(2, "bob", true);
		expect(sent("profile:get").map((data) => data.refresh)).toEqual([false, true]);
	});

	it("tells when a package's saved values are there", async function () {
		const api = apiFor("pkg");
		const ready = vi.fn();
		void api.storage.ready.then(() => {
			ready(api.storage.get("k"));
		});
		await flushPromises();
		expect(api.has("storage.ready")).toBe(true);
		expect(ready).not.toHaveBeenCalled();
		receive("package:storage:all", {pkg: {k: 1}});
		await flushPromises();
		expect(ready).toHaveBeenCalledWith(1);
	});

	it("asks for a missing network icon again after a while", async function () {
		vi.useFakeTimers();
		const first = networkFavicon("n");
		receive("network:favicon", {uuid: "n", dataUrl: null});
		expect(await first).toBe(null);
		void networkFavicon("n");
		expect(sent("network:favicon")).toHaveLength(1);
		vi.advanceTimersByTime(5 * 60 * 1000);
		void networkFavicon("n");
		expect(sent("network:favicon")).toHaveLength(2);
	});

	it("asks for a network icon again at once on a refresh", async function () {
		const first = networkFavicon("r");
		receive("network:favicon", {uuid: "r", dataUrl: "data:old"});
		expect(await first).toBe("data:old");
		const again = networkFavicon("r", true);
		expect(networkFavicon("r", true)).toBe(again);
		expect(sent("network:favicon")).toHaveLength(2);
		receive("network:favicon", {uuid: "r", dataUrl: "data:new"});
		expect(await again).toBe("data:new");
		expect(await networkFavicon("r")).toBe("data:new");
	});

	it("keeps the quick switcher's choice when a message arrives", async function () {
		const network = setNetwork(chan(1, "net", "lobby"), chan(2, "#aa"), chan(3, "#bb"));
		const wrapper = mount(QuickSwitcher, {global});
		store.commit("quickSwitcherOpen", true);
		await nextTick();
		const selected = () => wrapper.find(".selected .quick-switcher-label").text();
		const input = wrapper.find("input");
		await input.trigger("keydown", {key: "ArrowDown"});
		expect(selected()).toBe("#aa");
		network.channels[2].unread = 1;
		await nextTick();
		expect(selected()).toBe("#aa");
		await input.setValue("bb");
		expect(selected()).toBe("#bb");
		store.commit("quickSwitcherOpen", false);
		wrapper.unmount();
	});

	it("doesn't take the open network for one that is gone", async function () {
		const network = setNetwork(chan(1, "net", "lobby"), chan(2, "#aa"));
		store.state.activeChannel = {network, channel: network.channels[1]};
		const click = vi.fn(() => true);
		const remove = apiFor("t").hooks.register("nick.click", click);
		const props = {user: {nick: "bob"}, network: null, channel: null};
		const gone = mount(Username, {props, global});
		await gone.find(".user").trigger("click");
		expect(click).toHaveBeenLastCalledWith(
			expect.objectContaining({network: null, channel: null})
		);
		const open = mount(Username, {props: {user: {nick: "bob"}}, global});
		await open.find(".user").trigger("click");
		expect(click).toHaveBeenLastCalledWith(
			expect.objectContaining({network: expect.objectContaining({uuid: "n"})})
		);
		remove?.();
	});

	it("removes only the slot component something failed inside of", async function () {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const Broken = defineComponent({
			setup() {
				throw new Error("child");
			},
		});
		const Around = defineComponent({setup: () => () => h("div", [h(Broken)])});
		const Fine = defineComponent({setup: () => () => h("i", "fine")});
		const {register} = apiFor("t").slots;
		const removeFine = register("footer.start", Fine);
		register("footer.start", Around);
		const wrapper = mount(ThemeSlot, {props: {name: "footer.start"}, global});
		await nextTick();
		expect(slots.get("footer.start")!.map((r) => r.component)).toEqual([Fine]);
		expect(wrapper.text()).toBe("fine");
		removeFine?.();
		error.mockRestore();
	});

	it("works the accent out again once an option's stylesheet has loaded", function () {
		const options = {
			look: {type: "toggle", label: "Look", default: true, css: {true: "a.css"}},
		};
		store.state.serverConfiguration = {themes: [{name: "t", options}]} as never;
		store.state.settings.theme = "t";
		const loaded = vi.fn();
		applyThemeOptions(store, loaded);
		const link = document.querySelector("link[data-theme-option]")!;
		expect(loaded).not.toHaveBeenCalled();
		link.dispatchEvent(new Event("load"));
		expect(loaded).toHaveBeenCalledOnce();
		link.remove();
	});

	it("opens Discover when only the theme turns it on", async function () {
		store.state.appLoaded = true;
		store.state.settings.discoverChannels = false;
		store.state.settings.theme = "t";
		store.state.serverConfiguration = {themes: [{name: "t", features: {}}]} as never;
		await router.push("/discover");
		expect(router.currentRoute.value.name).not.toBe("Discover");
		store.state.serverConfiguration = {
			themes: [{name: "t", features: {discover: true}}],
		} as never;
		await router.push("/discover");
		expect(router.currentRoute.value.name).toBe("Discover");
	});

	it("draws only some of a big channel's members on the details page", function () {
		const big = chan(2, "#big");
		big.users = Array.from({length: 5000}, (_, i) => ({
			nick: `user${i}`,
			modes: i < 3 ? ["@"] : [],
			away: "",
		}));
		const network = setNetwork(chan(1, "net", "lobby"), big);
		const wrapper = mount(DetailsMembers, {
			props: {network, channel: network.channels[1]},
			global,
		});
		expect(wrapper.findAll(".details-group").map((g) => g.text())).toEqual([
			"Operators — 3",
			"Members — 4997",
		]);
		expect(wrapper.findAll(".details-member").length).toBeLessThan(100);
		wrapper.unmount();
	});

	it("asks for a details page preview again when the server was busy", async function () {
		vi.useFakeTimers();
		setNetwork(chan(1, "net", "lobby"), chan(2, "#aa"));
		store.state.appLoaded = true;
		await router.push("/chan-2/details");
		const wrapper = mount(ConversationDetails, {
			global: {plugins: [[store, key], router] as never},
		});
		const url = "https://a.test/";
		receive("details:links", {
			target: 2,
			offset: 0,
			items: [{url, msgId: 1, time: 0, from: "bob"}],
			more: false,
		});
		expect(sent("details:preview")).toEqual([{target: 2, url}]);
		receive("details:preview", {target: 2, url, preview: null, busy: true});
		expect(sent("details:preview")).toHaveLength(1);
		vi.advanceTimersByTime(10000);
		expect(sent("details:preview")).toHaveLength(2);
		wrapper.unmount();
	});

	it("tells images that are gone from ones still loading or only not shown", async function () {
		setNetwork(chan(1, "net", "lobby"), chan(2, "#aa"));
		store.state.serverConfiguration = {prefetch: true, themes: []} as never;
		store.state.appLoaded = true;
		await router.push("/chan-2/details");
		const wrapper = mount(ConversationDetails, {
			global: {plugins: [[store, key], router] as never},
		});
		const names = ["gone", "waiting", "big", "broken"];
		const url = (name: string) => `https://a.test/${name}.png`;
		receive("details:links", {
			target: 2,
			offset: 0,
			items: names.map((name) => ({url: url(name), msgId: 1, time: 0, from: "bob"})),
			more: false,
		});
		const answer = (name: string, preview: unknown) =>
			receive("details:preview", {target: 2, url: url(name), preview});
		answer("gone", null);
		answer("big", {type: "error", error: "image-too-big", thumb: ""});
		answer("broken", {type: "image", thumb: "storage/x.png"});
		await wrapper.findAll(".details-tab")[1].trigger("click");

		const tile = (name: string) => wrapper.find(`.details-media-item[href="${url(name)}"]`);
		expect(tile("gone").find(".unavailable").exists()).toBe(true);
		expect(tile("waiting").find(".loading-block").exists()).toBe(true);
		expect(tile("big").find(".details-media-placeholder.image").exists()).toBe(true);
		await tile("broken").find("img").trigger("error");
		expect(tile("broken").find(".unavailable").exists()).toBe(true);
		wrapper.unmount();
	});

	it("tells themes someone's role in messages and the member list", function () {
		const withStore = {plugins: [[store, key]] as never};
		const mode = (user: object) =>
			mount(Username, {props: {user: {nick: "bob", ...user}}, global: withStore}).attributes(
				"data-mode"
			);

		expect(mode({mode: "@"})).toBe("@");
		expect(mode({modes: ["%", "+"]})).toBe("%");
		expect(mode({mode: ""})).toBe(undefined);
		expect(mode({modes: []})).toBe(undefined);
	});
});

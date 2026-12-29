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

const {networkFavicon} = await import("../../../client/js/packageStorage");
const {apiFor, slots} = await import("../../../client/js/themeModules");
const {applyThemeOptions} = await import("../../../client/js/themeOptions");
const {default: ThemeSlot} = await import("../../../client/components/ThemeSlot.vue");
const {default: Username} = await import("../../../client/components/Username.vue");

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
});

// @vitest-environment jsdom
import {expect, vi} from "vitest";

const {socket, uploadThen} = vi.hoisted(() => ({
	socket: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
	uploadThen: vi.fn(),
}));

vi.mock("../../../client/js/socket", () => ({default: socket}));
vi.mock("../../../client/js/upload", () => ({
	default: {uploadThen, mounted: vi.fn(), unmounted: vi.fn(), abort: vi.fn()},
}));

vi.hoisted(() => {
	window.matchMedia = ((media: string) => ({
		media,
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	})) as unknown as typeof window.matchMedia;
});

import {flushPromises, mount} from "@vue/test-utils";
import {reactive} from "vue";
import ChatInput from "../../../client/components/ChatInput.vue";
import storage from "../../../client/js/localStorage";
import {store, key} from "../../../client/js/store.js";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";
import {ChanType} from "../../../shared/types/chan";

const gif = (name: string) => ({
	id: name,
	title: name,
	url: `https://gifs.example/${name}.gif`,
	preview: {url: `https://gifs.example/${name}-small.gif`, width: 1, height: 1},
});
const catUrl = gif("cat").url;

const makeChannel = (id: number, pendingMessage: string) =>
	reactive({
		id,
		name: `#chan${id}`,
		type: ChanType.CHANNEL,
		pendingMessage,
		inputHistory: [""],
		inputHistoryPosition: 0,
		users: [],
		messages: [],
	}) as unknown as ClientChan;

const network = {
	uuid: "net",
	nick: "me",
	channels: [],
	status: {connected: true},
	serverOptions: {PREFIX: {prefix: [], modes: [], symbols: []}, CHANTYPES: ["#"]},
} as unknown as ClientNetwork;

describe("Shift-clicking a GIF or sticker", function () {
	let wrapper: ReturnType<typeof mountInput>;

	function mountInput(channel: ClientChan) {
		return mount(ChatInput, {
			props: {network, channel},
			global: {plugins: [[store, key]]},
			attachTo: document.body,
		});
	}

	async function pickGif(shiftKey: boolean) {
		await wrapper.find("#gif").trigger("click");
		await wrapper.find(".gif-picker-tile.favorites").trigger("click");
		await wrapper.find(".gif-picker-send").trigger("click", {shiftKey});
		await flushPromises();
	}

	const sent = () => socket.emit.mock.calls.filter(([name]) => name === "input");

	beforeEach(function () {
		vi.clearAllMocks();
		storage.set("gifFavorites", JSON.stringify([gif("cat")]));
		storage.set("stickerRecent", JSON.stringify([gif("wave")]));
		store.commit("serverConfiguration", {gifs: ["klipy"], fileUpload: true} as never);
		Object.assign(store.state.settings, {
			gifPicker: true,
			stickerPicker: true,
			gifRehost: false,
			pickerButtons: "separate",
		});
	});

	afterEach(function () {
		wrapper.unmount();
		storage.remove("gifFavorites");
		storage.remove("stickerRecent");
	});

	it("still sends on a plain click", async function () {
		const channel = makeChannel(1, "hello");
		wrapper = mountInput(channel);
		await pickGif(false);

		expect(sent()).toEqual([["input", {target: 1, text: catUrl}]]);
		expect(channel.pendingMessage).toBe("hello");
	});

	it("adds the GIF at the cursor without sending", async function () {
		const channel = makeChannel(1, "look here");
		wrapper = mountInput(channel);
		const el = wrapper.find<HTMLTextAreaElement>("#input").element;
		el.setSelectionRange(4, 4);
		await pickGif(true);

		expect(sent()).toEqual([]);
		expect(channel.pendingMessage).toBe(`look ${catUrl} here`);
		expect(document.activeElement).toBe(el);
		expect(wrapper.find(".expression-picker").exists()).toBe(false);
	});

	it("adds a sticker without sending", async function () {
		const channel = makeChannel(1, "");
		wrapper = mountInput(channel);
		await wrapper.find("#emoji").trigger("click");
		await wrapper.find(".sticker-picker-item").trigger("click", {shiftKey: true});
		await flushPromises();

		expect(sent()).toEqual([]);
		expect(channel.pendingMessage).toBe("https://gifs.example/wave.gif ");
	});

	it("adds a rehosted GIF to the channel it was picked in", async function () {
		store.state.settings.gifRehost = true;
		const channel = makeChannel(1, "hello");
		const other = makeChannel(2, "other");
		wrapper = mountInput(channel);
		await pickGif(true);

		const {id} = socket.emit.mock.calls.find(([name]) => name === "gifs:fetch")![1];
		const onFile = socket.on.mock.calls.find(([name]) => name === "gifs:file")![1];
		onFile({id, data: new Uint8Array([1]), type: "image/gif"});
		await wrapper.setProps({channel: other});
		uploadThen.mock.calls[0][1]("https://host.example/x.gif");

		expect(sent()).toEqual([]);
		expect(channel.pendingMessage).toBe("hello https://host.example/x.gif ");
		expect(other.pendingMessage).toBe("other");
	});
});

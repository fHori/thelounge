// @vitest-environment jsdom
import {expect, vi} from "vitest";

const {socket} = vi.hoisted(() => ({
	socket: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));

vi.mock("../../../client/js/socket", () => ({default: socket}));

vi.hoisted(() => {
	window.matchMedia = ((media: string) => ({
		media,
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	})) as unknown as typeof window.matchMedia;
});

import {flushPromises, mount} from "@vue/test-utils";
import ExpressionPicker from "../../../client/components/ExpressionPicker.vue";
import {store, key} from "../../../client/js/store.js";

const searches = (kind: string) =>
	socket.emit.mock.calls
		.filter(([event, data]) => event === "gifs:search" && data.kind === kind)
		.map(([, data]) => data as {id: string; q: string});

const answer = async (id: string, name: string) => {
	const url = `https://gifs.example/${name}.gif`;
	const handler = socket.on.mock.calls.filter(([event]) => event === "gifs:results").at(-1)![1];
	handler({
		id,
		items: [{id: name, title: name, url, preview: {url, width: 1, height: 1}}],
		next: null,
	});
	await flushPromises();
};

describe("Reopening the GIF, sticker and emoji picker", function () {
	let wrapper: ReturnType<typeof mountPicker>;

	const mountPicker = () => mount(ExpressionPicker, {global: {plugins: [[store, key]]}});

	const toggle = async (tab: string) => {
		(wrapper.vm as unknown as {toggle: (tab: string) => void}).toggle(tab);
		await flushPromises();
	};

	const search = () => wrapper.find<HTMLInputElement>(".expression-picker-search");

	beforeEach(function () {
		vi.useFakeTimers();
		socket.emit.mockClear();
		socket.on.mockClear();
		store.state.serverConfiguration = {
			gifs: ["giphy"],
		} as unknown as typeof store.state.serverConfiguration;
		store.state.settings.gifPicker = true;
		store.state.settings.stickerPicker = true;
		wrapper = mountPicker();
	});

	afterEach(function () {
		wrapper.unmount();
		vi.useRealTimers();
		store.state.serverConfiguration = null;
		store.state.settings.gifPicker = false;
		store.state.settings.stickerPicker = false;
	});

	it("starts at the GIF home again, without the last search", async function () {
		await toggle("gifs");
		await search().setValue("cats");
		vi.advanceTimersByTime(400);
		const cats = searches("gifs").find(({q}) => q === "cats")!;
		expect(wrapper.find(".gif-picker-tiles").exists()).to.equal(false);

		await toggle("gifs");
		await toggle("gifs");
		expect(search().element.value).to.equal("");
		expect(wrapper.find(".gif-picker-tiles").exists()).to.equal(true);

		// The old search's answer comes late: a new search doesn't start with it
		await answer(cats.id, "cat");
		await search().setValue("dogs");
		expect(wrapper.html()).not.to.contain("cat.gif");
	});

	it("shows the newest favorite on the Favorites tile", async function () {
		const tile = () => wrapper.find<HTMLElement>(".gif-picker-tile.favorites");
		await toggle("gifs");
		expect(tile().classes()).not.to.contain("has-picture");

		await search().setValue("cats");
		vi.advanceTimersByTime(400);
		await answer(searches("gifs").find(({q}) => q === "cats")!.id, "cat");
		await wrapper.find(".gif-picker-star").trigger("click");
		await wrapper.find(".gif-picker-back").trigger("click");
		expect(tile().classes()).to.contain("has-picture");
		expect(tile().element.style.backgroundImage).to.contain("cat.gif");

		await tile().trigger("click");
		await wrapper.find(".gif-picker-star").trigger("click");
		await wrapper.find(".gif-picker-back").trigger("click");
		expect(tile().classes()).not.to.contain("has-picture");
	});

	it("shows trending stickers again, without the last search", async function () {
		await toggle("stickers");
		await answer(searches("stickers")[0].id, "trending");
		await search().setValue("cats");
		vi.advanceTimersByTime(400);
		await answer(searches("stickers").at(-1)!.id, "cat");
		expect(wrapper.html()).to.contain("cat.gif");

		await toggle("stickers");
		await toggle("stickers");
		expect(search().element.value).to.equal("");
		expect(wrapper.html()).not.to.contain("cat.gif");
		expect(searches("stickers").at(-1)!.q).to.equal("");
	});
});

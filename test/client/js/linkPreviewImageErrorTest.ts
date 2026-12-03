// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));
vi.mock("vue-router", async (importActual) => ({
	...(await importActual<typeof import("vue-router")>()),
	onBeforeRouteUpdate: vi.fn(),
}));

import {nextTick, reactive} from "vue";
import {mount} from "@vue/test-utils";
import LinkPreview from "../../../client/components/LinkPreview.vue";
import type {ClientChan, ClientLinkPreview} from "../../../client/js/types";
import {store, key} from "../../../client/js/store.js";

describe("LinkPreview image", function () {
	it("says the image could not be loaded when the host refuses it", async function () {
		const link = reactive<ClientLinkPreview>({
			type: "image",
			head: "",
			body: "",
			thumb: "https://qu.ax/x/AMmnh.png",
			size: 2176204,
			link: "https://qu.ax/x/AMmnh.png",
			shown: true,
			sourceLoaded: false,
		});

		const wrapper = mount(LinkPreview, {
			props: {link, keepScrollPosition() {}, channel: {} as ClientChan},
			global: {plugins: [[store, key]]},
		});

		await wrapper.find("img").trigger("error");
		await nextTick();

		expect(link.sourceLoaded).toBe(true);
		expect(wrapper.find("img").exists()).toBe(false);
		expect(wrapper.text()).toContain("This image could not be loaded.");
		expect(wrapper.find("em a").attributes("href")).toBe(link.link);
	});
});

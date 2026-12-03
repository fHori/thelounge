// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));
vi.mock("vue-router", async (importActual) => ({
	...(await importActual<typeof import("vue-router")>()),
	onBeforeRouteUpdate: vi.fn(),
}));

import {nextTick} from "vue";
import {mount} from "@vue/test-utils";
import LinkPreview from "../../../client/components/LinkPreview.vue";
import type {ClientChan, ClientLinkPreview} from "../../../client/js/types";
import {store, key} from "../../../client/js/store.js";
import type {SharedConfiguration} from "../../../shared/types/config.js";

const embedUrl = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";

function preview(embed?: ClientLinkPreview["embed"]) {
	const link: ClientLinkPreview = {
		type: "link",
		head: "A video",
		body: "A channel",
		thumb: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
		size: -1,
		link: "https://youtu.be/dQw4w9WgXcQ",
		shown: true,
		sourceLoaded: true,
		embed,
	};

	return mount(LinkPreview, {
		props: {link, keepScrollPosition() {}, channel: {} as ClientChan},
		global: {plugins: [[store, key]]},
	});
}

describe("LinkPreview YouTube player", function () {
	beforeEach(function () {
		store.state.settings.youtubePlayer = true;
		store.state.serverConfiguration = {youtubeEmbed: true} as SharedConfiguration;
	});

	afterEach(function () {
		store.state.settings.youtubePlayer = true;
		store.state.serverConfiguration = null;
	});

	it("plays the video in place of the thumbnail", async function () {
		const wrapper = preview({url: embedUrl, vertical: false});

		expect(wrapper.find(".play-button").exists()).toBe(true);
		expect(wrapper.find("iframe").exists()).toBe(false);

		await wrapper.find(".toggle-thumbnail").trigger("click");

		const iframe = wrapper.find(".toggle-player iframe");
		expect(iframe.attributes("src")).toBe(`${embedUrl}?autoplay=1`);
		// YouTube refuses to play without a referrer, the page sends none
		expect(iframe.attributes("referrerpolicy")).toBe("strict-origin-when-cross-origin");
		expect(iframe.attributes("title")).toBe("A video");
		expect(wrapper.find(".toggle-thumbnail").exists()).toBe(false);
		expect(wrapper.find(".toggle-content").classes()).toContain("playing");
		expect(wrapper.find(".toggle-content").classes()).not.toContain("vertical");
		expect(wrapper.find(".head").text()).toBe("A video");
	});

	it("can play when the thumbnail fails to load", async function () {
		const wrapper = preview({url: embedUrl, vertical: false});

		await wrapper.get("img.thumb").trigger("error");
		await wrapper.get("button.btn").trigger("click");

		expect(wrapper.get("iframe").attributes("src")).toBe(`${embedUrl}?autoplay=1`);
	});

	it("stops playback when disabled without restarting it when enabled", async function () {
		const wrapper = preview({url: embedUrl, vertical: false});
		await wrapper.get(".toggle-thumbnail").trigger("click");
		expect(wrapper.find("iframe").exists()).toBe(true);

		store.state.settings.youtubePlayer = false;
		await nextTick();
		expect(wrapper.find("iframe").exists()).toBe(false);

		store.state.settings.youtubePlayer = true;
		await nextTick();
		expect(wrapper.find("iframe").exists()).toBe(false);
	});

	it("uses a vertical player for shorts", async function () {
		const wrapper = preview({url: embedUrl, vertical: true});

		await wrapper.find(".toggle-thumbnail").trigger("click");

		expect(wrapper.find(".toggle-content").classes()).toContain("vertical");
	});

	it("keeps the thumbnail when the setting is off", async function () {
		store.state.settings.youtubePlayer = false;
		const wrapper = preview({url: embedUrl, vertical: false});

		expect(wrapper.find(".play-button").exists()).toBe(false);
		await wrapper.find(".toggle-thumbnail").trigger("click");
		expect(wrapper.find("iframe").exists()).toBe(false);
	});

	it("keeps the thumbnail when the server doesn't allow the player", function () {
		store.state.serverConfiguration = {youtubeEmbed: false} as SharedConfiguration;

		expect(preview({url: embedUrl, vertical: false}).find(".play-button").exists()).toBe(false);
	});

	it("only frames YouTube's no-cookie player", function () {
		for (const url of [
			"https://example.com/embed/dQw4w9WgXcQ",
			"https://www.youtube-nocookie.com.example.com/embed/x",
			"javascript:alert(1)",
		]) {
			expect(preview({url, vertical: false}).find(".play-button").exists(), url).toBe(false);
		}

		expect(preview().find(".play-button").exists()).toBe(false);
	});
});

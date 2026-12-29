// @vitest-environment jsdom
import {expect, vi} from "vitest";

const socket = vi.hoisted(() => ({on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()}));

vi.mock("../../../client/js/socket", () => ({default: socket}));

vi.hoisted(() => {
	window.matchMedia = ((media: string) => ({
		media,
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	})) as unknown as typeof window.matchMedia;
});

import {mount} from "@vue/test-utils";
import {reactive} from "vue";
import ChatInput from "../../../client/components/ChatInput.vue";
import {store, key} from "../../../client/js/store.js";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";
import {ChanType} from "../../../shared/types/chan";

describe("Enter in the text box", function () {
	const channel = reactive({
		id: 1,
		name: "#chan",
		type: ChanType.CHANNEL,
		pendingMessage: "",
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

	it("picks the suggestion instead of sending, whatever key code it has", async function () {
		// Not in jsdom; false is what a browser without it answers
		document.execCommand = () => false;
		store.commit("isConnected", true);
		store.state.settings.autocomplete = true;

		const wrapper = mount(ChatInput, {
			props: {network, channel},
			global: {plugins: [[store, key]]},
			attachTo: document.body,
		});
		const sent = () => socket.emit.mock.calls.filter(([name]) => name === "input");
		const input = wrapper.find("#input");
		await input.setValue(":fingers");
		await vi.waitFor(() =>
			expect(document.querySelector(".textcomplete-item.active")).not.toBe(null)
		);

		await input.trigger("keydown", {key: "Enter", keyCode: 229});
		await input.trigger("keypress", {key: "Enter", keyCode: 13});
		expect(sent()).toEqual([]);
		expect(channel.pendingMessage).toBe("🖐️");

		// The list is closed now, so the next one sends
		await input.trigger("keypress", {key: "Enter", keyCode: 13});
		expect(sent()).toEqual([["input", {target: 1, text: "🖐️"}]]);

		wrapper.unmount();
	});
});

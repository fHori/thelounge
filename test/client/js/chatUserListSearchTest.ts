import {expect} from "chai";
import {mount} from "@vue/test-utils";
import "../../../client/components/App.vue";
import ChatUserList from "../../../client/components/ChatUserList.vue";
import {store, key} from "../../../client/js/store.js";
import type {ClientChan, ClientNetwork} from "../../../client/js/types.js";

describe("ChatUserList search", function () {
	// jsdom lays nothing out, and the list only draws the rows in view
	beforeEach(function () {
		Object.defineProperty(HTMLElement.prototype, "clientHeight", {
			configurable: true,
			get: () => 500,
		});
	});

	afterEach(function () {
		// Back to the one jsdom defines on Element
		delete (HTMLElement.prototype as {clientHeight?: number}).clientHeight;
	});

	// The mode symbols come from the IRC server's PREFIX, so they are text
	it("shows the mode symbol as text, not HTML", async function () {
		const users = [
			// Read as HTML, "&lt" would be "<" and "<imx" the start of a tag
			{nick: "ltx", modes: ["&"], lastMessage: 0, away: ""},
			{nick: "imx", modes: ["<"], lastMessage: 0, away: ""},
		];
		const channel = {id: 7001, name: "#test", type: "channel", users} as unknown as ClientChan;
		const network = {
			uuid: "userlist-test-net",
			channels: [channel],
			serverOptions: {supportsAwayNotify: false},
		} as unknown as ClientNetwork;

		const wrapper = mount(ChatUserList, {
			props: {network, channel},
			global: {plugins: [[store, key]]},
			attachTo: document.body,
		});

		await wrapper.find("input.search").setValue("x");
		await wrapper.find(".names").trigger("scroll");
		await new Promise((resolve) => setTimeout(resolve, 50));

		const nicks = wrapper.findAll(".names .nick").map((w) => w.text());
		wrapper.unmount();

		expect(nicks).to.have.members(["&ltx", "<imx"]);
	});
});

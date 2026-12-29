import {expect} from "chai";
import {mount} from "@vue/test-utils";
import MonospaceBlock from "../../../client/components/MessageTypes/monospace_block.vue";
import ParsedMessage from "../../../client/components/ParsedMessage.vue";
import type {ClientMessage, ClientNetwork} from "../../../client/js/types.js";

const network = {
	serverOptions: {CHANTYPES: ["#"], PREFIX: {prefix: [], modeToSymbol: {}, symbols: []}},
} as unknown;

describe("Monospace block", function () {
	it("shows backticks in a server's welcome text as they are", function () {
		const text = "8I  `\" ,H' `Wb 6W'\n```\n`YHHHa. see https://example.com ```";
		const wrapper = mount(MonospaceBlock, {
			props: {
				network: network as ClientNetwork,
				message: {text} as ClientMessage,
			},
		});

		const shown = wrapper.find(".text").element;
		shown.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
		expect(shown.textContent).to.equal(text);
		expect(wrapper.find("code, pre").exists()).to.equal(false);
		expect(wrapper.find("a").attributes("href")).to.equal("https://example.com");
	});

	it("leaves code in chat messages on", function () {
		const wrapper = mount(ParsedMessage, {
			props: {network: network as ClientNetwork, text: "run `yarn build` first"},
		});

		expect(wrapper.find("code").text()).to.contain("yarn build");
	});
});

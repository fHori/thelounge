import {expect} from "chai";
import {store} from "../../../client/js/store";
import {isChannelPreviewBlocked, isPreviewBlocked} from "../../../client/js/previewBlocklist";
import type {ClientMessage, ClientNetwork} from "../../../client/js/types";

describe("preview blocklists in the client", function () {
	beforeEach(function () {
		store.state.settings.previewBlockDomains = "global.test";
		store.state.settings.previewBlockNicks = "";
	});

	afterEach(function () {
		store.state.settings.previewBlockDomains = "";
	});

	const network = {
		previewBlockChannels: "#quiet, #bots*",
		previewBlockDomains: "net.test",
		previewBlockNicks: "spam*",
	} as unknown as ClientNetwork;
	const from = (nick: string) => ({from: {nick}}) as unknown as ClientMessage;

	it("adds a network's lists to the global ones", function () {
		expect(isPreviewBlocked(from("a"), "https://global.test/x", network)).to.equal(true);
		expect(isPreviewBlocked(from("a"), "https://net.test/x", network)).to.equal(true);
		expect(isPreviewBlocked(from("a"), "https://net.test/x")).to.equal(false);
		expect(isPreviewBlocked(from("SpamBot"), "https://ok.test/", network)).to.equal(true);
		expect(isChannelPreviewBlocked(network, "#BOTS-feed")).to.equal(true);
		expect(isChannelPreviewBlocked(network, "#lounge")).to.equal(false);
	});

	it("blocks a bridged user and the bridge bot", function () {
		store.state.settings.previewBlockNicks = "spammer, relaybot";
		const bridged = (nick: string, bot: string) =>
			({from: {nick, shoutbox: true, original_nick: bot}}) as unknown as ClientMessage;

		expect(isPreviewBlocked(bridged("Spammer", "dp"), "https://ok.test/")).to.equal(true);
		expect(isPreviewBlocked(bridged("friend", "relaybot"), "https://ok.test/")).to.equal(true);
		expect(isPreviewBlocked(bridged("friend", "dp"), "https://ok.test/")).to.equal(false);
	});
});

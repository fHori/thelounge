import {expect} from "chai";
import {store} from "../../../client/js/store";
import {
	explainPreview,
	isChannelPreviewBlocked,
	isPreviewBlocked,
} from "../../../client/js/previewBlocklist";
import type {ClientMessage, ClientNetwork} from "../../../client/js/types";

describe("preview blocklists in the client", function () {
	beforeEach(function () {
		store.state.settings.previewBlockDomains = "global.test";
		store.state.settings.previewBlockNicks = "";
	});

	afterEach(function () {
		store.state.settings.previewBlockDomains = "";
	});

	const own = {channels: "#quiet, #bots*", domains: "net.test", nicks: "spam*"};
	const network = {
		previewBlockChannels: own.channels,
		previewBlockDomains: own.domains,
		previewBlockNicks: own.nicks,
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

	it("says which list stops a link, nick or channel", function () {
		expect(explainPreview("", own)).to.equal(null);
		expect(explainPreview("https://net.test/a", own)?.text).to.equal(
			"No preview: matches this network's sites"
		);
		expect(explainPreview("cdn.global.test", own)?.text).to.equal(
			"No preview: matches your global sites"
		);
		expect(explainPreview("ok.test", own)).to.deep.equal({
			blocked: false,
			text: "Gets a preview",
		});
		expect(explainPreview("spammer", own)?.blocked).to.equal(true);
		expect(explainPreview("friend", own)?.blocked).to.equal(false);
		expect(explainPreview("#Quiet", own)?.blocked).to.equal(true);
		expect(explainPreview("&local", own, ["#"])?.blocked).to.equal(false);
	});
});

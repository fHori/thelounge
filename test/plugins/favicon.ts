import {expect} from "chai";
import {faviconDomains, iconFromHtml, isPrivateAddress} from "../../server/plugins/favicon.js";

describe("network favicons", function () {
	it("tells private addresses from public ones", function () {
		for (const address of [
			"127.0.0.1",
			"10.1.2.3",
			"172.16.0.1",
			"192.168.1.1",
			"169.254.1.1",
			"100.64.0.1",
			"0.0.0.0",
			"224.0.0.1",
			"::1",
			"::",
			"fd00::1",
			"fe80::1",
			"::ffff:127.0.0.1",
			"not an address",
		]) {
			expect(isPrivateAddress(address), address).to.equal(true);
		}

		for (const address of ["185.199.110.153", "172.32.0.1", "2001:db8::1", "::ffff:8.8.8.8"]) {
			expect(isPrivateAddress(address), address).to.equal(false);
		}
	});

	it("tries the parent domain first, and nothing for IPs or single names", function () {
		expect(faviconDomains("irc.libera.chat")).to.deep.equal(["libera.chat", "irc.libera.chat"]);
		expect(faviconDomains("Libera.Chat.")).to.deep.equal(["libera.chat"]);
		expect(faviconDomains("127.0.0.1")).to.deep.equal([]);
		expect(faviconDomains("::1")).to.deep.equal([]);
		expect(faviconDomains("localhost")).to.deep.equal([]);
		expect(faviconDomains("bad host/x")).to.deep.equal([]);
	});

	it("picks the biggest icon link in a page", function () {
		const html = `
			<link rel="stylesheet" href="/a.css">
			<link rel="icon" href="/favicon-16.png" sizes="16x16">
			<link rel="mask-icon" href="/mask.svg">
			<link rel="icon" href="/favicon-64.png" sizes="64x64">
			<link href="https://cdn.example.org/touch.png" rel="apple-touch-icon">`;
		expect(iconFromHtml(html, "https://example.org/x/")).to.equal(
			"https://cdn.example.org/touch.png"
		);
		expect(
			iconFromHtml(`<link rel="shortcut icon" href="fav.ico">`, "https://e.org/p/")
		).to.equal("https://e.org/p/fav.ico");
		expect(
			iconFromHtml(`<link rel="icon" href="javascript:alert(1)">`, "https://e.org/")
		).to.equal(null);
		expect(iconFromHtml("<p>nothing</p>", "https://e.org/")).to.equal(null);
	});
});

import {expect} from "chai";
import {
	compilePreviewBlocklist,
	normalizeDomain,
	parseBlockEntries,
} from "../../shared/previewBlocklist.js";

describe("previewBlocklist", function () {
	it("reads entries from strings and arrays", function () {
		expect(parseBlockEntries("a.com, b.com\nc.com  d.com")).to.deep.equal([
			"a.com",
			"b.com",
			"c.com",
			"d.com",
		]);
		expect(parseBlockEntries(["a.com", 5, " b.com "])).to.deep.equal(["a.com", "b.com"]);
		expect(parseBlockEntries(undefined)).to.deep.equal([]);
	});

	it("normalizes domain entries", function () {
		for (const entry of [
			"Example.com",
			"*.example.com",
			".example.com",
			"https://example.com/path?q",
			"example.com.",
			"user@example.com:8080",
		]) {
			expect(normalizeDomain(entry)).to.equal("example.com");
		}
	});

	it("blocks a domain and its subdomains only", function () {
		const block = compilePreviewBlocklist({domains: ["example.com"]});

		expect(block.url("https://example.com/x")).to.equal(true);
		expect(block.url("https://cdn.img.EXAMPLE.com/x.png")).to.equal(true);
		expect(block.url("https://notexample.com/")).to.equal(false);
		expect(block.url("https://example.com.evil.org/")).to.equal(false);
		expect(block.url("not a url")).to.equal(false);
	});

	it("blocks a subdomain without its parent", function () {
		const block = compilePreviewBlocklist({domains: "i.example.com"});

		expect(block.url("https://i.example.com/a")).to.equal(true);
		expect(block.url("https://example.com/a")).to.equal(false);
	});

	it("matches nicks without case, with wildcards", function () {
		const block = compilePreviewBlocklist({nicks: "SomeBot, spam*, b?t, [away]"});

		expect(block.nick("somebot")).to.equal(true);
		expect(block.nick("spammer42")).to.equal(true);
		expect(block.nick("bot")).to.equal(true);
		expect(block.nick("boot")).to.equal(false);
		expect(block.nick("{AWAY}")).to.equal(true);
		expect(block.nick("someone")).to.equal(false);
		expect(block.nick(undefined)).to.equal(false);
	});

	it("joins several lists", function () {
		const block = compilePreviewBlocklist({domains: ["a.com"]}, {domains: "b.com", nicks: "x"});

		expect(block.url("http://a.com")).to.equal(true);
		expect(block.url("http://b.com")).to.equal(true);
		expect(block.nick("X")).to.equal(true);
		expect(block.empty).to.equal(false);
		expect(compilePreviewBlocklist({}, {domains: " , "}).empty).to.equal(true);
	});

	it("matches channels without case, with wildcards", function () {
		const block = compilePreviewBlocklist({channels: "#OffTopic, #bots*"});

		expect(block.channel("#offtopic")).to.equal(true);
		expect(block.channel("#bots-feed")).to.equal(true);
		expect(block.channel("#lounge")).to.equal(false);
		expect(block.channel(undefined)).to.equal(false);
		expect(block.empty).to.equal(false);
	});

	it("matches international domains in either form", function () {
		expect(normalizeDomain("Bücher.de")).to.equal("xn--bcher-kva.de");
		expect(normalizeDomain("*.XN--BCHER-KVA.de.")).to.equal("xn--bcher-kva.de");

		for (const entry of ["bücher.de", "xn--bcher-kva.de"]) {
			const block = compilePreviewBlocklist({domains: entry});

			expect(block.url("https://bücher.de/x")).to.equal(true);
			expect(block.url("https://shop.xn--bcher-kva.de/")).to.equal(true);
			expect(block.url("https://bucher.de/")).to.equal(false);
		}
	});

	it("keeps IPv6 addresses whole", function () {
		for (const entry of [
			"2001:db8::1",
			"[2001:DB8::1]",
			"[2001:db8:0::1]:8080",
			"http://[2001:db8::1]/",
		]) {
			expect(normalizeDomain(entry)).to.equal("2001:db8::1");
		}

		const block = compilePreviewBlocklist({domains: "2001:db8::1, [::1]:8080"});

		expect(block.url("http://[2001:db8::1]/")).to.equal(true);
		expect(block.url("http://[2001:db8::2]/")).to.equal(false);
		expect(block.url("http://[::1]:9000/")).to.equal(true);
		expect(block.url("http://[::2]/")).to.equal(false);
	});

	it("matches IP addresses exactly", function () {
		const block = compilePreviewBlocklist({domains: "2.3.4.5, 0.0.1"});

		expect(normalizeDomain("2.3.4.5:80")).to.equal("2.3.4.5");
		expect(block.url("http://2.3.4.5/")).to.equal(true);
		expect(block.url("http://1.2.3.4.5/")).to.equal(false);
		expect(block.url("http://10.0.0.1/")).to.equal(false);
	});
});

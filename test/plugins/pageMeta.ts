import {expect} from "vitest";
import {readPageMeta} from "../../server/plugins/irc-events/pageMeta.js";

describe("readPageMeta", function () {
	it("reads the title, meta tags and image link", function () {
		const page = readPageMeta(`<!DOCTYPE html><HTML><head>
			<TITLE>Tom &amp; Jerry</TITLE><title>second</title>
			<meta property="og:image" content="/a.png?x=1&amp;y=2">
			<meta property="og:image" content="/b.png">
			<meta name="description" content="first"><meta name="description" content="other">
			<link rel="IMAGE_SRC" href="/c.png"></head>`);

		expect(page.title).to.equal("Tom & Jerry");
		expect(page.property("og:image")).to.deep.equal(["/a.png?x=1&y=2", "/b.png"]);
		expect(page.property("og:title")).to.deep.equal([]);
		expect(page.name("description")).to.equal("first");
		expect(page.imageSrc).to.equal("/c.png");
	});

	it("ignores tags in scripts and comments, and a page cut off anywhere", function () {
		const page = readPageMeta(
			`<!-- <title>no</title> --><script>"<title>no</title>"</script><title>yes`
		);

		expect(page.title).to.equal("yes");
		expect(readPageMeta(`<meta property="og:title" content="cut`).title).to.equal("");
	});

	it("reads deeply nested pages quickly", function () {
		const started = performance.now();

		for (const tag of ["<b>", "<div>", "<p><b>", "<table><b>", "<b></i>"]) {
			readPageMeta(tag.repeat(50000 / tag.length));
		}

		expect(performance.now() - started).to.be.lessThan(1000);
	});
});

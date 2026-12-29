import {expect} from "chai";
import {maskedLinksAsText, parseMaskedLinks} from "../../shared/maskedLinks.js";

describe("masked links", function () {
	it("splits text and links", function () {
		expect(
			parseMaskedLinks(
				"pictures, see [the docs](https://example.com/a?b=1#c) or [b](https://b.example)"
			)
		).to.deep.equal([
			{text: "pictures, see "},
			{text: "the docs", href: "https://example.com/a?b=1#c"},
			{text: " or "},
			{text: "b", href: "https://b.example/"},
		]);
		expect(parseMaskedLinks("no links")).to.deep.equal([{text: "no links"}]);
		expect(parseMaskedLinks("")).to.deep.equal([]);
	});

	it("leaves anything but plain https links as written", function () {
		for (const text of [
			"[a](javascript:alert(1))",
			"[a](http://example.com)",
			"[a](data:text/html,x)",
			"[a](//example.com)",
			"[a](https://github.com@evil.example/)",
			"[a](https://)",
			"[a](https://example.com",
			"[](https://example.com)",
		]) {
			expect(parseMaskedLinks(text), text).to.deep.equal([{text}]);
		}
	});

	it("writes links out for a terminal", function () {
		expect(maskedLinksAsText("see [the docs](https://example.com/a).")).to.equal(
			"see the docs (https://example.com/a)."
		);
	});
});

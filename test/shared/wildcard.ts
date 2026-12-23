import {expect} from "vitest";
import {wildcardMatch} from "../../shared/wildcard.js";
import {compileNickMatcher} from "../../shared/previewBlocklist.js";
import Helper from "../../server/helper.js";

describe("wildcardMatch", function () {
	it("agrees with the regular expression it replaces", function () {
		const alphabet = ["a", "b", "*", "?"];
		const words = (length: number, letters: string[]): string[] =>
			length === 0
				? [""]
				: words(length - 1, letters).flatMap((w) =>
						w.length === length - 1 ? [w, ...letters.map((l) => w + l)] : [w]
					);

		for (const pattern of words(4, alphabet)) {
			const regex = new RegExp(`^${pattern.replace(/\*/g, ".*").replace(/\?/g, ".")}$`);

			for (const text of words(4, ["a", "b"])) {
				expect(wildcardMatch(pattern, text), `${pattern} on ${text}`).to.equal(
					regex.test(text)
				);
			}
		}
	});

	it("gives up quickly on many wildcards and long texts", function () {
		const pattern = "*a".repeat(200) + "*b";
		const text = "a".repeat(100000);
		const started = performance.now();

		expect(Helper.compareWithWildcard(pattern, text)).to.equal(false);
		expect(compileNickMatcher(pattern)!(text)).to.equal(false);
		expect(performance.now() - started).to.be.lessThan(500);
	});
});

import {expect} from "chai";
import {
	endsInQuote,
	hasWholePhrase,
	parseSearchTerms,
	splitSearchWords,
} from "../../shared/searchTerms";

describe("Search terms", function () {
	it("splits on spaces outside quotes", function () {
		expect(splitSearchWords(' a  "b c" -"d e"  from:"x" "open end')).to.deep.equal([
			"a",
			'"b c"',
			'-"d e"',
			'from:"x"',
			'"open end',
		]);
		expect(endsInQuote('a "b c')).to.equal(true);
		expect(endsInQuote('a "b c"')).to.equal(false);
	});

	it("reads words, phrases, exclusions and filters", function () {
		const terms = parseSearchTerms(
			'cat "the mat" -dog -"a b" from:hori -from:"bob" -has:link on:x from:carol'
		);
		expect(terms.include).to.deep.equal([
			{text: "cat", exact: false},
			{text: "the mat", exact: true},
			{text: "from:carol", exact: false},
		]);
		expect(terms.exclude).to.deep.equal([
			{text: "dog", exact: false},
			{text: "a b", exact: true},
		]);
		expect(terms.from).to.deep.equal({text: "hori", exact: false});
		expect(terms.notFrom).to.deep.equal([{text: "bob", exact: true}]);
		expect(terms.noLink).to.equal(true);
		expect(terms.dates).to.deep.equal({on: "x"});
	});

	it("searches for dates the caller turns down", function () {
		const terms = parseSearchTerms("on:soon on:2026-11-01", (_, v) => v !== "soon");
		expect(terms.dates).to.deep.equal({on: "2026-11-01"});
		expect(terms.include).to.deep.equal([{text: "on:soon", exact: false}]);
	});

	it("matches phrases as whole words", function () {
		expect(hasWholePhrase("the cat sat", "cat")).to.equal(true);
		expect(hasWholePhrase("category", "cat")).to.equal(false);
		expect(hasWholePhrase("Grüße aus München", "münchen")).to.equal(true);
		expect(hasWholePhrase("Münchener", "münchen")).to.equal(false);
		expect(hasWholePhrase("join #chan now", "#chan")).to.equal(true);
		expect(hasWholePhrase("x#chan", "#chan")).to.equal(true);
		expect(hasWholePhrase("i like c++", "c++")).to.equal(true);
		expect(hasWholePhrase("sure_thing", "sure")).to.equal(false);
	});
});

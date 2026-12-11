import {expect} from "chai";
import {
	customStyleLimits,
	isValidNetworkStyles,
	isValidUserStyles,
} from "../../shared/customStyles.js";
import {serializeNetworkStyles} from "../../client/js/networkStyles.js";

const big = (length: number) => "a".repeat(length);

describe("custom stylesheet setting validation", function () {
	it("accepts userStyles strings up to the limit", function () {
		expect(isValidUserStyles("")).to.equal(true);
		expect(isValidUserStyles("body { color: red; }")).to.equal(true);
		expect(isValidUserStyles(big(customStyleLimits.stylesheet))).to.equal(true);
	});

	it("rejects other userStyles values", function () {
		for (const value of [undefined, null, 42, true, ["a"], {css: "a"}]) {
			expect(isValidUserStyles(value), JSON.stringify(value)).to.equal(false);
		}

		expect(isValidUserStyles(big(customStyleLimits.stylesheet + 1))).to.equal(false);
	});

	it("accepts networkStyles as saved by the client", function () {
		expect(isValidNetworkStyles("")).to.equal(true);
		expect(isValidNetworkStyles("{}")).to.equal(true);
		expect(
			isValidNetworkStyles(
				serializeNetworkStyles({
					"a-uuid": {css: "body { color: red; }"},
					"b-uuid": {css: "body { color: blue; }", replace: true},
				})
			)
		).to.equal(true);
		expect(isValidNetworkStyles(JSON.stringify({x: {css: "a", replace: false}}))).to.equal(
			true
		);
		expect(
			isValidNetworkStyles(JSON.stringify({x: {css: big(customStyleLimits.stylesheet)}}))
		).to.equal(true);
	});

	it("rejects malformed or oversized networkStyles", function () {
		for (const value of [
			undefined,
			null,
			42,
			{x: {css: "a"}},
			"not json",
			"null",
			"[]",
			'"a string"',
			JSON.stringify({x: "body {}"}),
			JSON.stringify({x: null}),
			JSON.stringify({x: []}),
			JSON.stringify({x: {}}),
			JSON.stringify({x: {css: 42}}),
			JSON.stringify({x: {css: "a", replace: "yes"}}),
			JSON.stringify({x: {css: big(customStyleLimits.stylesheet + 1)}}),
		]) {
			expect(isValidNetworkStyles(value), JSON.stringify(value)).to.equal(false);
		}
	});

	it("rejects networkStyles over the total limit", function () {
		const styles: Record<string, {css: string}> = {};
		const count = Math.ceil(
			customStyleLimits.networkStylesTotal / customStyleLimits.stylesheet
		);

		for (let i = 0; i <= count; i++) {
			styles[`uuid-${i}`] = {css: big(customStyleLimits.stylesheet)};
		}

		expect(isValidNetworkStyles(JSON.stringify(styles))).to.equal(false);
	});
});

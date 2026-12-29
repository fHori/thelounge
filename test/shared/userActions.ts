import {expect} from "chai";
import {isValidUserActions, userActionLimits} from "../../shared/userActions.js";

describe("user actions setting validation", function () {
	it('accepts "" and a minimal document', function () {
		expect(isValidUserActions("")).to.equal(true);
		expect(isValidUserActions('{"v":1,"actions":[]}')).to.equal(true);
	});

	it("rejects non-strings, bad JSON and wrong shapes", function () {
		for (const value of [
			undefined,
			null,
			42,
			{},
			"{",
			'{"v":1}',
			'{"actions":[]}',
			"[]",
			'{"v":"1","actions":[]}',
		]) {
			expect(isValidUserActions(value), JSON.stringify(value)).to.equal(false);
		}
	});

	it("enforces the size cap", function () {
		const empty = JSON.stringify({
			v: 1,
			actions: [{id: "a", label: "", networks: [], steps: []}],
		});
		const fill = userActionLimits.total - empty.length;
		const atCap = JSON.stringify({
			v: 1,
			actions: [{id: "a", label: "x".repeat(fill), networks: [], steps: []}],
		});
		const overCap = JSON.stringify({
			v: 1,
			actions: [{id: "a", label: "x".repeat(fill + 1), networks: [], steps: []}],
		});

		expect(atCap.length).to.equal(userActionLimits.total);
		expect(isValidUserActions(atCap)).to.equal(true);
		expect(isValidUserActions(overCap)).to.equal(false);
	});
});

import {expect} from "vitest";
import {filterByName} from "../../../client/js/helpers/nameFilter";

const nicks = ["hori", "Hori_", "hori|away", "horizon", "bob", "h_o_r_i"];
const names = (query: string) =>
	filterByName(query, nicks, {extract: (n) => n}).map((r) => r.original);

describe("Name filter", function () {
	it("matches loosely without quotes, as before", function () {
		expect(names("hri")).toEqual(["hori", "Hori_", "hori|away", "horizon", "h_o_r_i"]);
	});

	it("matches a quoted name exactly, ignoring case", function () {
		expect(names('"hori"')).toEqual(["hori"]);
		expect(names('"HORI_"')).toEqual(["Hori_"]);
		expect(names('"hor"')).toEqual([]);
		expect(names('"bob" "hori"')).toEqual(["hori", "bob"]);
	});

	it("leaves names out with a minus", function () {
		expect(names("-hori")).toEqual(["bob", "h_o_r_i"]);
		expect(names('hori -"hori"')).toEqual(["Hori_", "hori|away", "horizon", "h_o_r_i"]);
		expect(names("h -away -_")).toEqual(["hori", "horizon"]);
	});

	it("highlights the match", function () {
		const [exact] = filterByName('"bob"', nicks, {extract: (n) => n, pre: "<b>", post: "</b>"});
		expect(exact.string).toBe("<b>bob</b>");
	});
});

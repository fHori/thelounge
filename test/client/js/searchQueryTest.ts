import {expect} from "vitest";
import {
	daysAgo,
	filterFromWord,
	parseSearch,
	serializeSearch,
} from "../../../client/js/helpers/searchQuery";

describe("Search query", function () {
	it("reads filters out of the query", function () {
		expect(parseSearch("from:carol coffee machine")).toEqual({
			filters: [{key: "from", value: "carol"}],
			text: "coffee machine",
		});

		expect(parseSearch("keys dateafter:2026-11-01 datebefore:2026-11-20")).toEqual({
			filters: [
				{key: "after", value: "2026-11-01"},
				{key: "before", value: "2026-11-20"},
			],
			text: "keys",
		});
	});

	it("keeps only the first of each filter, like the server", function () {
		expect(parseSearch("from:carol from:bob hi")).toEqual({
			filters: [{key: "from", value: "carol"}],
			text: "from:bob hi",
		});
	});

	it("leaves words that aren't valid filters alone", function () {
		expect(parseSearch("from: datebefore:soon http://x")).toEqual({
			filters: [],
			text: "from: datebefore:soon http://x",
		});
	});

	it("writes the server's filter names back", function () {
		expect(
			serializeSearch(
				[
					{key: "from", value: "carol"},
					{key: "before", value: "2026-11-20"},
				],
				" keys "
			)
		).toBe("from:carol datebefore:2026-11-20 keys");
		expect(serializeSearch([], "")).toBe("");
	});

	it("round-trips", function () {
		const q = "from:alice dateafter:2026-01-02 hello world";
		const {filters, text} = parseSearch(q);
		expect(serializeSearch(filters, text)).toBe(q);
	});

	it("accepts the short date names typed in the box", function () {
		expect(filterFromWord("before:2026-11-20")).toEqual({key: "before", value: "2026-11-20"});
		expect(filterFromWord("After:2026-11-20")).toEqual({key: "after", value: "2026-11-20"});
		expect(filterFromWord("from:")).toBe(null);
	});

	it("gives local dates for the quick picks", function () {
		const now = new Date(2026, 0, 2, 12);
		expect(daysAgo(0, now)).toBe("2026-01-02");
		expect(daysAgo(7, now)).toBe("2025-12-26");
	});
});

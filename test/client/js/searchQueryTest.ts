import {expect} from "vitest";
import {
	daysAgo,
	filterFromWord,
	parseSearch,
	serializeSearch,
	utcOffset,
} from "../../../client/js/helpers/searchQuery";

describe("Search query", function () {
	it("reads filters out of the query", function () {
		expect(parseSearch("from:carol has:link coffee machine")).toEqual({
			filters: [
				{key: "from", value: "carol"},
				{key: "has", value: "link"},
			],
			text: "coffee machine",
		});

		expect(
			parseSearch("keys dateafter:2026-11-01 datebefore:2026-11-20 on:2026-11-05")
		).toEqual({
			filters: [
				{key: "after", value: "2026-11-01"},
				{key: "before", value: "2026-11-20"},
				{key: "on", value: "2026-11-05"},
			],
			text: "keys",
		});
	});

	it("shows the day of a date sent with its time and offset", function () {
		expect(parseSearch("on:2026-11-05T00:00:00+01:00 x").filters).toEqual([
			{key: "on", value: "2026-11-05"},
		]);
	});

	it("keeps only the first of each filter, like the server", function () {
		expect(parseSearch("from:carol from:bob hi")).toEqual({
			filters: [{key: "from", value: "carol"}],
			text: "from:bob hi",
		});
	});

	it("keeps quoted words together and quoted nicks as typed", function () {
		expect(parseSearch('"see from:bob later" from:"carol" -from:dave -x')).toEqual({
			filters: [{key: "from", value: "carol"}],
			text: '"see from:bob later" -from:dave -x',
		});
		expect(filterFromWord('from:"carol')).toBe(null);
		expect(filterFromWord('from:""')).toBe(null);
	});

	it("leaves words that aren't valid filters alone", function () {
		expect(parseSearch("from: datebefore:soon has:image http://x")).toEqual({
			filters: [],
			text: "from: datebefore:soon has:image http://x",
		});
	});

	it("sends dates as local midnight", function () {
		const offset = utcOffset("2026-11-20");
		expect(offset).toMatch(/^[+-]\d{2}:\d{2}$/);
		expect(
			serializeSearch(
				[
					{key: "from", value: "carol"},
					{key: "before", value: "2026-11-20"},
					{key: "has", value: "link"},
				],
				" keys "
			)
		).toBe(`from:carol datebefore:2026-11-20T00:00:00${offset} has:link keys`);
		expect(serializeSearch([], "")).toBe("");
	});

	it("sends on: up to the next day's start, as days the clocks change aren't 24 hours", function () {
		expect(serializeSearch([{key: "on", value: "2026-11-30"}], "")).toBe(
			`on:2026-11-30T00:00:00${utcOffset("2026-11-30")}/2026-12-01T00:00:00${utcOffset("2026-12-01")}`
		);
	});

	it("starts a day at its first moment where the clocks go forward at midnight", function () {
		const tz = process.env.TZ;
		process.env.TZ = "America/Santiago";

		try {
			// 2026-09-06 has no 00:00 in Chile: the day starts at 01:00 -03:00
			expect(serializeSearch([{key: "on", value: "2026-09-05"}], "")).toBe(
				"on:2026-09-05T00:00:00-04:00/2026-09-06T01:00:00-03:00"
			);
			expect(parseSearch("on:2026-09-06T01:00:00-03:00/2026-09-07T00:00:00-03:00")).toEqual({
				filters: [{key: "on", value: "2026-09-06"}],
				text: "",
			});
		} finally {
			if (tz === undefined) {
				delete process.env.TZ;
			} else {
				process.env.TZ = tz;
			}
		}
	});

	it("round-trips", function () {
		const {filters, text} = parseSearch("from:alice on:2026-01-02 hello world");
		const again = parseSearch(serializeSearch(filters, text));
		expect(again).toEqual({filters, text});
	});

	it("accepts the short date names typed in the box", function () {
		expect(filterFromWord("before:2026-11-20")).toEqual({key: "before", value: "2026-11-20"});
		expect(filterFromWord("After:2026-11-20")).toEqual({key: "after", value: "2026-11-20"});
		expect(filterFromWord("HAS:Link")).toEqual({key: "has", value: "link"});
		expect(filterFromWord("from:")).toBe(null);
		expect(filterFromWord("on:2026-13-45")).toBe(null);
		expect(filterFromWord("on:2026-02-30")).toBe(null);
		expect(filterFromWord("before:2026-04-31")).toBe(null);
	});

	it("gives local dates", function () {
		const now = new Date(2026, 0, 2, 12);
		expect(daysAgo(0, now)).toBe("2026-01-02");
		expect(daysAgo(7, now)).toBe("2025-12-26");
	});
});

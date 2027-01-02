import {expect} from "vitest";
import {sortShown} from "../../../client/js/helpers/sortShown";

const sorted = (all: number[], ids: number[]) => {
	const items = all.map((id) => ({id}));
	sortShown(items, ids);
	return items.map((item) => item.id);
};

describe("sorting the channels on screen", function () {
	it("keeps the lobby and direct messages in their places", function () {
		// 1 is the lobby and 3 a direct message between channels
		expect(sorted([1, 2, 3, 4, 5], [4, 5, 2])).toEqual([1, 4, 3, 5, 2]);
	});

	it("ignores ids it doesn't know and repeated ones", function () {
		expect(sorted([1, 2, 3], [3, 9, 3, 2])).toEqual([1, 3, 2]);
	});
});

import {expect} from "vitest";
import {sortDms} from "../../../../client/js/helpers/dmSort";
import type {ClientChan} from "../../../../client/js/types";

const dm = (name: string, lastActivity: number, extra: Partial<ClientChan> = {}) =>
	({name, lastActivity, pinned: false, unread: 0, ...extra}) as ClientChan;

describe("sortDms", function () {
	it("puts the most recent first, after pinned ones, then sorts by name", function () {
		const sorted = sortDms([
			dm("alice", 100),
			dm("bob", 300),
			dm("carol", 200, {unread: 2}),
			dm("dave", 50, {pinned: true}),
			dm("frank", 0),
			dm("erin", 0),
		]);

		expect(sorted.map((q) => q.name)).toEqual([
			"dave",
			"bob",
			"carol",
			"alice",
			"erin",
			"frank",
		]);
	});
});

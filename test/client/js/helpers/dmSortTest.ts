import {expect} from "vitest";
import {sortDms} from "../../../../client/js/helpers/dmSort";
import type {ClientChan} from "../../../../client/js/types";

const dm = (name: string, lastActivity: number, extra: Partial<ClientChan> = {}) =>
	({name, lastActivity, pinned: false, unread: 0, ...extra}) as ClientChan;

const order = (sort: string) =>
	sortDms(
		[
			dm("alice", 100),
			dm("bob", 300),
			dm("carol", 200, {unread: 2}),
			dm("dave", 50, {pinned: true}),
			dm("erin", 0),
		],
		sort
	).map((q) => q.name);

describe("sortDms", function () {
	it("puts the most recent first, after pinned ones", function () {
		expect(order("recent")).toEqual(["dave", "bob", "carol", "alice", "erin"]);
	});

	it("sorts by name", function () {
		expect(order("name")).toEqual(["dave", "alice", "bob", "carol", "erin"]);
	});

	it("puts unread ones ahead of the most recent", function () {
		expect(order("unread")).toEqual(["dave", "carol", "bob", "alice", "erin"]);
	});

	it("falls back to recent for an unknown order", function () {
		expect(order("bogus")).toEqual(order("recent"));
	});
});

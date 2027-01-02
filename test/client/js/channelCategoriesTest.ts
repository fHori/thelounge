// @vitest-environment jsdom
import {expect, vi} from "vitest";

const {emit, handlers} = vi.hoisted(() => ({
	emit: vi.fn(),
	handlers: new Map<string, (data: unknown) => void>(),
}));

vi.mock("../../../client/js/socket", () => ({
	default: {
		on: (event: string, handler: (data: unknown) => void) => handlers.set(event, handler),
		once: vi.fn(),
		off: vi.fn(),
		emit,
	},
}));

import {store} from "../../../client/js/store.js";
import {
	applyDrop,
	createCategory,
	deleteCategory,
	groupChannels,
	moveChannelToCategory,
	networkCategories,
	openAfterDrop,
	collapsedCategories,
	setCategoryCollapsed,
	sidebarChannels,
	sortCategories,
} from "../../../client/js/channelCategories";
import "../../../client/js/socket-events/nick";
import {generateChannelContextMenu} from "../../../client/js/helpers/contextMenu";
import {ChanType} from "../../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";

const chan = (id: number, name: string, type = ChanType.CHANNEL) =>
	({id, name, type, unread: 0, highlight: 0}) as unknown as ClientChan;

const makeNetwork = () => {
	const network = {
		uuid: "net-1",
		name: "Libera",
		isCollapsed: false,
		status: {connected: true},
		channels: [
			chan(1, "Libera", ChanType.LOBBY),
			chan(2, "#alpha"),
			chan(3, "#Beta"),
			chan(4, "bob", ChanType.QUERY),
			chan(5, "#gamma"),
		],
	} as unknown as ClientNetwork;
	store.commit("networks", [network]);
	return network;
};

const names = (list: ClientChan[]) => list.map((c) => c.name);
const labels = (network: ClientNetwork, channel: ClientChan) =>
	generateChannelContextMenu(channel, network, new MouseEvent("contextmenu")).map((i) =>
		"label" in i ? i.label : "-"
	);

describe("channel categories", function () {
	beforeEach(async function () {
		await store.dispatch("settings/update", {name: "channelCategories", value: "", sync: true});
		await store.dispatch("settings/update", {
			name: "channelCategoriesEnabled",
			value: true,
			sync: true,
		});
		emit.mockClear();
	});

	it("only offers category entries while the feature is on", async function () {
		const network = makeNetwork();
		expect(labels(network, network.channels[0])).toContain("Create category");

		await store.dispatch("settings/update", {
			name: "channelCategoriesEnabled",
			value: false,
			sync: true,
		});
		expect(labels(network, network.channels[0])).not.toContain("Create category");
		expect(labels(network, network.channels[1])).not.toContain("Move to category…");
	});

	it("groups channels by name, case aside, and leaves out lobby and DMs", function () {
		const network = makeNetwork();
		createCategory(network);
		const [category] = networkCategories("net-1");

		expect(labels(network, network.channels[1])).toContain("Move to category…");
		moveChannelToCategory(network, network.channels[2], category.id);

		const {uncategorized, groups} = groupChannels(network, networkCategories("net-1"));
		expect(names(uncategorized)).toEqual(["#alpha", "#gamma"]);
		expect(groups.map((g) => [g.category.name, names(g.channels)])).toEqual([
			["New category", ["#Beta"]],
		]);
		expect(networkCategories("net-1")[0].channels).toEqual(["#beta"]);
	});

	it("saves a drag into another category and the new channel order", function () {
		const network = makeNetwork();
		createCategory(network);
		const [category] = networkCategories("net-1");

		// #gamma dragged above #alpha... into the category
		applyDrop(
			network,
			new Map([
				["", [2, 3]],
				[category.id, [5]],
			])
		);

		expect(networkCategories("net-1")[0].channels).toEqual(["#gamma"]);
		expect(network.channels.map((c) => c.id)).toEqual([1, 2, 3, 5, 4]);
		expect(emit).toHaveBeenCalledWith("sort:channels", {
			network: "net-1",
			order: [1, 2, 3, 5, 4],
		});
	});

	it("puts a deleted category's channels back at the top", function () {
		const network = makeNetwork();
		createCategory(network);
		const [category] = networkCategories("net-1");
		moveChannelToCategory(network, network.channels[1], category.id);

		deleteCategory("net-1", category.id);

		expect(networkCategories("net-1")).toEqual([]);
		expect(store.state.settings.channelCategories).toEqual("");
		expect(names(groupChannels(network, []).uncategorized)).toEqual([
			"#alpha",
			"#Beta",
			"#gamma",
		]);
	});

	it("keeps categories left off screen in place when reordering", function () {
		const network = makeNetwork();
		createCategory(network);
		createCategory(network);
		createCategory(network);
		const [a, b, c] = networkCategories("net-1").map((x) => x.id);

		// Only a and c were on screen, and c was dragged above a
		sortCategories("net-1", [c, a]);

		expect(networkCategories("net-1").map((x) => x.id)).toEqual([c, b, a]);
	});

	it("drops categories of networks that are gone", function () {
		const network = makeNetwork();
		createCategory(network);
		store.commit("networks", []);
		createCategory(makeNetwork());
		const other = {...makeNetwork(), uuid: "net-2"} as ClientNetwork;
		store.commit("networks", [other]);
		createCategory(other);

		expect(Object.keys(JSON.parse(store.state.settings.channelCategories))).toEqual(["net-2"]);
	});

	it("lists channels for the keyboard in sidebar order", function () {
		const network = makeNetwork();
		createCategory(network);
		createCategory(network);
		const [first, second] = networkCategories("net-1");
		moveChannelToCategory(network, network.channels[1], second.id);
		moveChannelToCategory(network, network.channels[2], first.id);

		expect(names(sidebarChannels(network))).toEqual([
			"Libera",
			"#gamma",
			"#Beta",
			"#alpha",
			"bob",
		]);

		// A collapsed category hides its quiet channels from it too
		setCategoryCollapsed(second.id, true);
		expect(names(sidebarChannels(network))).toEqual(["Libera", "#gamma", "#Beta", "bob"]);
		setCategoryCollapsed(second.id, false);
	});

	it("opens a collapsed category a channel is dropped into", function () {
		setCategoryCollapsed("k1", true);

		// Moved within it, or out of it
		openAfterDrop("k1", "k1");
		openAfterDrop("k1", "");
		expect(collapsedCategories.has("k1")).toBe(true);

		openAfterDrop("", "k1");
		expect(collapsedCategories.has("k1")).toBe(false);
	});

	it("keeps a renamed channel in its category when settings aren't synced", async function () {
		const network = makeNetwork();
		createCategory(network);
		const {id} = networkCategories("net-1")[0];
		moveChannelToCategory(network, network.channels[2], id);
		await store.dispatch("settings/update", {name: "syncSettings", value: false, sync: true});
		emit.mockClear();

		const rename = handlers.get("channel:rename")!;
		rename({chan: 3, name: "#Delta"});
		// A direct message whose person changed nick
		rename({chan: 4, name: "#delta"});

		expect(networkCategories("net-1")[0].channels).to.deep.equal(["#delta"]);
		expect(
			names(groupChannels(network, networkCategories("net-1")).groups[0].channels)
		).to.deep.equal(["#Delta"]);
		expect(emit.mock.calls.filter(([event]) => event === "setting:set")).to.deep.equal([]);
		await store.dispatch("settings/update", {name: "syncSettings", value: true, sync: true});
	});
});

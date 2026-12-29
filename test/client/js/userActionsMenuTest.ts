// @vitest-environment jsdom
import {expect, vi} from "vitest";

const emit = vi.hoisted(() => vi.fn());

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit},
}));

const switchToChannel = vi.hoisted(() => vi.fn());

vi.mock("../../../client/js/router", () => ({switchToChannel}));

import {store} from "../../../client/js/store.js";
import {
	generateUserContextMenu,
	type ContextMenuItem,
} from "../../../client/js/helpers/contextMenu";
import {ChanType} from "../../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";

describe("User actions in the nick menu", function () {
	const staff = {
		id: 5,
		name: "#staff",
		type: ChanType.CHANNEL,
		users: [],
	} as unknown as ClientChan;
	const lobby = {
		id: 4,
		name: "TrackerNet",
		type: ChanType.LOBBY,
		users: [],
	} as unknown as ClientChan;
	const network = {
		uuid: "net-a",
		name: "TrackerNet",
		nick: "BareMetal",
		channels: [lobby, staff],
		serverOptions: {PREFIX: {prefix: [], symbols: []}},
	} as unknown as ClientNetwork;

	const actions = JSON.stringify({
		v: 1,
		actions: [
			{
				id: "r",
				label: "Report {nick}",
				networks: [],
				steps: [
					{kind: "send", to: "", text: "!report {nick}"},
					{kind: "send", to: "#mods", text: "{nick} reported in {channel}"},
				],
			},
			{
				id: "b",
				label: "Only B",
				networks: ["net-b"],
				steps: [{kind: "send", to: "", text: "x"}],
			},
		],
	});

	const menu = (channel: ClientChan) =>
		generateUserContextMenu(store, channel, network, {nick: "Hori", modes: []});
	const labels = (items: ContextMenuItem[]) => items.map((i) => ("label" in i ? i.label : "—"));
	const item = (items: ContextMenuItem[], label: string) =>
		items.find((i) => "label" in i && i.label === label) as {action: () => void; class: string};

	beforeEach(function () {
		emit.mockClear();
		store.state.settings.enhancedContextMenuEnabled = false;
	});

	afterEach(function () {
		store.state.settings.userActions = "";
	});

	it("keeps the built-in labels and order with no actions", function () {
		store.state.settings.userActions = "";

		expect(labels(menu(staff))).toEqual([
			"Hori",
			"—",
			"Direct messages",
			"—",
			"User information",
			"Ignore user",
		]);
	});

	it("adds matching entries between Direct messages and User information", function () {
		store.state.settings.userActions = actions;

		expect(labels(menu(staff))).toEqual([
			"Hori",
			"—",
			"Direct messages",
			"—",
			"Report Hori",
			"—",
			"User information",
			"Ignore user",
		]);
		expect(item(menu(staff), "Report Hori").class).toBe("action-custom");
	});

	it("runs the send lines in the origin buffer, in order", function () {
		store.state.settings.userActions = actions;
		item(menu(staff), "Report Hori").action();

		expect(emit.mock.calls).toEqual([
			["input", {target: 5, text: "!report Hori"}],
			["input", {target: 5, text: "/msg #mods Hori reported in #staff"}],
		]);
	});

	it("runs lines for an open target in that channel, and drops its commands otherwise", function () {
		const mods = {
			id: 6,
			name: "#mods",
			type: ChanType.CHANNEL,
			users: [],
		} as unknown as ClientChan;
		const withMods = {...network, channels: [lobby, staff, mods]} as unknown as ClientNetwork;
		store.state.settings.userActions = JSON.stringify({
			v: 1,
			actions: [
				{
					id: "x",
					label: "Infraction",
					networks: [],
					steps: [
						{kind: "send", to: "#mods", text: "/me notes {nick}\n{nick} warned"},
						{kind: "send", to: "#elsewhere", text: "/kick {nick}\n{nick} kicked"},
					],
				},
			],
		});
		const items = generateUserContextMenu(store, staff, withMods, {nick: "Hori", modes: []});
		item(items, "Infraction").action();

		expect(emit.mock.calls).toEqual([
			["input", {target: 6, text: "/me notes Hori"}],
			["input", {target: 6, text: "Hori warned"}],
			["input", {target: 5, text: "/msg #elsewhere Hori kicked"}],
		]);
	});

	it("works in a lobby, with {channel} empty", function () {
		store.state.settings.userActions = actions;
		item(menu(lobby), "Report Hori").action();

		expect(emit.mock.calls[1]).toEqual([
			"input",
			{target: 4, text: "/msg #mods Hori reported in "},
		]);
	});

	it("leaves user actions out when told the origin is unknown", function () {
		store.state.settings.userActions = actions;
		const items = generateUserContextMenu(
			store,
			staff,
			network,
			{nick: "Hori", modes: []},
			{userActions: false}
		);

		expect(labels(items)).not.toContain("Report Hori");
	});

	it("opens the direct messages on the clicked nick's network", function () {
		const ownQuery = {id: 9, name: "Hori", type: ChanType.QUERY} as unknown as ClientChan;
		const otherQuery = {id: 10, name: "Hori", type: ChanType.QUERY} as unknown as ClientChan;
		const origin = {...network, channels: [lobby, staff, ownQuery]} as unknown as ClientNetwork;
		const other = {uuid: "net-b", channels: [otherQuery]} as unknown as ClientNetwork;
		store.state.activeChannel = {network: other, channel: otherQuery};
		switchToChannel.mockClear();

		const items = generateUserContextMenu(store, staff, origin, {nick: "Hori", modes: []});
		item(items, "Direct messages").action();

		expect(switchToChannel).toHaveBeenCalledWith(ownQuery);
		store.state.activeChannel = undefined;
	});
});

// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));

import {store} from "../../../client/js/store.js";
import {generateChannelContextMenu} from "../../../client/js/helpers/contextMenu";
import {ChanType} from "../../../shared/types/chan";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";
import type {SharedBouncer} from "../../../shared/types/bouncer";

describe("Bouncer network right-click menu", function () {
	const lobby = {id: 1, name: "Libera", type: ChanType.LOBBY} as unknown as ClientChan;
	const network = (extra: Partial<ClientNetwork> = {}) =>
		({
			uuid: "net-1",
			name: "Libera",
			channels: [lobby],
			status: {connected: true},
			...extra,
		}) as unknown as ClientNetwork;
	const bouncer = (status: SharedBouncer["status"]) =>
		({
			uuid: "b1",
			name: "Soju",
			status,
			discoveredNetworks: [{netId: "7", name: "Libera", added: true}],
		}) as unknown as SharedBouncer;
	const items = (net: ClientNetwork) =>
		generateChannelContextMenu(lobby, net).map((i) => ("label" in i ? i : {label: ""}));

	it("links a synced soju network to its form on the bouncer", function () {
		store.commit("bouncers", [bouncer("connected")]);
		const net = network({bouncerManaged: true, bouncerUuid: "b1", bouncerNetId: "7"});
		const item = items(net).find((i) => i.label === "Edit on bouncer…");

		expect(item).toMatchObject({link: "/settings/bouncers?bouncer=b1&network=7"});
	});

	it("leaves it out while the bouncer is offline, and for direct networks", function () {
		store.commit("bouncers", [bouncer("disconnected")]);
		const synced = network({bouncerManaged: true, bouncerUuid: "b1", bouncerNetId: "7"});

		expect(items(synced).map((i) => i.label)).not.toContain("Edit on bouncer…");
		store.commit("bouncers", [bouncer("connected")]);
		expect(items(network()).map((i) => i.label)).not.toContain("Edit on bouncer…");
	});
});

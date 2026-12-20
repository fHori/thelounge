// @vitest-environment jsdom
import {expect, vi} from "vitest";

vi.mock("../../../client/js/socket", () => ({
	default: {on: vi.fn(), once: vi.fn(), off: vi.fn(), emit: vi.fn()},
}));

import {store} from "../../../client/js/store.js";
import {userMenuOrigin} from "../../../client/js/helpers/userMenuOrigin";
import type {ClientChan, ClientNetwork} from "../../../client/js/types";

describe("Nick menu origin", function () {
	const chanA = {id: 1, name: "#a"} as unknown as ClientChan;
	const netA = {uuid: "net-a", channels: [chanA]} as unknown as ClientNetwork;
	const chanB = {id: 2, name: "#b"} as unknown as ClientChan;
	const netB = {uuid: "net-b", channels: [chanB]} as unknown as ClientNetwork;

	afterEach(function () {
		store.state.activeChannel = undefined;
	});

	it("uses the clicked nick's own network and channel", function () {
		store.state.activeChannel = {network: netA, channel: chanA};

		expect(userMenuOrigin(store, {network: netB, channel: chanB})).toEqual({
			network: netB,
			channel: chanB,
			userActions: true,
		});
	});

	it("falls back to the active buffer", function () {
		store.state.activeChannel = {network: netA, channel: chanA};

		expect(userMenuOrigin(store, {})).toEqual({
			network: netA,
			channel: chanA,
			userActions: true,
		});
	});

	it("leaves user actions out when the clicked nick's channel is unknown", function () {
		// A mention from a channel that's gone: the menu falls back to the open
		// buffer, which may be on another network
		store.state.activeChannel = {network: netA, channel: chanA};

		expect(userMenuOrigin(store, {network: null, channel: null})).toEqual({
			network: netA,
			channel: chanA,
			userActions: false,
		});
	});

	it("returns null with no active buffer and no origin", function () {
		expect(userMenuOrigin(store, {})).toBeNull();
	});
});

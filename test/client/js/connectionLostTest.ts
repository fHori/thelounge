// @vitest-environment jsdom
import {expect, vi} from "vitest";
import {mount} from "@vue/test-utils";
import {defineComponent, nextTick} from "vue";

const listeners = vi.hoisted(() => new Map<string, Set<(...args: unknown[]) => void>>());

vi.mock("../../../client/js/socket", () => ({
	default: {
		on: (event: string, handler: () => void) =>
			listeners.set(event, (listeners.get(event) ?? new Set()).add(handler)),
		once: vi.fn(),
		off: (event: string, handler: () => void) => listeners.get(event)?.delete(handler),
		emit: vi.fn(),
	},
}));

import {store} from "../../../client/js/store.js";
import {useConnectionBack, useServerRequest} from "../../../client/js/hooks/use-connection-lost";

const drop = () => listeners.get("disconnect")?.forEach((handler) => handler());

function mountWith<T>(setup: () => T) {
	let result!: T;
	const wrapper = mount(
		defineComponent({
			setup() {
				result = setup();
				return () => null;
			},
		})
	);
	return {wrapper, result};
}

describe("useServerRequest", function () {
	it("gives the request up when the connection drops", function () {
		const onLost = vi.fn();
		const {wrapper, result} = mountWith(() => useServerRequest(onLost));

		const waiting = result.start();
		expect(result.inFlight.value).to.equal(true);
		expect(waiting()).to.equal(true);

		drop();
		expect(result.inFlight.value).to.equal(false);
		expect(waiting()).to.equal(false);
		expect(onLost).toHaveBeenCalledTimes(1);

		// The lost one stays lost once another is made
		const next = result.start();
		expect(waiting()).to.equal(false);
		expect(next()).to.equal(true);

		result.finish();
		drop();
		expect(next()).to.equal(false);
		expect(onLost).toHaveBeenCalledTimes(1);

		wrapper.unmount();
		expect(listeners.get("disconnect")?.size).to.equal(0);
	});
});

describe("useConnectionBack", function () {
	it("runs once connected again", async function () {
		store.commit("isConnected", true);
		const onBack = vi.fn();
		const {wrapper} = mountWith(() => useConnectionBack(onBack));

		store.commit("isConnected", false);
		await nextTick();
		expect(onBack).not.toHaveBeenCalled();

		store.commit("isConnected", true);
		await nextTick();
		expect(onBack).toHaveBeenCalledTimes(1);
		wrapper.unmount();
	});
});

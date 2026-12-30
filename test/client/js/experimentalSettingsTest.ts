import {afterEach, describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";
import {store, key} from "../../../client/js/store";
import Experimental from "../../../client/components/Settings/Experimental.vue";

const global = {plugins: [[store, key]] as never};

describe("Experimental settings", function () {
	const networks = (caps: Record<string, string[]>) =>
		store.commit(
			"networks",
			Object.entries(caps).map(([name, availableCaps]) => ({
				uuid: name,
				name,
				channels: [],
				status: {connected: true},
				serverOptions: {availableCaps},
			})) as never
		);

	afterEach(function () {
		store.commit("networks", []);
	});

	it("names the networks that offer a feature, or the few that don't", function () {
		const cap = "no-implicit-names";
		networks({a: [cap], b: [cap], c: [cap, "draft/event-playback"], d: ["draft/metadata-2"]});
		const text = mount(Experimental, {global}).text();
		expect(text).toContain("Offered by every network except d.");
		expect(text).toContain("Offered by c.");

		networks({a: [cap], b: [cap]});
		expect(mount(Experimental, {global}).text()).toContain("Offered by every network.");
	});
});

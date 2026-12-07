import {expect} from "vitest";
import storage from "../../../client/js/localStorage";
import collapseNetwork, {loadCollapsedNetworks} from "../../../client/js/helpers/collapseNetwork";

describe("collapsed network preferences", function () {
	const key = "thelounge.networks.collapsed";

	afterEach(function () {
		storage.remove(key);
	});

	it("recovers from invalid JSON and non-array JSON", function () {
		for (const saved of ["{", "null", "123", '"network-id"', "{}"]) {
			storage.set(key, saved);
			expect([...loadCollapsedNetworks()]).to.deep.equal([]);
		}
	});

	it("keeps valid IDs and repairs corrupt data on the next toggle", function () {
		storage.set(key, '["existing",false,null,"existing"]');
		expect([...loadCollapsedNetworks()]).to.deep.equal(["existing"]);
		storage.set(key, "{");
		const network = {uuid: "current", isCollapsed: false};
		collapseNetwork(network, true);
		expect(network.isCollapsed).to.equal(true);
		expect([...loadCollapsedNetworks()]).to.deep.equal(["current"]);
	});
});

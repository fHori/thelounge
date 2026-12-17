import {expect} from "chai";
import {experimentalCapsOff} from "../../shared/experimental.js";

describe("experimental capabilities", function () {
	it("leaves out the capabilities of switches that are off", function () {
		expect([...experimentalCapsOff({})]).to.include.members([
			"draft/event-playback",
			"no-implicit-names",
		]);

		const off = experimentalCapsOff({experimentalEventPlayback: true});
		expect(off.has("draft/event-playback")).to.equal(false);
		expect(off.has("no-implicit-names")).to.equal(true);
	});
});

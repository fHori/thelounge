import {expect} from "vitest";
import {packageSupport} from "../../../server/plugins/packages/compat.js";

describe("packages compat", function () {
	const version = "2026.13.0-rc.4";

	it("flags ranges written for upstream 4.x", function () {
		for (const range of ["^4.5.2", "^4.0.0", "~4.6.0", "^4.6.0-pre.2"]) {
			expect(packageSupport(range, version), range).to.equal("upstream");
		}
	});

	it("accepts ranges matching our own version, or none", function () {
		for (const range of [">=2026.10.0", ">=4.0.0", "*", undefined]) {
			expect(packageSupport(range, version), String(range)).to.equal("yes");
		}
	});

	it("rejects other majors and invalid ranges", function () {
		for (const range of ["^3.0.0", "^5.0.0", ">=2027.0.0", "not a range"]) {
			expect(packageSupport(range, version), range).to.equal("no");
		}
	});
});

import {expect} from "chai";
import {clampPreviewsPerMessage, migrateRenamedSettings} from "../../shared/settings.js";

describe("migrateRenamedSettings", function () {
	it("moves values saved under an old name to the new name", function () {
		const settings: Record<string, unknown> = {
			jumptoEabled: false,
			filterdmsEnabled: false,
			coloredNicks: true,
		};

		expect(migrateRenamedSettings(settings)).to.equal(true);
		expect(settings).to.deep.equal({
			jumpToEnabled: false,
			filterDmsEnabled: false,
			coloredNicks: true,
		});
	});

	it("keeps a value already saved under the new name", function () {
		const settings: Record<string, unknown> = {jumptoEabled: false, jumpToEnabled: true};

		expect(migrateRenamedSettings(settings)).to.equal(true);
		expect(settings).to.deep.equal({jumpToEnabled: true});
	});

	it("leaves current settings alone", function () {
		const settings: Record<string, unknown> = {jumpToEnabled: false, coloredNicks: true};

		expect(migrateRenamedSettings(settings)).to.equal(false);
		expect(settings).to.deep.equal({jumpToEnabled: false, coloredNicks: true});
	});
});

describe("clampPreviewsPerMessage", function () {
	it("keeps whole numbers from 1 to 10", function () {
		for (let n = 1; n <= 10; n++) {
			expect(clampPreviewsPerMessage(n)).to.equal(n);
		}
	});

	it("clamps numbers outside 1 to 10", function () {
		expect(clampPreviewsPerMessage(0)).to.equal(1);
		expect(clampPreviewsPerMessage(-3)).to.equal(1);
		expect(clampPreviewsPerMessage(11)).to.equal(10);
		expect(clampPreviewsPerMessage(1e9)).to.equal(10);
	});

	it("rounds fractions", function () {
		expect(clampPreviewsPerMessage(2.4)).to.equal(2);
		expect(clampPreviewsPerMessage(7.6)).to.equal(8);
	});

	it("reads numeric strings", function () {
		expect(clampPreviewsPerMessage("8")).to.equal(8);
		expect(clampPreviewsPerMessage("50")).to.equal(10);
	});

	it("uses the default of 5 for anything else", function () {
		for (const value of [undefined, null, "", " ", "lots", NaN, Infinity, true, {}, []]) {
			expect(clampPreviewsPerMessage(value)).to.equal(5);
		}
	});
});

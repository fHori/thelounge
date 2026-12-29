import {expect} from "vitest";
import {cssFilePattern, packageFileUrl, scriptFilePattern} from "../../shared/packageFiles.js";

describe("package files", function () {
	it("can be in folders", function () {
		for (const file of [
			"cozy.css",
			"src/cozy.css",
			"src/parts/cozy.min.css",
			"extra/x/a.css",
		]) {
			expect(cssFilePattern.test(file), file).to.equal(true);
		}

		expect(scriptFilePattern.test("src/client.js")).to.equal(true);
		expect(scriptFilePattern.test("src/client.mjs")).to.equal(true);
	});

	it("can't leave the package or use the folder of its public routes", function () {
		for (const file of [
			"../a.css",
			"src/../../a.css",
			"/a.css",
			"src//a.css",
			"src/.hidden/a.css",
			"src\\a.css",
			"x/a.css",
			"src/a.js",
			"src/a.css?b",
		]) {
			expect(cssFilePattern.test(file), file).to.equal(false);
		}
	});

	it("keep their folders in the address", function () {
		expect(packageFileUrl("%40me%2Ftheme", "src/a b.css")).to.equal(
			"packages/%40me%2Ftheme/src/a%20b.css"
		);
	});
});

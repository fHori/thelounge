import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Config from "../../../server/config.js";
import themes from "../../../server/plugins/packages/themes.js";
import log from "../../../server/log.js";
import {expect, assert} from "vitest";
import TestUtil from "../../util.js";
import sinon from "sinon";
import packagePlugin from "../../../server/plugins/packages";

let packages: typeof packagePlugin;

describe("packages", function () {
	let logInfoStub: sinon.SinonStub<string[], void>;

	beforeEach(function () {
		logInfoStub = sinon.stub(log, "info");

		packages = packagePlugin;
		packages.clearPackages();
	});

	afterEach(function () {
		logInfoStub.restore();
	});

	describe(".getStylesheets", function () {
		it("should contain no stylesheets before packages are loaded", function () {
			assert.isEmpty(packages.getStylesheets());
		});

		it("should return the list of registered stylesheets for loaded packages", async function () {
			await packages.loadPackages();

			expect(packages.getStylesheets()).to.deep.equal(["thelounge-package-foo/style.css"]);
		});
	});

	describe(".getLoadedPlugins", function () {
		it("lists loaded plugins for the Help page", async function () {
			assert.isEmpty(packages.getLoadedPlugins());
			await packages.loadPackages();

			expect(packages.getLoadedPlugins()).to.deep.equal([
				{
					name: "thelounge-package-foo",
					displayName: "thelounge-package-foo",
					version: "dummy",
					upstream: false,
					description: "Says foo",
					author: "Sable",
					repositoryUrl: "https://github.com/sable/foo",
				},
			]);
		});
	});

	describe(".getPackage", function () {
		it("should contain no reference to packages before loading them", function () {
			expect(packages.getPackage("thelounge-package-foo")).to.equal(undefined);
		});

		it("should return details of a registered package after it was loaded", async function () {
			await packages.loadPackages();

			expect(packages.getPackage("thelounge-package-foo")).to.have.key("onServerStart");
		});
	});

	describe(".loadPackages", function () {
		it("loads an appearance-only theme without evaluating its Node entry point", async function () {
			const root = fs.mkdtempSync(path.join(os.tmpdir(), "lounge-theme-test-"));
			const packagesPath = sinon.stub(Config, "getPackagesPath").returns(root);
			const name = "thelounge-theme-manifest-only";
			const dir = Config.getPackageModulePath(name);

			try {
				fs.mkdirSync(dir, {recursive: true});
				fs.writeFileSync(
					path.join(root, "package.json"),
					JSON.stringify({dependencies: {[name]: "1.0.0"}})
				);
				fs.writeFileSync(
					path.join(dir, "package.json"),
					JSON.stringify({
						name,
						version: "1.0.0",
						main: "unexpected.cjs",
						thelounge: {
							type: "theme",
							css: "theme.css",
							client: "src/client.js",
							files: ["src/client.js"],
						},
					})
				);
				fs.writeFileSync(
					path.join(dir, "unexpected.cjs"),
					'throw new Error("must not run");'
				);

				await packages.loadPackages();

				expect(themes.getByName(name)?.filename).to.equal(path.join(dir, "theme.css"));
				expect(themes.getByName(name)?.client).to.equal("src/client.js");
				expect(packages.getFiles()).to.include(`${name}/src/client.js`);
			} finally {
				packages.stopWatching();
				packagesPath.restore();
				fs.rmSync(root, {recursive: true, force: true});
			}
		});

		it("should display report about loading packages", async function () {
			// Mock `log.info` to extract its effect into a string
			logInfoStub.restore();
			let stdout = "";
			logInfoStub = sinon
				.stub(log, "info")
				.callsFake(TestUtil.sanitizeLog((str) => (stdout += str)));
			await packages.loadPackages();

			expect(stdout).to.deep.equal(
				"Package thelounge-package-foo vdummy loaded\nThere are packages using the experimental plugin API. Be aware that this API is not yet stable and may change in future The Lounge releases.\n"
			);
		});
	});
});

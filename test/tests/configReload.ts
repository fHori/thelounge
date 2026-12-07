import {expect} from "chai";
import sinon from "sinon";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import _ from "lodash";

import log from "../../server/log.js";
import Config, {type ConfigType} from "../../server/config.js";
import {watchConfig} from "../../server/configWatcher.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureConfig = pathToFileURL(
	path.join(__dirname, "..", "fixtures", ".thelounge", "config.js")
).href;

describe("Config reload", function () {
	let sandbox: sinon.SinonSandbox;
	let home: string;
	let configPath: string;
	let saved: ConfigType;

	// A config.js that is the test fixture with `extra` on top, so only the
	// settings a test names differ from the running config
	const writeConfig = (extra: string) => {
		fs.writeFileSync(
			configPath,
			`import base from ${JSON.stringify(fixtureConfig)};\n` +
				`const extra = ${extra};\n` +
				"export default {...base, ...extra};\n"
		);
	};

	beforeEach(function () {
		sandbox = sinon.createSandbox();
		home = fs.mkdtempSync(path.join(os.tmpdir(), "thelounge-reload-"));
		configPath = path.join(home, "config.js");
		sandbox.stub(Config, "getHomePath").returns(home);
		sandbox.stub(Config, "getConfigPath").returns(configPath);
		saved = _.cloneDeep(Config.values);
	});

	afterEach(function () {
		sandbox.restore();
		Config.setThemeCheck(() => true);
		Object.assign(Config.values, saved);
		fs.rmSync(home, {recursive: true, force: true});
	});

	it("applies changed settings that work live", async function () {
		sandbox.stub(log, "info");
		writeConfig("{maxHistory: 123, prefetchMaxImageSize: 77}");
		const generation = Config.generation;

		const result = await Config.reload();

		expect(result).to.include({ok: true});
		expect(result.ok && result.changed).to.have.members(["maxHistory", "prefetchMaxImageSize"]);
		expect(result.ok && result.needsRestart).to.deep.equal([]);
		expect(Config.values.maxHistory).to.equal(123);
		expect(Config.values.prefetchMaxImageSize).to.equal(77);
		expect(Config.generation).to.be.greaterThan(generation);
	});

	it("reports nothing when the file did not change", async function () {
		sandbox.stub(log, "info");
		writeConfig("{}");
		const generation = Config.generation;

		const result = await Config.reload();

		expect(result).to.deep.include({ok: true, changed: [], needsRestart: []});
		expect(Config.generation).to.equal(generation);
	});

	it("keeps the running config when the file has a syntax error", async function () {
		const error = sandbox.stub(log, "error");
		fs.writeFileSync(configPath, "export default {maxHistory: 5,,};\n");
		const before = _.cloneDeep(Config.values);

		const result = await Config.reload();

		expect(result.ok).to.equal(false);
		expect(Config.values).to.deep.equal(before);
		expect(error.calledOnce).to.equal(true);
		expect(String(error.firstCall.args[0])).to.contain("Config not reloaded");
	});

	it("keeps the running config when a setting is invalid", async function () {
		const error = sandbox.stub(log, "error");
		writeConfig(
			'{maxHistory: 5, storagePolicy: {enabled: true, maxAgeDays: 1, deletionPolicy: "some"}}'
		);
		const before = _.cloneDeep(Config.values);

		const result = await Config.reload();

		expect(result.ok).to.equal(false);
		expect(!result.ok && result.error).to.contain("deletionPolicy");
		expect(Config.values).to.deep.equal(before);
		expect(error.calledOnce).to.equal(true);
	});

	it("keeps the running config when the file exports nothing", async function () {
		sandbox.stub(log, "error");
		fs.writeFileSync(configPath, "export default {};\n");

		const result = await Config.reload();

		expect(result.ok).to.equal(false);
	});

	it("does not apply settings that need a restart and names them", async function () {
		sandbox.stub(log, "info");
		const warn = sandbox.stub(log, "warn");
		const port = Config.values.port;
		writeConfig(
			`{port: ${port + 1}, public: ${!Config.values.public}, ` +
				"fileUpload: {...base.fileUpload, enable: !base.fileUpload.enable, maxFileSize: 1234}}"
		);

		const result = await Config.reload();

		expect(result.ok && result.needsRestart).to.have.members([
			"port",
			"public",
			"fileUpload.enable",
		]);
		expect(Config.values.port).to.equal(port);
		expect(Config.values.public).to.equal(saved.public);
		expect(Config.values.fileUpload.enable).to.equal(saved.fileUpload.enable);

		// The rest of fileUpload still applies
		expect(result.ok && result.changed).to.deep.equal(["fileUpload"]);
		expect(Config.values.fileUpload.maxFileSize).to.equal(1234);

		const message = warn.getCalls().map((call) => String(call.args[0]));
		expect(message.some((line) => line.includes("restart") && line.includes("port"))).to.equal(
			true
		);
	});

	it("does not count functions with the same source as changed", async function () {
		sandbox.stub(log, "info");
		const webirc = '{webirc: {"irc.example.com": (client, args) => args}}';
		writeConfig(webirc);
		await Config.reload();

		writeConfig(webirc);
		const result = await Config.reload();

		expect(result.ok && result.changed).to.deep.equal([]);
	});

	it("keeps the default theme when the new one does not exist", async function () {
		sandbox.stub(log, "info");
		const warn = sandbox.stub(log, "warn");
		const theme = Config.values.theme;
		writeConfig('{theme: "no-such-theme"}');

		Config.setThemeCheck((name) => name === theme);
		const result = await Config.reload();

		expect(result.ok && result.changed).to.deep.equal([]);
		expect(Config.values.theme).to.equal(theme);
		expect(warn.calledWithMatch(sinon.match("no-such-theme"))).to.equal(true);
	});

	it("reloads when config.js changes on disk", async function () {
		sandbox.stub(log, "info");
		writeConfig("{}");

		const reloaded = new Promise<void>((resolve) => {
			const stop = watchConfig(() => {
				stop();
				resolve();
			}, 50);
		});

		// Give the watcher a moment to start before the change
		await new Promise((resolve) => setTimeout(resolve, 50));
		writeConfig("{leaveMessage: 'bye from reload'}");
		await reloaded;

		expect(Config.values.leaveMessage).to.equal("bye from reload");
	});
});

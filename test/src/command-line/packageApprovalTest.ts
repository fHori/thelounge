import {expect} from "chai";
import {vi} from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Config from "../../../server/config.js";
import log from "../../../server/log.js";
import Utils from "../../../server/command-line/utils.js";
import install from "../../../server/command-line/install.js";
import uninstall from "../../../server/command-line/uninstall.js";
import {isAllowed, setAllowed} from "../../../server/plugins/packages/advanced.js";

describe("approval to run server code", function () {
	const name = "thelounge-approval-test";
	let folder: string;
	let source: string;
	// Whether it was allowed when the package manager ran
	let during: boolean[];

	const installed = (dependencies: Record<string, string>) =>
		fs.writeFileSync(path.join(folder, "package.json"), JSON.stringify({dependencies}));

	const run = async (...args: string[]) => {
		let done: (() => void) | undefined;
		const finished = new Promise<void>((resolve) => (done = resolve));
		vi.spyOn(log, "info").mockImplementation((...text) => {
			if (/server code\. Restart|won't run server code\. Allow/.test(text.join(" "))) {
				done?.();
			}
		});
		install.parse(args, {from: "user"});
		await finished;
	};

	beforeEach(function () {
		folder = fs.mkdtempSync(path.join(os.tmpdir(), "lounge-approval-"));
		source = path.join(folder, "source");
		fs.mkdirSync(source);
		fs.writeFileSync(
			path.join(source, "package.json"),
			JSON.stringify({name, version: "1.0.0", thelounge: {api: ["server"]}})
		);
		during = [];
		vi.spyOn(Config, "getPackagesPath").mockReturnValue(folder);
		vi.spyOn(log, "warn").mockImplementation(() => {});
		vi.spyOn(Utils, "executeYarnCommand").mockImplementation(() => {
			during.push(isAllowed(name));
			return Promise.resolve(0);
		});
	});

	afterEach(function () {
		vi.restoreAllMocks();
		fs.rmSync(folder, {recursive: true});
	});

	it("goes away with the package", async function () {
		installed({[name]: "1.0.0"});
		setAllowed(name, "1.0.0");
		await uninstall.parseAsync([name], {from: "user"});
		expect(isAllowed(name)).to.equal(false);
	});

	it("is kept when installing again from the same place without a terminal", async function () {
		installed({[name]: `file:${source}`});
		setAllowed(name, "0.9.0");
		await run(`file:${source}`);
		expect(isAllowed(name)).to.equal(true);
	});

	it("is not passed on to a package from another place, not even while installing", async function () {
		installed({[name]: "1.0.0"});
		setAllowed(name, "1.0.0");
		await run(`file:${source}`);
		expect(during[0]).to.equal(false);
		expect(isAllowed(name)).to.equal(false);
	});

	it("is not revived by one left behind from an earlier install", async function () {
		installed({});
		setAllowed(name, "1.0.0");
		await run(`file:${source}`);
		expect(isAllowed(name)).to.equal(false);
	});
});

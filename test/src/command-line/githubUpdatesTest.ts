import {expect} from "chai";
import {vi} from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Config from "../../../server/config.js";
import log from "../../../server/log.js";
import Utils from "../../../server/command-line/utils.js";
import {installPackage} from "../../../server/command-line/install.js";
import {
	resolveGithubPackage,
	type GithubSource,
} from "../../../server/command-line/githubPackage.js";
import upgrade from "../../../server/command-line/upgrade.js";
import uninstall from "../../../server/command-line/uninstall.js";
import packages from "../../../server/plugins/packages/index.js";
import {isAllowed, setAllowed} from "../../../server/plugins/packages/advanced.js";

const name = "thelounge-theme-example";
const api = "https://api.github.com/repos/o/r";
const old = "a".repeat(40);
const newer = "b".repeat(40);
const archive = (commit: string) => `https://github.com/o/r/archive/${commit}.tar.gz`;
const limited = () => new Response("", {status: 403, headers: {"x-ratelimit-remaining": "0"}});

describe("updates of packages from GitHub", function () {
	let folder: string;
	let output: string[];
	let routes: Record<string, () => Response>;
	let yarn: ReturnType<typeof vi.spyOn>;
	let fetched: ReturnType<typeof vi.spyOn>;
	let exit: ReturnType<typeof vi.spyOn>;
	let bind: string | undefined;

	const dependencies = () =>
		JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf-8"))
			.dependencies as Record<string, string>;
	const installed = (list: Record<string, string>) =>
		fs.writeFileSync(path.join(folder, "package.json"), JSON.stringify({dependencies: list}));
	const said = () => output.join("\n");

	const at = (ref: string, commit: string, json: object = {}) => {
		routes[`${api}/commits/${encodeURIComponent(ref)}`] = () => new Response(commit);
		routes[`https://raw.githubusercontent.com/o/r/${commit}/package.json`] = () =>
			Response.json({name, version: "1.0.0", thelounge: {type: "theme"}, ...json});
	};

	const release = (tag: string) => {
		routes[`${api}/releases/latest`] = () => Response.json({tag_name: tag});
	};

	const install = async (ref?: string) => {
		const source: GithubSource = {owner: "o", repo: "r", ref};
		const github = await resolveGithubPackage(source);
		await installPackage({
			json: github.metadata,
			version: "1.0.0",
			humanVersion: name,
			spec: github.archive,
			github,
			allow: () => true,
		});
	};

	const runUpgrade = (...args: string[]) => upgrade.parseAsync(args, {from: "user"});

	beforeEach(function () {
		folder = fs.mkdtempSync(path.join(os.tmpdir(), "lounge-github-"));
		output = [];
		routes = {};
		installed({});
		// A bound request goes through undici's fetch, not the mocked global one
		bind = Config.values.bind;
		Config.values.bind = undefined;
		vi.spyOn(Config, "getPackagesPath").mockReturnValue(folder);

		for (const level of ["info", "warn", "error"] as const) {
			vi.spyOn(log, level).mockImplementation((...text) => {
				output.push(text.join(" ").replace(/\u001b\[\d+m/g, ""));
			});
		}

		exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
		fetched = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation((url) =>
				Promise.resolve(routes[url as string]?.() ?? new Response("", {status: 404}))
			);
		yarn = vi.spyOn(Utils, "executeYarnCommand").mockImplementation((command, ...args) => {
			if (command === "add") {
				installed({...dependencies(), [name]: args.at(-1)!});
			}

			return Promise.resolve(0);
		});

		vi.useFakeTimers({toFake: ["setTimeout"]});
	});

	afterEach(function () {
		// Empties the cache
		vi.runAllTimers();
		vi.useRealTimers();
		vi.restoreAllMocks();
		Config.values.bind = bind;
		fs.rmSync(folder, {recursive: true});
	});

	it("finds and installs a newer release", async function () {
		release("v1");
		at("v1", old);
		await install();
		expect(await packages.outdated(0)).to.equal(false);

		release("v2");
		at("v2", newer);
		expect(await packages.outdated(0)).to.equal(true);
		expect(said()).to.contain(`${name} has an update: v2 (commit bbbbbbbbbb)`);

		await runUpgrade();
		expect(dependencies()[name]).to.equal(archive(newer));
		expect(await packages.outdated(0)).to.equal(false);

		yarn.mockClear();
		await runUpgrade();
		expect(yarn.mock.calls).to.have.lengthOf(0);
		expect(said()).to.contain(`${name} is up to date`);
	});

	it("follows the default branch without releases", async function () {
		at("HEAD", old);
		await install();
		at("HEAD", newer);
		expect(await packages.outdated(0)).to.equal(true);
		await runUpgrade(name);
		expect(dependencies()[name]).to.equal(archive(newer));
	});

	it("follows a branch asked for, and not the latest release", async function () {
		at("dev", old);
		at("heads/dev", old);
		await install("dev");
		release("v2");
		at("v2", "c".repeat(40));
		expect(await packages.outdated(0)).to.equal(false);

		at("heads/dev", newer);
		expect(await packages.outdated(0)).to.equal(true);
		await runUpgrade();
		expect(dependencies()[name]).to.equal(archive(newer));

		at("heads/dev", "d".repeat(40));
		expect(await packages.outdated(0)).to.equal(true);
	});

	for (const ref of ["v1", old]) {
		it(`stays at ${ref === old ? "a commit" : "a tag"} asked for`, async function () {
			at(ref, old);
			await install(ref);
			release("v2");
			at("v2", newer);
			// A tag that was moved is no update either
			at(ref, newer);
			fetched.mockClear();
			yarn.mockClear();

			expect(await packages.outdated(0)).to.equal(false);
			await runUpgrade();
			expect(fetched.mock.calls).to.have.lengthOf(0);
			expect(yarn.mock.calls).to.have.lengthOf(0);
			expect(said()).to.contain(`${name} stays at ${ref}`);
		});
	}

	it("takes a tag over a branch of the same name", async function () {
		at("v1", old);
		at("heads/v1", newer);
		await install("v1");
		expect(await packages.outdated(0)).to.equal(false);
	});

	it("leaves packages alone when it isn't known what was asked for", async function () {
		installed({[name]: archive(old)});
		at("HEAD", newer);
		expect(await packages.outdated(0)).to.equal(false);
		await runUpgrade();
		expect(dependencies()[name]).to.equal(archive(old));
		expect(output.filter((l) => l.includes("thelounge install github:o/r"))).to.have.lengthOf(
			2
		);
	});

	it("caches the check, also a failed one, and shares it", async function () {
		at("HEAD", old);
		await install();
		fetched.mockClear();
		routes = {[`${api}/releases/latest`]: limited};

		expect(await Promise.all([packages.outdated(), packages.outdated()])).to.deep.equal([
			false,
			false,
		]);
		expect(await packages.outdated()).to.equal(false);
		expect(fetched.mock.calls).to.have.lengthOf(1);
		expect(said()).to.contain("hourly limit");

		routes = {};
		at("HEAD", newer);
		vi.advanceTimersByTime(15 * 60 * 1000);
		expect(await packages.outdated()).to.equal(true);
		expect(packages.getOutdated()).to.deep.equal([name]);
	});

	it("names each package with an update", async function () {
		installed({"thelounge-a": "1.0.0", "thelounge-b": "1.0.0", "thelounge-c": "1.0.0"});
		yarn.mockImplementation((_command: string, ...names: string[]) =>
			Promise.resolve(names.includes("thelounge-b") ? 1 : 0)
		);
		vi.advanceTimersByTime(15 * 60 * 1000);
		expect(await packages.outdated()).to.equal(true);
		expect(packages.getOutdated()).to.deep.equal(["thelounge-b"]);
	});

	it("tells the command line that a check failed, unless another found an update", async function () {
		at("HEAD", old);
		await install();
		routes = {[`${api}/releases/latest`]: limited};
		const error = await packages.outdated(0).then(
			() => null,
			(e: Error) => e
		);
		expect(error?.message).to.contain("hourly limit");

		installed({...dependencies(), "thelounge-other": "1.0.0"});
		yarn.mockResolvedValue(1);
		expect(await packages.outdated(0)).to.equal(true);
		expect(yarn.mock.lastCall).to.deep.equal(["outdated", "thelounge-other"]);
	});

	it("names updates from GitHub when the npm check fails", async function () {
		at("HEAD", old);
		await install();
		at("HEAD", newer);
		installed({...dependencies(), "thelounge-other": "1.0.0"});
		yarn.mockRejectedValue(new Error("offline"));
		expect(await packages.outdated(0)).to.equal(true);
		expect(said()).to.contain(`${name} has an update: default branch`);
	});

	it("upgrades from GitHub when npm fails, and fails in the end", async function () {
		at("HEAD", old);
		await install();
		at("HEAD", newer);
		installed({...dependencies(), "thelounge-other": "1.0.0"});
		const works = yarn.getMockImplementation()!;
		yarn.mockImplementation((command: string, ...args: string[]) =>
			command === "upgrade"
				? Promise.reject(new Error("offline"))
				: (works(command, ...args) as Promise<number>)
		);
		await runUpgrade();
		expect(dependencies()[name]).to.equal(archive(newer));
		expect(exit.mock.calls).to.deep.equal([[1]]);
	});

	it("doesn't install a version that is unsupported or has another name", async function () {
		at("HEAD", old);
		await install();

		at("HEAD", newer, {thelounge: {supports: ">=9999.0.0"}});
		await runUpgrade();
		expect(said()).to.contain("does not support");

		at("HEAD", newer, {name: "thelounge-theme-renamed"});
		await runUpgrade();
		expect(said()).to.contain("now called thelounge-theme-renamed");

		expect(dependencies()).to.deep.equal({[name]: archive(old)});
		expect(exit.mock.calls).to.deep.equal([[1], [1]]);
	});

	it("keeps the approval to run server code, and never gives it", async function () {
		const thelounge = {api: ["server"]};
		at("HEAD", old, {thelounge});
		await install();
		expect(isAllowed(name)).to.equal(true);

		at("HEAD", newer, {thelounge});
		await runUpgrade();
		expect(isAllowed(name)).to.equal(true);

		setAllowed(name, null);
		at("HEAD", "c".repeat(40), {thelounge});
		await runUpgrade();
		expect(dependencies()[name]).to.equal(archive("c".repeat(40)));
		expect(isAllowed(name)).to.equal(false);
	});

	it("forgets what an uninstalled package followed", async function () {
		at("HEAD", old);
		await install();
		const pins = () => fs.readFileSync(path.join(folder, "github-packages.json"), "utf-8");
		expect(pins()).to.contain(name);
		await uninstall.parseAsync([name], {from: "user"});
		expect(pins()).to.not.contain(name);
	});
});

import {expect} from "chai";
import {vi} from "vitest";
import {
	githubSourceOf,
	parseGithubSource,
	resolveGithubPackage,
} from "../../../server/command-line/githubPackage.js";

const commit = "a".repeat(40);

function answer(routes: Record<string, Response | (() => Response)>) {
	return vi.spyOn(globalThis, "fetch").mockImplementation((url) => {
		const found = routes[url as string];
		return Promise.resolve(
			typeof found === "function" ? found() : (found ?? new Response("", {status: 404}))
		);
	});
}

const failure = async (promise: Promise<unknown>) =>
	promise.then(
		() => "",
		(e: Error) => e.message
	);

describe("packages from GitHub", function () {
	afterEach(function () {
		vi.restoreAllMocks();
	});

	it("reads the ways to write a repository", function () {
		expect(parseGithubSource("github:o/r")).to.deep.equal({owner: "o", repo: "r"});
		expect(parseGithubSource("github:o/r#v1.0")).to.deep.equal({
			owner: "o",
			repo: "r",
			ref: "v1.0",
		});
		expect(parseGithubSource("https://github.com/o/r.git#feat/x")).to.deep.equal({
			owner: "o",
			repo: "r",
			ref: "feat/x",
		});
		expect(parseGithubSource("thelounge-theme-x@1.0.0")).to.equal(null);
		expect(parseGithubSource("file:/tmp/x")).to.equal(null);
	});

	it("refuses anything else after github:", function () {
		for (const input of [
			"github:o",
			"github:o/r/tree/main",
			"github:../r",
			"github:o/..",
			"github:o/r#",
			"github:o/r#--flag",
			"github:o/r#a..b",
			"github:o/r#a b",
			"github:o/r?x=1",
		]) {
			expect(() => parseGithubSource(input), input).to.throw();
		}
	});

	it("installs the latest release, pinned to its commit", async function () {
		answer({
			"https://api.github.com/repos/o/r/releases/latest": Response.json({tag_name: "v2"}),
			"https://api.github.com/repos/o/r/commits/v2": new Response(commit),
			[`https://raw.githubusercontent.com/o/r/${commit}/package.json`]: Response.json({
				name: "thelounge-theme-r",
				version: "2.0.0",
			}),
		});

		const found = await resolveGithubPackage({owner: "o", repo: "r"});
		expect(found.ref).to.equal("v2");
		expect(found.metadata.name).to.equal("thelounge-theme-r");
		expect(found.archive).to.equal(`https://github.com/o/r/archive/${commit}.tar.gz`);
		expect(githubSourceOf(found.archive)).to.equal("github:o/r");
		expect(githubSourceOf("1.0.0")).to.equal(null);
	});

	it("uses the default branch without releases, and asks for no release given a ref", async function () {
		const fetched = answer({
			"https://api.github.com/repos/o/r/commits/HEAD": () => new Response(commit),
			"https://api.github.com/repos/o/r/commits/feat%2Fx": () => new Response(commit),
			[`https://raw.githubusercontent.com/o/r/${commit}/package.json`]: () =>
				Response.json({name: "r"}),
		});

		expect((await resolveGithubPackage({owner: "o", repo: "r"})).ref).to.equal(
			"default branch"
		);
		fetched.mockClear();
		await resolveGithubPackage({owner: "o", repo: "r", ref: "feat/x"});
		expect(fetched.mock.calls.map(([url]) => url as string).join()).to.not.contain("releases");
	});

	it("says what went wrong", async function () {
		answer({});
		expect(await failure(resolveGithubPackage({owner: "o", repo: "r"}))).to.contain("private");
		vi.restoreAllMocks();

		answer({
			"https://api.github.com/repos/o/r/releases/latest": new Response("", {
				status: 403,
				headers: {"x-ratelimit-remaining": "0"},
			}),
		});
		expect(await failure(resolveGithubPackage({owner: "o", repo: "r"}))).to.contain("limit");
		vi.restoreAllMocks();

		answer({
			"https://api.github.com/repos/o/r/commits/main": new Response(commit),
			[`https://raw.githubusercontent.com/o/r/${commit}/package.json`]: Response.json({
				name: "../evil",
			}),
		});
		expect(
			await failure(resolveGithubPackage({owner: "o", repo: "r", ref: "main"}))
		).to.contain("not valid");
	});
});

/**
 * Installing packages from public GitHub repositories. A repository is
 * resolved to one commit and installed as that commit's archive: the package
 * manager needs no git, and runs none of the repository's scripts (it would
 * for a git dependency, even with --ignore-scripts).
 */

import path from "node:path";
import outgoingFetch from "../plugins/outgoingFetch.js";

export type GithubSource = {
	owner: string;
	repo: string;
	ref?: string;
	// `ref` is known to be a branch, not a tag of the same name
	branch?: boolean;
};

export type GithubCommit = {
	// What the package manager installs
	archive: string;
	commit: string;
	// The release, branch or commit it came from
	ref: string;
};

export type GithubPackage = GithubCommit & {
	metadata: {name: string; version?: string; [key: string]: unknown};
	// Where it came from, with `branch` filled in
	source: GithubSource;
};

const timeoutMs = 30 * 1000;
const maxPackageJson = 1024 * 1024;
const nameRegex = /^[A-Za-z0-9_.-]+$/;
const refRegex = /^(?!.*\.\.)[A-Za-z0-9_@][A-Za-z0-9_./+@-]*$/;
const packageNameRegex = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const commitRegex = /^[0-9a-f]{40}$/;

/**
 * `github:owner/repo[#ref]` or `https://github.com/owner/repo[#ref]`; null for
 * anything else, and an error for one of those that can't be right.
 */
export function parseGithubSource(input: string): GithubSource | null {
	const match = /^(?:github:|https:\/\/(?:www\.)?github\.com\/)(.*)$/i.exec(input.trim());

	if (!match) {
		return null;
	}

	const hash = match[1].indexOf("#");
	const repoPath = (hash === -1 ? match[1] : match[1].slice(0, hash)).replace(/\/$/, "");
	const ref = hash === -1 ? undefined : match[1].slice(hash + 1);
	const [owner, repoName, ...rest] = repoPath.split("/");
	const repo = repoName?.replace(/\.git$/, "");
	const usable = (name: string | undefined) =>
		Boolean(name && nameRegex.test(name) && !/^\.+$/.test(name));

	if (!usable(owner) || !usable(repo) || rest.length > 0) {
		throw new Error(`Expected github:owner/repo, got ${input}`);
	}

	if (ref !== undefined && (!refRegex.test(ref) || ref.length > 250)) {
		throw new Error(`"${ref}" can't be a tag, branch or commit`);
	}

	return ref === undefined ? {owner, repo} : {owner, repo, ref};
}

async function get(url: string, accept: string): Promise<Response> {
	let response: Response;

	try {
		response = await outgoingFetch(url, {
			headers: {Accept: accept, "User-Agent": "thelounge-install"},
			signal: AbortSignal.timeout(timeoutMs),
		});
	} catch (e) {
		throw new Error(`Could not reach ${new URL(url).host}: ${(e as Error).message}`);
	}

	if (
		(response.status === 403 || response.status === 429) &&
		response.headers.get("x-ratelimit-remaining") === "0"
	) {
		throw new Error("GitHub's hourly limit for this address is used up. Try again later.");
	}

	return response;
}

const notFound = (response: Response) => [404, 409, 422].includes(response.status);

const getCommit = (api: string, ref: string) =>
	get(`${api}/commits/${encodeURIComponent(ref)}`, "application/vnd.github.sha");

/** Finds the commit to install. Without a ref: the latest release, else the default branch. */
export async function resolveGithubCommit(source: GithubSource): Promise<GithubCommit> {
	const name = `${source.owner}/${source.repo}`;
	const api = `https://api.github.com/repos/${name}`;
	let ref = source.ref;

	if (ref === undefined) {
		const response = await get(`${api}/releases/latest`, "application/vnd.github+json");

		if (response.ok) {
			const tag = ((await response.json()) as {tag_name?: unknown}).tag_name;

			if (typeof tag !== "string" || !refRegex.test(tag)) {
				throw new Error(
					`The latest release of ${name} has a tag that can't be used. Choose what to install with github:${name}#<tag, branch or commit>`
				);
			}

			ref = tag;
		} else if (response.status !== 404) {
			throw new Error(`Could not look up releases of ${name}: HTTP ${response.status}`);
		}
	}

	const commitResponse = await getCommit(api, source.branch ? `heads/${ref}` : (ref ?? "HEAD"));

	if (!commitResponse.ok) {
		throw new Error(
			notFound(commitResponse)
				? `${name}${ref ? `#${ref}` : ""} was not found on GitHub, or is private`
				: `Could not look up ${name}: HTTP ${commitResponse.status}`
		);
	}

	const commit = (await commitResponse.text()).trim().toLowerCase();

	if (!commitRegex.test(commit)) {
		throw new Error(`GitHub gave no commit for ${name}`);
	}

	return {
		archive: `https://github.com/${name}/archive/${commit}.tar.gz`,
		commit,
		ref: ref ?? "default branch",
	};
}

/** Whether the ref asked for is a branch, which moves on, and not a tag or commit. */
async function isBranch({owner, repo, ref}: GithubSource, commit: string): Promise<boolean> {
	if (ref === undefined || ref.toLowerCase() === commit) {
		return false;
	}

	const response = await getCommit(
		`https://api.github.com/repos/${owner}/${repo}`,
		`heads/${ref}`
	);

	if (!response.ok && !notFound(response)) {
		throw new Error(`Could not look up ${owner}/${repo}#${ref}: HTTP ${response.status}`);
	}

	// A tag of the same name comes first, and is on another commit
	return response.ok && (await response.text()).trim().toLowerCase() === commit;
}

/** Finds the commit to install and reads its package.json. */
export async function resolveGithubPackage(source: GithubSource): Promise<GithubPackage> {
	const name = `${source.owner}/${source.repo}`;
	const found = await resolveGithubCommit(source);
	const branch = source.branch || (await isBranch(source, found.commit));

	const response = await get(
		`https://raw.githubusercontent.com/${name}/${found.commit}/package.json`,
		"text/plain"
	);

	if (!response.ok) {
		throw new Error(
			response.status === 404
				? `${name} has no package.json`
				: `Could not read package.json of ${name}: HTTP ${response.status}`
		);
	}

	const text = await response.text();
	let metadata: GithubPackage["metadata"] | null = null;

	try {
		metadata = text.length <= maxPackageJson ? JSON.parse(text) : null;
	} catch {
		// Reported below
	}

	if (typeof metadata?.name !== "string" || !packageNameRegex.test(metadata.name)) {
		throw new Error(`package.json of ${name} is not valid`);
	}

	return {...found, metadata, source: {...source, branch}};
}

/**
 * Whether two entries of packages/package.json come from the same place: the
 * npm registry, one GitHub repository or one folder. Relative folders are
 * relative to `packagesPath`.
 */
export function sameSource(a: string, b: string, packagesPath: string): boolean {
	const sourceOf = (dependency: string) => {
		if (dependency.startsWith("file:")) {
			return "file:" + path.resolve(packagesPath, dependency.slice("file:".length));
		}

		// Other addresses are only the same as themselves
		return (
			githubSourceOf(dependency)?.toLowerCase() ??
			(/[:/]/.test(dependency) ? dependency : "npm")
		);
	};

	return sourceOf(a) === sourceOf(b);
}

/** "github:owner/repo" for a package installed from GitHub (its entry in packages/package.json), else null. */
export function githubSourceOf(dependency: string): string | null {
	const match =
		/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/archive\/[0-9a-f]{40}\.tar\.gz$/.exec(
			dependency
		);
	return match ? `github:${match[1]}` : null;
}

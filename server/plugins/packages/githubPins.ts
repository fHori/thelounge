/**
 * What packages installed from GitHub follow. packages/package.json only has
 * the commit, so what was asked for is written down next to it.
 */

import fs from "node:fs";
import path from "node:path";
import log from "../../log.js";
import colors from "../../colors.js";
import Config from "../../config.js";
import {
	githubSourceOf,
	parseGithubSource,
	resolveGithubCommit,
	type GithubCommit,
	type GithubPackage,
	type GithubSource,
} from "../../command-line/githubPackage.js";

type Entry = {
	// Its entry in package.json. One that differs was installed by other means
	archive: string;
	// The tag, branch or commit asked for; without one it follows the latest release
	ref?: string;
	// Whether `ref` is a branch, which gets updates. Tags and commits stay
	branch?: boolean;
};

export type GithubInstall = {
	name: string;
	archive: string;
	// github:owner/repo
	repository: string;
} & (
	| {follows: GithubSource}
	// Null when installed before this was written down
	| {follows: null; pinnedTo: string | null}
);

export type GithubUpdates = {
	updates: {name: string; found: GithubCommit}[];
	failed: {name: string; error: Error}[];
	unknown: GithubInstall[];
};

const pinsFile = () => path.join(Config.getPackagesPath(), "github-packages.json");

function readPins(): Record<string, Entry | undefined> {
	try {
		const pins: unknown = JSON.parse(fs.readFileSync(pinsFile(), "utf-8"));
		return pins && typeof pins === "object" ? (pins as Record<string, Entry>) : {};
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
			log.warn(`Could not read ${pinsFile()}: ${(e as Error).message}`);
		}

		return {};
	}
}

function writePins(pins: Record<string, Entry | undefined>) {
	const temp = `${pinsFile()}.${process.pid}.tmp`;

	try {
		fs.writeFileSync(temp, JSON.stringify(pins, null, "\t") + "\n");
		fs.renameSync(temp, pinsFile());
	} finally {
		fs.rmSync(temp, {force: true});
	}
}

/** Remembers what a package just installed from GitHub follows. */
export function rememberGithubInstall(found: GithubPackage) {
	const {ref, branch} = found.source;
	writePins({...readPins(), [found.metadata.name]: {archive: found.archive, ref, branch}});
}

export function forgetGithubInstall(name: string) {
	const pins = readPins();

	if (Object.hasOwn(pins, name)) {
		delete pins[name];
		writePins(pins);
	}
}

/** The packages from GitHub among the dependencies in packages/package.json. */
export function githubInstalls(dependencies: Record<string, string>): GithubInstall[] {
	const pins = readPins();

	return Object.entries(dependencies).flatMap(([name, archive]): GithubInstall[] => {
		const repository = githubSourceOf(archive);

		if (!repository) {
			return [];
		}

		const pin = Object.hasOwn(pins, name) ? pins[name] : undefined;
		const install = {name, archive, repository};

		if (pin?.archive !== archive) {
			return [{...install, follows: null, pinnedTo: null}];
		}

		if (pin.ref !== undefined && !pin.branch) {
			return [{...install, follows: null, pinnedTo: pin.ref}];
		}

		const {owner, repo} = parseGithubSource(repository)!;
		return [{...install, follows: {owner, repo, ref: pin.ref, branch: pin.branch}}];
	});
}

/** For a package that may or may not have been installed with a tag, branch or commit. */
export const unknownPinMessage = (name: string, repository: string) =>
	`${colors.green(name)} was installed before updates from GitHub were supported. ` +
	`Install it again to get them: ${colors.green(`thelounge install ${repository}`)}`;

/** Looks up which packages from GitHub have a newer commit. Never rejects. */
export async function findGithubUpdates(
	dependencies: Record<string, string>
): Promise<GithubUpdates> {
	const result: GithubUpdates = {updates: [], failed: [], unknown: []};

	await Promise.all(
		githubInstalls(dependencies).map(async (install) => {
			const {name, archive, follows} = install;

			if (!follows) {
				if (install.pinnedTo === null) {
					result.unknown.push(install);
				}

				return;
			}

			try {
				const found = await resolveGithubCommit(follows);

				if (found.archive !== archive) {
					result.updates.push({name, found});
				}
			} catch (e) {
				result.failed.push({name, error: e as Error});
			}
		})
	);

	return result;
}

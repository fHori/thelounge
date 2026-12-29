import log from "../log.js";
import colors from "../colors.js";
import Helper from "../helper.js";
import Config from "../config.js";
import Utils from "./utils.js";
import {supportsThisVersion} from "../plugins/packages/compat.js";
import {Command} from "commander";
import packageJsonImport from "package-json";
import fs from "node:fs";
import fspromises from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import {isAllowed, setAllowed, wantsAdvancedApi} from "../plugins/packages/advanced.js";
import {
	parseGithubSource,
	resolveGithubPackage,
	sameSource,
	type GithubPackage,
	type GithubSource,
} from "./githubPackage.js";
import {rememberGithubInstall} from "../plugins/packages/githubPins.js";
import {parseRecommends} from "../plugins/packages/themes.js";
import {maskedLinksAsText} from "../../shared/maskedLinks.js";

interface CustomMetadata {
	name: string;
	version?: string;
	thelounge?: {
		supports?: string;
		api?: unknown;
		recommends?: unknown;
	};
	author?: unknown;
	repository?: unknown;
}

type InstallOptions = {
	json: CustomMetadata;
	version: string;
	humanVersion: string;
	// What the package manager gets, when it isn't name@version
	spec?: string;
	isLocalFile?: boolean;
	github?: GithubPackage;
	// Whether it may run server code, given whether it already could
	allow: (alreadyAllowed: boolean) => boolean | Promise<boolean>;
};

class InstallError extends Error {
	constructor(
		message: string,
		public exitCode: number
	) {
		super(message);
	}
}

const program = new Command("install");
program
	.argument(
		"<package>",
		"package to install: a name on npm, `github:owner/repo[#tag, branch or commit]`, or `file:$path_to_package_dir`"
	)
	.description("Install a theme or a package")
	.option(
		"--allow-server-code",
		"allow the package to run server code (advanced package API) without asking"
	)
	.on("--help", Utils.extraHelp)
	.action(function (packageName: string, options: {allowServerCode?: boolean}) {
		if (!fs.existsSync(Config.getConfigPath())) {
			log.error(`${Config.getConfigPath()} does not exist.`);
			return;
		}

		let github: GithubSource | null;

		try {
			github = parseGithubSource(packageName);
		} catch (e) {
			log.error((e as Error).message);
			process.exit(1);
		}

		log.info("Retrieving information about the package...");

		let readFile: Promise<CustomMetadata>;
		let isLocalFile = false;
		let packageVersion = "latest";
		let spec: string | undefined;
		let fromGithub: GithubPackage | undefined;

		if (github) {
			readFile = resolveGithubPackage(github).then((found) => {
				spec = found.archive;
				fromGithub = found;
				log.info(
					`Found ${colors.green(found.metadata.name)} at ${found.ref} (commit ${found.commit.slice(0, 10)}).`
				);
				return found.metadata;
			});
		} else if (packageName.startsWith("file:")) {
			isLocalFile = true;
			// our yarn invocation sets $HOME to the cachedir, so we must expand ~ now
			// else the path will be invalid when npm expands it.
			packageName = expandTildeInLocalPath(packageName);
			spec = packageName;
			readFile = fspromises
				.readFile(path.join(packageName.substring("file:".length), "package.json"), "utf-8")
				.then((data): CustomMetadata => JSON.parse(data) as CustomMetadata);
		} else {
			// properly split scoped and non-scoped npm packages
			// into their name and version
			const atIndex = packageName.indexOf("@", 1);

			if (atIndex !== -1) {
				packageVersion = packageName.slice(atIndex + 1);
				packageName = packageName.slice(0, atIndex);
			}

			readFile = packageJsonImport(packageName, {
				fullMetadata: true,
				version: packageVersion,
			});
		}

		readFile
			.then((json: CustomMetadata) => {
				const version = json.version || packageVersion;
				const humanVersion = isLocalFile ? packageName : `${json.name} v${version}`;

				return installPackage({
					json,
					version,
					humanVersion,
					spec,
					isLocalFile,
					github: fromGithub,
					allow: (alreadyAllowed) =>
						askToAllow(
							json,
							humanVersion,
							Boolean(options.allowServerCode),
							alreadyAllowed
						),
				});
			})
			.catch((e) => {
				log.error(e instanceof InstallError ? e.message : `${e}`);
				process.exit(e instanceof InstallError ? e.exitCode : 1);
			});
	});

/** Checks that a package can run here and installs it. */
export async function installPackage({
	json,
	version,
	humanVersion,
	spec,
	isLocalFile,
	github,
	allow,
}: InstallOptions) {
	if (!json.thelounge) {
		throw new InstallError(`${colors.red(humanVersion)} does not have The Lounge metadata.`, 1);
	}

	if (
		json.thelounge.supports &&
		!supportsThisVersion(json.thelounge.supports, Helper.getVersionNumber())
	) {
		throw new InstallError(
			`${colors.red(
				humanVersion
			)} does not support The Lounge v${Helper.getVersionNumber()}. Supported version(s): ${
				json.thelounge.supports
			}`,
			2
		);
	}

	const wantsServer = wantsAdvancedApi(json.thelounge);

	if (wantsServer && !json.version) {
		throw new Error(`${json.name} must declare a version to request server code approval.`);
	}

	const alreadyAllowed = keepsApproval(json.name, spec ?? version);
	const allowed = wantsServer ? await allow(alreadyAllowed) : alreadyAllowed;

	log.info(`Installing ${colors.green(humanVersion)}...`);

	// Before it's there: a server starting meanwhile must not run it
	if (!allowed) {
		setAllowed(json.name, null);
	}

	try {
		await Utils.executeYarnCommand("add", "--exact", spec ?? `${json.name}@${version}`);
		log.info(`${colors.green(humanVersion)} has been successfully installed.`);

		if (github) {
			rememberGithubInstall(github);
		}

		if (isLocalFile) {
			// yarn v1 is buggy if a local filepath is used and doesn't update
			// the lockfile properly. We need to run an install in that case
			// even though that's supposed to be done by the add subcommand
			await Utils.executeYarnCommand("install").catch((err) => {
				throw new Error(`Failed to update lockfile after package install ${err}`);
			});
		}

		// Packages that go well with this one (never installed automatically)
		for (const rec of parseRecommends(json.thelounge.recommends)) {
			if (fs.existsSync(Config.getPackageModulePath(rec.name))) {
				continue;
			}

			log.info(
				`${json.name} recommends ${colors.bold(rec.name)}${
					rec.description ? ` (${maskedLinksAsText(rec.description)})` : ""
				}: ${colors.green(rec.install || `thelounge install ${rec.name}`)}`
			);
		}

		if (!wantsServer) {
			return;
		}

		if (allowed) {
			setAllowed(json.name, json.version ?? null);
		}

		log.info(
			allowed
				? `${json.name} may run server code. Restart The Lounge to start it.`
				: `${json.name} won't run server code. Allow it later with: thelounge packages allow ${json.name}`
		);
	} catch (code) {
		throw new Error(
			`Failed to install ${colors.red(humanVersion)}. Exit code: ${String(code)}`
		);
	}
}

/** Whether an installed package may run server code, and is installed again from the same place. */
export function keepsApproval(name: string, spec: string) {
	if (!isAllowed(name)) {
		return false;
	}

	try {
		const {dependencies} = JSON.parse(
			fs.readFileSync(path.join(Config.getPackagesPath(), "package.json"), "utf-8")
		) as {dependencies?: Record<string, string>};

		return (
			Object.hasOwn(dependencies ?? {}, name) &&
			sameSource(dependencies![name], spec, Config.getPackagesPath())
		);
	} catch {
		return false;
	}
}

/** Asks the admin whether a package may run server code (the advanced package API). */
async function askToAllow(
	json: CustomMetadata,
	humanVersion: string,
	preApproved: boolean,
	alreadyAllowed: boolean
) {
	const by =
		typeof json.author === "string" ? json.author : (json.author as {name?: string})?.name;
	const source =
		typeof json.repository === "string"
			? json.repository
			: (json.repository as {url?: string} | undefined)?.url;

	log.warn(
		`${colors.bold(humanVersion)}${by ? ` by ${by}` : ""} wants to run server code with full access to The Lounge.` +
			(source ? ` Source: ${source}` : "")
	);

	if (preApproved) {
		return true;
	}

	if (!process.stdin.isTTY) {
		if (alreadyAllowed) {
			log.info("Not asking (no terminal); it was allowed before and stays allowed.");
			return true;
		}

		log.info("Not asking (no terminal); it won't run server code unless allowed later.");
		return false;
	}

	const rl = readline.createInterface({input: process.stdin, output: process.stdout});
	const answer = await new Promise<string>((resolve) => rl.question("Allow it? [y/N] ", resolve));
	rl.close();
	return /^y(es)?$/i.test(answer.trim());
}

function expandTildeInLocalPath(packageName: string): string {
	const localPath = packageName.substring("file:".length);
	return "file:" + Helper.expandHome(localPath);
}

export default program;

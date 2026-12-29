import log from "../log.js";
import colors from "../colors.js";
import {Command} from "commander";
import Config from "../config.js";
import Utils from "./utils.js";
import fs from "node:fs";
import path from "node:path";
import semver from "semver";
import {resolveGithubPackage} from "./githubPackage.js";
import {installPackage} from "./install.js";
import {
	githubInstalls,
	unknownPinMessage,
	type GithubInstall,
} from "../plugins/packages/githubPins.js";

const program = new Command("upgrade");
program
	.arguments("[packages...]")
	.description("Upgrade installed themes and packages to their latest versions")
	.on("--help", Utils.extraHelp)
	.action(async function (packages: string[]) {
		// Get paths to the location of packages directory
		const packagesConfig = path.join(Config.getPackagesPath(), "package.json");
		const packagesList = JSON.parse(fs.readFileSync(packagesConfig, "utf-8")).dependencies;
		const argsList = ["--latest"];

		const fromGithub = new Map(
			githubInstalls(packagesList).map((install) => [install.name, install])
		);
		const githubUpgrades: GithubInstall[] = [];
		let count = 0;

		// A package from a folder, git or a URL has no newer version in the
		// registry to go to: npm would look up `name@latest` and fail
		const fromRegistry = (name: string) => {
			const spec = String(packagesList[name]);

			if (semver.validRange(spec)) {
				return true;
			}

			const github = fromGithub.get(name);

			if (github?.follows) {
				githubUpgrades.push(github);
				return false;
			}

			if (github) {
				log.info(
					github.pinnedTo === null
						? unknownPinMessage(name, github.repository)
						: `${colors.green(name)} stays at ${github.pinnedTo}, which it was installed with. ` +
								`For the latest release: ${colors.green(`thelounge install ${github.repository}`)}`
				);
				return false;
			}

			log.warn(`${colors.green(name)} was installed from ${spec}, skipping.`);
			return false;
		};

		if (!Object.entries(packagesList).length) {
			log.warn("There are no packages installed.");
			return;
		}

		// If a package names are supplied, check they exist
		if (packages.length) {
			log.info("Upgrading the following packages:");
			new Set(packages).forEach((p) => {
				log.info(`- ${colors.green(p)}`);

				if (!Object.prototype.hasOwnProperty.call(packagesList, p)) {
					log.error(`${colors.green(p)} is not installed.`);
				} else if (fromRegistry(p)) {
					argsList.push(p);
					count++;
				}
			});
		} else {
			log.info("Upgrading all packages...");

			// npm and Yarn 4 need the names; Yarn 1 accepts them too
			for (const name of Object.keys(packagesList)) {
				if (fromRegistry(name)) {
					argsList.push(name);
					count++;
				}
			}
		}

		if (count === 0 && githubUpgrades.length === 0) {
			log.warn("There are not any packages to upgrade.");
			return;
		}

		let failed = false;

		if (count > 0) {
			try {
				await Utils.executeYarnCommand("upgrade", ...argsList);
				log.info("Package(s) have been successfully upgraded.");
			} catch (code) {
				log.error(`Failed to upgrade package(s). Exit code ${String(code)}`);
				failed = true;
			}
		}

		// One after another: they all change packages/package.json
		for (const install of githubUpgrades) {
			try {
				await upgradeFromGithub(install);
			} catch (e) {
				log.error(`Failed to upgrade ${colors.red(install.name)}: ${(e as Error).message}`);
				failed = true;
			}
		}

		if (failed) {
			process.exit(1);
		}
	});

async function upgradeFromGithub({name, archive, repository, follows}: GithubInstall) {
	if (!follows) {
		return;
	}

	const found = await resolveGithubPackage(follows);

	if (found.archive === archive) {
		log.info(`${colors.green(name)} is up to date.`);
		return;
	}

	const json = found.metadata;

	if (json.name !== name) {
		throw new Error(
			`it is now called ${json.name}. Uninstall ${name}, then run: thelounge install ${repository}`
		);
	}

	const version = json.version ?? found.commit.slice(0, 10);

	await installPackage({
		json,
		version,
		humanVersion: `${name} v${version}`,
		spec: found.archive,
		github: found,
		// As for packages from npm, an upgrade keeps the answer given before
		allow: (alreadyAllowed) => alreadyAllowed,
	});
}

export default program;

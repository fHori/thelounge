import log from "../log.js";
import colors from "../colors.js";
import {Command} from "commander";
import Config from "../config.js";
import Utils from "./utils.js";
import fs from "node:fs";
import path from "node:path";
import semver from "semver";
import {githubSourceOf} from "./githubPackage.js";

const program = new Command("upgrade");
program
	.arguments("[packages...]")
	.description("Upgrade installed themes and packages to their latest versions")
	.on("--help", Utils.extraHelp)
	.action(function (packages) {
		// Get paths to the location of packages directory
		const packagesConfig = path.join(Config.getPackagesPath(), "package.json");
		const packagesList = JSON.parse(fs.readFileSync(packagesConfig, "utf-8")).dependencies;
		const argsList = ["upgrade", "--latest"];

		let count = 0;

		// A package from a folder, git or a URL has no newer version in the
		// registry to go to: npm would look up `name@latest` and fail
		const fromRegistry = (name: string) => {
			const spec = String(packagesList[name]);

			if (semver.validRange(spec)) {
				return true;
			}

			const github = githubSourceOf(spec);

			if (github) {
				log.info(
					`${colors.green(name)} comes from GitHub. For its latest release: ${colors.green(
						`thelounge install ${github}`
					)}`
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
			packages.forEach((p) => {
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

		if (count === 0) {
			log.warn("There are not any packages to upgrade.");
			return;
		}

		const command = argsList.shift();
		const params = argsList;

		if (!command) {
			return;
		}

		return Utils.executeYarnCommand(command, ...params)
			.then(() => {
				log.info("Package(s) have been successfully upgraded.");
			})
			.catch((code) => {
				log.error(`Failed to upgrade package(s). Exit code ${String(code)}`);
				process.exit(1);
			});
	});

export default program;

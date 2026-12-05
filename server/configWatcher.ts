import fs from "node:fs";
import path from "node:path";
import _ from "lodash";

import log from "./log.js";
import Config, {type ReloadResult} from "./config.js";

/**
 * Reloads config.js when it changes on disk, and on SIGHUP. The folder is
 * watched rather than the file, since editors often save by writing a new
 * file and renaming it over the old one.
 *
 * Returns a function that stops watching.
 */
export function watchConfig(onReload: (result: ReloadResult) => void, delay = 500) {
	const configPath = Config.getConfigPath();
	const fileName = path.basename(configPath);

	const reload = () => {
		void Config.reload()
			.then(onReload)
			.catch((err: unknown) => log.error(`Could not reload the config: ${String(err)}`));
	};

	const changed = _.debounce(() => {
		// Part way through a save the file may be gone for a moment
		if (!fs.existsSync(configPath)) {
			return;
		}

		reload();
	}, delay);

	let watcher: fs.FSWatcher | null = null;

	try {
		watcher = fs.watch(Config.getHomePath(), {persistent: false}, (_event, file) => {
			// Some platforms do not report the file name
			if (file === null || file === fileName) {
				changed();
			}
		});
		watcher.on("error", (err) => log.error(`Stopped watching ${configPath}: ${String(err)}`));
	} catch (err) {
		log.warn(`Could not watch ${configPath} for changes: ${String(err)}`);
	}

	const onSignal = () => {
		log.info("Received SIGHUP, reloading the config.");
		reload();
	};

	if (process.platform !== "win32") {
		process.on("SIGHUP", onSignal);
	}

	return () => {
		changed.cancel();
		watcher?.close();
		process.off("SIGHUP", onSignal);
	};
}

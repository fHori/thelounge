import path from "node:path";
import fs, {Stats} from "node:fs";
import os from "node:os";
import _ from "lodash";
import colors from "./colors.js";
import {SearchOptions} from "ldapts";
import {pathToFileURL} from "node:url";
import type {ConnectionOptions as TlsConnectionOptions} from "node:tls";

import log from "./log.js";
import Helper from "./helper.js";
import Utils from "./command-line/utils.js";
import Network from "./models/network.js";
import {
	type LegacyTorrentSite,
	type TrackerConfig,
	type TrackerInfo,
} from "../shared/types/network.js";
import {isUsableProfileUrl, trackerNickPlaceholder} from "../shared/trackers.js";

export type WebIRC = {
	[key: string]: unknown;
};

type Https = {
	enable: boolean;
	key: string;
	certificate: string;
	ca: string;
};

type FileUpload = {
	enable: boolean;
	maxFileSize: number;
	baseUrl?: string;
};

export type Defaults = Pick<
	Network,
	| "name"
	| "host"
	| "port"
	| "password"
	| "tls"
	| "rejectUnauthorized"
	| "nick"
	| "username"
	| "realname"
	| "leaveMessage"
	| "sasl"
	| "saslAccount"
	| "saslPassword"
> & {
	join: string;
};

type Identd = {
	enable: boolean;
	port: number;
};

type SearchDN = {
	rootDN: string;
	rootPassword: string;
	filter: string;
	base: string;
	scope: SearchOptions["scope"];
};

type Ldap = {
	enable: boolean;
	url: string;
	tlsOptions: TlsConnectionOptions;
	primaryKey: string;
	searchDN: SearchDN;
	baseDN?: string;
};

export type {Gifs} from "../shared/types/gifs.js";
import type {Gifs} from "../shared/types/gifs.js";

type Debug = {
	logs: boolean;
	ircFramework: boolean;
	raw: boolean;
};

type StoragePolicy = {
	enabled: boolean;
	maxAgeDays: number;
	deletionPolicy: "statusOnly" | "everything";
};

type MassEventDetection = {
	enable: boolean;
	threshold: number;
	windowMs: number;
	cooldownMs: number;
	maxDurationMs: number;
	refreshNamesAfter: boolean;
};

export type ConfigType = {
	public: boolean;
	host: string | undefined;
	port: number;
	bind: string | undefined;
	reverseProxy: boolean;
	loginThrottle: LoginThrottleOptions;
	passwordSignIn: boolean;
	passkeys: PasskeyConfig;
	oidc: OidcConfig;
	maxHistory: number;
	https: Https;
	theme: string;
	prefetch: boolean;
	disableMediaPreview: boolean;
	prefetchStorage: boolean;
	prefetchMaxImageSize: number;
	prefetchMaxSearchSize: number;
	prefetchTimeout: number;
	youtubeEmbed: boolean;
	fileUpload: FileUpload;
	allowFileUploadBackendSelection: boolean;
	maskFileHost: boolean;
	transports: ("polling" | "websocket")[];
	leaveMessage: string;
	defaults: Defaults;
	lockNetwork: boolean;
	messageStorage: string[];
	storagePolicy: StoragePolicy;
	massEventDetection: MassEventDetection;
	useHexIp: boolean;
	webirc?: WebIRC;
	trackers: Record<string, TrackerConfig | null> | null;
	gifs: Gifs;
	identd: Identd;
	oidentd?: string;
	ldap: Ldap;
	debug: Debug;
	themeColor: string;
};

import defaultConfig from "../defaults/config.js";
import type {LoginThrottleOptions} from "./login-throttle.js";
import type {PasskeyConfig} from "./passkeys.js";
import type {OidcConfig} from "./oidc.js";

class Config {
	values = {..._.cloneDeep(defaultConfig), themeColor: ""} as unknown as ConfigType;
	#homePath = "";

	/**
	 * The trackers whose users chat on an IRC server host (case-insensitive),
	 * in the shape the client gets them. Disabled and incomplete entries are
	 * skipped, and a profile address that can't be used is left out.
	 *
	 * `serverName` is the name the server gave when we connected (the source
	 * of its welcome). A bouncer passes on the name of the IRC server behind
	 * it, which is the only way to tell that server through the bouncer.
	 * Soju gives its own name instead, so `extraHosts` takes the upstream host
	 * the bouncer lists for the network.
	 */
	getTrackersForHost(
		host: string | undefined,
		serverName?: string,
		...extraHosts: (string | undefined)[]
	): TrackerInfo[] | undefined {
		const trackers = this.values.trackers;
		const wanted = [host, serverName, ...extraHosts]
			.filter((name): name is string => typeof name === "string" && name !== "")
			.map((name) => name.toLowerCase());

		if (wanted.length === 0 || !_.isPlainObject(trackers)) {
			return undefined;
		}

		const result: TrackerInfo[] = [];

		for (const [id, tracker] of Object.entries(trackers!)) {
			if (
				!_.isPlainObject(tracker) ||
				tracker!.disabled ||
				typeof tracker!.network !== "string" ||
				!wanted.includes(tracker!.network.toLowerCase())
			) {
				continue;
			}

			const info: TrackerInfo = {
				id,
				name: typeof tracker!.name === "string" ? tracker!.name : id,
			};

			if (Array.isArray(tracker!.channels) && tracker!.channels.length > 0) {
				info.channels = tracker!.channels.filter((c) => typeof c === "string");
			}

			if (isUsableProfileUrl(tracker!.profileUrl)) {
				info.profileUrl = tracker!.profileUrl;

				if (typeof tracker!.userHost === "string" && tracker!.userHost) {
					info.userHost = tracker!.userHost;
				}
			}

			result.push(info);
		}

		return result.length > 0 ? result : undefined;
	}

	getHomePath() {
		return this.#homePath;
	}

	getConfigPath() {
		return path.join(this.#homePath, "config.js");
	}

	getUserLogsPath() {
		return path.join(this.#homePath, "logs");
	}

	getStoragePath() {
		return path.join(this.#homePath, "storage");
	}

	getFileUploadPath() {
		return path.join(this.#homePath, "uploads");
	}

	getUsersPath() {
		return path.join(this.#homePath, "users");
	}

	getUserConfigPath(name: string) {
		return path.join(this.getUsersPath(), `${name}.json`);
	}

	getClientCertificatesPath() {
		return path.join(this.#homePath, "certificates");
	}

	getPackagesPath() {
		return path.join(this.#homePath, "packages");
	}

	getPackageModulePath(packageName: string) {
		return path.join(this.getPackagesPath(), "node_modules", packageName);
	}

	getDefaultNick() {
		if (!this.values.defaults.nick) {
			return "thelounge";
		}

		return this.values.defaults.nick.replace(/%/g, () =>
			Math.floor(Math.random() * 10).toString()
		);
	}

	merge(newConfig: ConfigType) {
		this._merge_config_objects(this.values, this._convert_legacy_trackers(newConfig));
	}

	/**
	 * Configs written before `trackers` existed list them in `torrentSites`.
	 * Such a list replaced the defaults, and still does: it is turned into
	 * `trackers` entries that take the place of the built-in ones. Anything
	 * the config sets in `trackers` itself is then merged on top.
	 */
	_convert_legacy_trackers(newConfig: ConfigType): ConfigType {
		const legacy = newConfig as ConfigType & {
			torrentSites?: LegacyTorrentSite[] | null;
			defaultTorrentSiteInfo?: {profileUrl?: string};
		};

		// No config at all when The Lounge is started without `-c` options
		if (!legacy || (!("torrentSites" in legacy) && !("defaultTorrentSiteInfo" in legacy))) {
			return newConfig;
		}

		const {torrentSites, defaultTorrentSiteInfo, ...rest} = legacy;
		const config = rest;

		if (torrentSites === undefined) {
			// Only the default profile path was set, which the built-in
			// entries no longer take
			log.warn(
				`"${colors.bold("defaultTorrentSiteInfo")}" is no longer used, set "profileUrl" on entries in "${colors.bold("trackers")}" instead.`
			);
			return config;
		}

		log.warn(
			`"${colors.bold("torrentSites")}" is now "${colors.bold("trackers")}", see the default config for its format. Your list is still used, for now.`
		);

		if (!Array.isArray(torrentSites)) {
			this.values.trackers = null;
			return config;
		}

		let defaultPath = defaultTorrentSiteInfo?.profileUrl;

		if (typeof defaultPath !== "string") {
			defaultPath = "/users/";
		}

		const converted: Record<string, TrackerConfig | null> = {};

		for (const site of torrentSites) {
			if (!site || typeof site.abbreviation !== "string" || typeof site.host !== "string") {
				continue;
			}

			const tracker: TrackerConfig = {name: site.name, network: site.host};

			if (Array.isArray(site.channels)) {
				tracker.channels = site.channels;
			}

			if (site.disabled) {
				tracker.disabled = true;
			}

			if (site.profileLink !== false && typeof site.domain === "string") {
				let profilePath = site.profileUrl ?? defaultPath;

				if (!profilePath.startsWith("/")) {
					profilePath = "/" + profilePath;
				}

				tracker.profileUrl = `https://${site.domain}${profilePath}${trackerNickPlaceholder}`;
			}

			converted[site.abbreviation] = tracker;
		}

		this.values.trackers = converted;

		return config;
	}

	_merge_config_objects(oldConfig: ConfigType, newConfig: ConfigType) {
		// semi exposed function so that we can test it
		// it mutates the oldConfig, but returns it as a convenience for testing

		for (const key in newConfig) {
			if (!Object.prototype.hasOwnProperty.call(oldConfig, key)) {
				log.warn(`Unknown key "${colors.bold(key)}", please verify your config.`);
			}
		}

		return _.mergeWith(oldConfig, newConfig, (objValue, srcValue, key) => {
			// Do not override config variables if the type is incorrect (e.g. object changed into a string)
			if (
				typeof objValue !== "undefined" &&
				objValue !== null &&
				typeof objValue !== typeof srcValue
			) {
				log.warn(`Incorrect type for "${colors.bold(key)}", please verify your config.`);

				// eslint-disable-next-line @typescript-eslint/no-unsafe-return
				return objValue;
			}

			// For arrays, simply override the value with user provided one.
			if (_.isArray(objValue)) {
				// eslint-disable-next-line @typescript-eslint/no-unsafe-return
				return srcValue;
			}
		});
	}

	async setHome(newPath: string) {
		this.#homePath = Helper.expandHome(newPath);

		// Reload config from new home location
		const configPath = this.getConfigPath();

		if (fs.existsSync(configPath)) {
			try {
				const configUrl = pathToFileURL(configPath).href;
				const userConfigModule = await import(configUrl);
				const userConfig = userConfigModule.default || userConfigModule;

				if (_.isEmpty(userConfig)) {
					log.warn(
						`The file located at ${colors.green(
							configPath
						)} does not appear to expose anything.`
					);
					log.warn(
						`Make sure it is non-empty and the configuration is exported using ${colors.bold(
							"export default { ... }"
						)}.`
					);
					log.warn("Using default configuration...");
				}

				this.merge(userConfig);
			} catch (error) {
				log.error(`Failed to load config from ${configPath}:`, String(error));
				log.warn("Using default configuration...");
			}
		}

		// Hostnames are case-insensitive. Network.validate() lowercases the host of
		// every incoming/persisted network, so normalize the configured default to
		// the same canonical form once here at load. This keeps the lockNetwork
		// allow-list comparison in Network.validate() correct no matter what casing
		// an admin used for defaults.host in config.js (see #4733).
		if (this.values.defaults.host) {
			this.values.defaults.host = this.values.defaults.host.toLowerCase();
		}

		if (this.values.fileUpload.baseUrl) {
			try {
				new URL("test/file.png", this.values.fileUpload.baseUrl);
			} catch (e: unknown) {
				this.values.fileUpload.baseUrl = undefined;

				log.warn(
					`The ${colors.bold("fileUpload.baseUrl")} you specified is invalid: ${String(
						e
					)}`
				);
			}
		}

		const manifestPath = Utils.getFileFromRelativeToRoot("public", "thelounge.webmanifest");
		const manifestExists = fs.existsSync(manifestPath);

		if (!manifestExists && process.env.NODE_ENV !== "test") {
			log.error(
				`The client application was not built. Run ${colors.bold(
					"NODE_ENV=production yarn build"
				)} to resolve this.`
			);
			process.exit(1);
		}

		if (manifestExists) {
			const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
			this.values.themeColor = manifest.theme_color;
		}

		// log dir probably shouldn't be world accessible.
		// Create it with the desired permission bits if it doesn't exist yet.
		let logsStat: Stats | undefined = undefined;

		const userLogsPath = this.getUserLogsPath();

		try {
			logsStat = fs.statSync(userLogsPath);
		} catch {
			// ignored on purpose, node v14.17.0 will give us {throwIfNoEntry: false}
		}

		if (!logsStat) {
			try {
				fs.mkdirSync(userLogsPath, {recursive: true, mode: 0o750});
			} catch (e: unknown) {
				log.error("Unable to create logs directory", String(e));
			}
		} else if (logsStat && logsStat.mode & 0o001) {
			log.warn(
				userLogsPath,
				"is world readable.",
				"The log files may be exposed. Please fix the permissions."
			);

			if (os.platform() !== "win32") {
				log.warn(`run \`chmod o-x "${userLogsPath}"\` to correct it.`);
			}
		}
	}
}

export default new Config();

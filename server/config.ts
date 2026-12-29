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
	prefetchAllowPrivateIPs: boolean;
	prefetchBlocklist?: {domains?: string[] | string; nicks?: string[] | string};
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
	searchIndex: boolean;
	massEventDetection: MassEventDetection;
	useHexIp: boolean;
	webirc?: WebIRC;
	trackers: Record<string, TrackerConfig | null> | null;
	// Settings of packages, by package name (see each package's documentation)
	packageConfig: Record<string, Record<string, unknown>>;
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

// A config.js may import the defaults and change them in place. Keep a copy
// taken before any config is loaded, so a reload starts from the real defaults.
const pristineDefaults = _.cloneDeep(defaultConfig);

/**
 * Settings that only take effect at startup. A reload that changes one of
 * these keeps the running value and logs that a restart is needed. A dotted
 * path names one key of an object setting; the other keys of that object
 * still apply live.
 */
export const restartOnlySettings = [
	"public",
	"host",
	"port",
	"bind",
	"reverseProxy",
	"https",
	"transports",
	"lockNetwork",
	"messageStorage",
	"fileUpload.enable",
	"identd",
	"oidentd",
	"ldap",
] as const;

// A config.js imported again has new function objects (for example in
// `webirc`), so compare functions by their source
function sameSetting(a: unknown, b: unknown) {
	return _.isEqualWith(a, b, (x, y) =>
		typeof x === "function" && typeof y === "function"
			? x.toString() === y.toString()
			: undefined
	);
}

export type ReloadResult =
	{ok: true; changed: string[]; needsRestart: string[]} | {ok: false; error: string};

class Config {
	values = {..._.cloneDeep(defaultConfig), themeColor: ""} as unknown as ConfigType;
	#homePath = "";
	#overrides: Record<string, unknown> = {};
	#manifestThemeColor = "";
	#reloading: Promise<ReloadResult> | null = null;
	#imports = 0;
	#themeExists: ((name: string) => boolean) | null = null;

	/** Changes on every reload that applies something, see `configuration` */
	generation = Date.now();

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
		this._merge_config_objects(
			this.values,
			this._convert_legacy_trackers(newConfig, this.values)
		);
	}

	/**
	 * Merges the `-c key=value` options given on the command line. They are
	 * kept so a reload of config.js applies them again on top.
	 */
	mergeOverrides(overrides: Record<string, unknown> | undefined) {
		if (!overrides) {
			return;
		}

		this.#overrides = _.merge(this.#overrides, overrides);
		this.merge(overrides as unknown as ConfigType);
	}

	/** Lets a reload check `theme` against the installed themes */
	setThemeCheck(check: (name: string) => boolean) {
		this.#themeExists = check;
	}

	/** The theme colour of the default theme, from the web manifest */
	getManifestThemeColor() {
		return this.#manifestThemeColor;
	}

	/**
	 * Configs written before `trackers` existed list them in `torrentSites`.
	 * Such a list replaced the defaults, and still does: it is turned into
	 * `trackers` entries that take the place of the built-in ones. Anything
	 * the config sets in `trackers` itself is then merged on top.
	 */
	_convert_legacy_trackers(newConfig: ConfigType, target: ConfigType): ConfigType {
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
			target.trackers = null;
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

		target.trackers = converted;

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

	async _import_user_config(configPath: string, fresh: boolean): Promise<ConfigType> {
		const configUrl = new URL(pathToFileURL(configPath).href);

		// Node caches ES modules by URL, so a changed query string is the
		// only way to import the file again
		if (fresh) {
			configUrl.searchParams.set("reload", String(++this.#imports));
		}

		const userConfigModule = await import(configUrl.href);
		return (userConfigModule.default || userConfigModule) as ConfigType;
	}

	_normalize(values: ConfigType) {
		// Hostnames are case-insensitive. Network.validate() lowercases the host of
		// every incoming/persisted network, so normalize the configured default to
		// the same canonical form once here at load. This keeps the lockNetwork
		// allow-list comparison in Network.validate() correct no matter what casing
		// an admin used for defaults.host in config.js (see #4733).
		if (values.defaults.host) {
			values.defaults.host = values.defaults.host.toLowerCase();
		}

		if (values.fileUpload.baseUrl) {
			try {
				new URL("test/file.png", values.fileUpload.baseUrl);
			} catch (e: unknown) {
				values.fileUpload.baseUrl = undefined;

				log.warn(
					`The ${colors.bold("fileUpload.baseUrl")} you specified is invalid: ${String(
						e
					)}`
				);
			}
		}
	}

	/**
	 * Settings that can't be used as they are. Startup tolerates some of
	 * these and fails later, a reload refuses them and keeps the running config.
	 */
	_validate(values: ConfigType): string[] {
		const errors: string[] = [];
		const policy = values.storagePolicy;

		if (
			policy?.enabled &&
			policy.deletionPolicy !== "statusOnly" &&
			policy.deletionPolicy !== "everything"
		) {
			errors.push(
				`storagePolicy.deletionPolicy must be "statusOnly" or "everything", got "${String(policy.deletionPolicy)}"`
			);
		}

		if (typeof values.maxHistory !== "number" || Number.isNaN(values.maxHistory)) {
			errors.push("maxHistory must be a number");
		}

		return errors;
	}

	/**
	 * Reads config.js again and applies what can change while running. The
	 * file is merged over the defaults and the command line options the same
	 * way as at startup. If it can't be loaded or is invalid, the running
	 * config is kept. Changed settings that only take effect at startup are
	 * kept at their running value and reported in `needsRestart`.
	 */
	reload(): Promise<ReloadResult> {
		// Run one reload at a time, and let callers in the meantime share it
		this.#reloading ??= this._reload().finally(() => {
			this.#reloading = null;
		});

		return this.#reloading;
	}

	async _reload(): Promise<ReloadResult> {
		const configPath = this.getConfigPath();

		const fail = (error: string): ReloadResult => {
			log.error(`Config not reloaded, keeping the running config. ${error}`);
			return {ok: false, error};
		};

		let userConfig: ConfigType;

		try {
			userConfig = await this._import_user_config(configPath, true);
		} catch (error) {
			return fail(`Failed to load ${configPath}: ${String(error)}`);
		}

		if (!_.isPlainObject(userConfig) || _.isEmpty(userConfig)) {
			return fail(
				`${configPath} does not export anything, use ${colors.bold("export default { ... }")}.`
			);
		}

		const next = {
			..._.cloneDeep(pristineDefaults),
			themeColor: this.values.themeColor,
		} as unknown as ConfigType;

		this._merge_config_objects(next, this._convert_legacy_trackers(userConfig, next));

		if (!_.isEmpty(this.#overrides)) {
			this._merge_config_objects(next, _.cloneDeep(this.#overrides) as unknown as ConfigType);
		}

		this._normalize(next);

		const errors = this._validate(next);

		if (errors.length > 0) {
			return fail(errors.join("; "));
		}

		if (
			next.theme !== this.values.theme &&
			this.#themeExists &&
			!this.#themeExists(next.theme)
		) {
			log.warn(
				`The specified default theme "${colors.red(
					next.theme
				)}" does not exist, keeping "${this.values.theme}".`
			);
			next.theme = this.values.theme;
		}

		const needsRestart: string[] = [];

		for (const setting of restartOnlySettings) {
			const current: unknown = _.get(this.values, setting);

			if (!sameSetting(current, _.get(next, setting))) {
				needsRestart.push(setting);
			}

			_.set(next, setting, _.cloneDeep(current));
		}

		const changed: string[] = [];
		const keys = _.union(Object.keys(this.values), Object.keys(next)) as (keyof ConfigType)[];

		for (const key of keys) {
			if (key === "themeColor" || sameSetting(this.values[key], next[key])) {
				continue;
			}

			changed.push(key);
			(this.values as Record<string, unknown>)[key] = next[key];
		}

		if (needsRestart.length > 0) {
			log.warn(
				`Changed in config.js but only applied after a restart: ${needsRestart
					.map((name) => colors.bold(name))
					.join(", ")}`
			);
		}

		if (changed.length > 0) {
			this.generation = Math.max(Date.now(), this.generation + 1);
			log.info(
				`Config reloaded, applied: ${changed.map((name) => colors.bold(name)).join(", ")}`
			);
		} else if (needsRestart.length === 0) {
			log.info("Config reloaded, nothing changed.");
		}

		return {ok: true, changed, needsRestart};
	}

	async setHome(newPath: string) {
		this.#homePath = Helper.expandHome(newPath);

		// Reload config from new home location
		const configPath = this.getConfigPath();

		if (fs.existsSync(configPath)) {
			try {
				const userConfig = await this._import_user_config(configPath, false);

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
				// Starting with the defaults instead would silently drop auth,
				// bind and public settings
				throw new Error(`Failed to load config from ${configPath}: ${String(error)}`);
			}
		}

		this._normalize(this.values);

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
			this.#manifestThemeColor = manifest.theme_color;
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

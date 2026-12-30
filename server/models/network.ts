import _ from "lodash";
import crypto from "crypto";
import IrcFramework, {Client as IRCClient} from "irc-framework";
import Chan, {ChanConfig, Channel} from "./chan.js";
import Msg from "./msg.js";
import Prefix from "./prefix.js";
import Helper, {Hostmask} from "../helper.js";
import Config, {WebIRC} from "../config.js";
import STSPolicies from "../plugins/sts.js";
import TypingRefusals from "../plugins/typingRefusals.js";
import {compileHighlightRegex} from "../highlights.js";
import {
	compileNickMatcher,
	type NickMatcher,
	previewBlockMaxLength,
} from "../../shared/previewBlocklist.js";
import ClientCertificate, {ClientCertificateType} from "../plugins/clientCertificate.js";
import Client from "../client.js";
import {MessageType} from "../../shared/types/msg.js";
import {ChanType} from "../../shared/types/chan.js";
import {SharedNetwork, ServerSoftware} from "../../shared/types/network.js";
import {bouncerNetworkName, trackerNetworkKey} from "../plugins/trackerNetworks.js";
import {READ_MARKER_CAP} from "../plugins/readMarker.js";
import {CHATHISTORY_CAPS, preferChathistory} from "../plugins/chathistory.js";
import {filterMetadataCaps, METADATA_CAPS, metadataEnabled} from "../plugins/metadata.js";
import {BOUNCER_NETWORKS_CAP} from "../plugins/bouncerAttrs.js";
import {EVENT_PLAYBACK_CAP} from "../plugins/eventPlayback.js";
import {experimentalCapsOff} from "../../shared/experimental.js";
import {installBouncerBindHook} from "../plugins/irc-events/bouncer.js";
import {containIrcErrors} from "../plugins/ircErrors.js";

type NetworkIrcOptions = {
	host: string;
	port: number;
	password: string;
	nick: string;
	username: string;
	gecos: string;
	tls: boolean;
	rejectUnauthorized: boolean;
	webirc: WebIRC | null;
	client_certificate: ClientCertificateType | null;
	socks?: {
		host: string;
		port: number;
		user: string;
		pass: string;
	};
	sasl_mechanism?: string;
	account?:
		| {
				account: string;
				password: string;
		  }
		| Record<string, never>;
};

type NetworkStatus = {
	connected: boolean;
	secure: boolean;
};

export type IgnoreListItem = Hostmask & {
	when: number;
};

type IgnoreList = IgnoreListItem[];

type NonNullableIRCWithOptions = NonNullable<IRCClient & {options: NetworkIrcOptions}>;

export type NetworkWithIrcFramework = Network & {
	irc: NonNullable<Network["irc"]> & {
		options: NonNullableIRCWithOptions;
	};
};

export type NetworkConfig = {
	nick: string;
	name: string;
	host: string;
	port: number;
	tls: boolean;
	userDisconnected: boolean;
	rejectUnauthorized: boolean;
	password: string;
	awayMessage: string;
	commands: string[];
	username: string;
	realname: string;
	leaveMessage: string;
	sasl: string;
	saslAccount: string;
	saslPassword: string;
	channels: ChanConfig[];
	uuid: string;
	proxyHost: string;
	proxyPort: number;
	proxyUsername: string;
	proxyPassword: string;
	proxyEnabled: boolean;
	highlightRegex?: string;
	previewBlockChannels?: string;
	previewBlockDomains?: string;
	previewBlockNicks?: string;
	ignoreList: IgnoreListItem[];
	bouncerUuid?: string;
	bouncerNetId?: string;
	bouncerUpstreamHost?: string;
	bouncerUnlisted?: boolean;
};

// Form data coming from network create/edit forms
// All fields are optional as forms may not submit all fields
export type NetworkFormData = {
	uuid?: string;
	name?: string;
	host?: string;
	port?: string | number;
	tls?: boolean;
	userDisconnected?: boolean;
	rejectUnauthorized?: boolean;
	password?: string;
	nick?: string;
	username?: string;
	realname?: string;
	leaveMessage?: string;
	highlights?: string;
	highlightExceptions?: string;
	ignoreGlobalHighlights?: boolean | string;
	highlightIgnoreNicks?: string;
	previewBlockChannels?: string;
	previewBlockDomains?: string;
	previewBlockNicks?: string;
	sasl?: string;
	saslAccount?: string;
	saslPassword?: string;
	commands?: string[] | string;
	channels?: ChanConfig[];
	ignoreList?: IgnoreListItem[];
	proxyEnabled?: boolean;
	proxyHost?: string;
	proxyPort?: string | number;
	proxyUsername?: string;
	proxyPassword?: string;
	join?: string; // backwards compatibility
	bouncerUuid?: string;
	bouncerNetId?: string;
	bouncerUpstreamHost?: string;
	bouncerUnlisted?: boolean;
};

class Network {
	nick!: string;
	name!: string;
	host!: string;
	port!: number;
	tls!: boolean;
	// The user disconnected it, until they connect it again
	userDisconnected!: boolean;
	rejectUnauthorized!: boolean;
	password!: string;
	awayMessage!: string;
	commands!: string[];
	username!: string;
	realname!: string;
	leaveMessage!: string;
	// Comma separated custom highlights that only apply to this network,
	// on top of the user's global ones
	highlights!: string;
	highlightExceptions!: string;
	// Skip the user's global custom highlights here (global exceptions still apply)
	ignoreGlobalHighlights!: boolean;
	// Nicks whose messages never highlight here, comma separated, * and ? wildcards
	highlightIgnoreNicks!: string;
	// Links that get no preview on this network, on top of the user's and
	// the admin's lists: comma separated channels, domains and nicks
	previewBlockChannels!: string;
	previewBlockDomains!: string;
	previewBlockNicks!: string;
	sasl!: string;
	saslAccount!: string;
	saslPassword!: string;
	channels!: Chan[];
	uuid!: string;
	proxyHost!: string;
	proxyPort!: number;
	proxyUsername!: string;
	proxyPassword!: string;
	proxyEnabled!: boolean;
	highlightRegex?: RegExp;
	// Compiled from highlights and highlightExceptions, never saved
	customHighlightRegex!: RegExp | null;
	customHighlightExceptionRegex!: RegExp | null;
	// Compiled from highlightIgnoreNicks, null when empty, never saved
	highlightIgnoreMatcher!: NickMatcher | null;

	irc?: IrcFramework.Client & {
		options?: NetworkIrcOptions;
	};

	chanCache!: Chan[];
	ignoreList!: IgnoreList;
	keepNick!: string | null;

	status!: NetworkStatus;

	serverOptions!: {
		CHANTYPES: string[];
		PREFIX: Prefix;
		NETWORK: string;
		supportsReply: boolean;
		supportsTyping: boolean;
		supportsAwayNotify: boolean;
		MONITOR: number | null;
		software: ServerSoftware;
		availableCaps: string[];
	};

	monitorList!: string[];
	toBeMonitored!: string[];
	typingObserved!: boolean;
	// Nicks the server refuses typing notices for, on this connection
	typingRefusals!: TypingRefusals;

	// TODO: this is only available on export
	hasSTSPolicy!: boolean;

	bouncerUuid?: string;
	bouncerNetId?: string;
	// The IRC server the bouncer connects to for this network (its `host`
	// attribute), lowercased. host and the 001 server name are the bouncer's.
	bouncerUpstreamHost?: string;
	// The bouncer stopped listing it. Kept apart from userDisconnected, so it
	// goes back to what the user wanted once it is listed again
	bouncerUnlisted?: boolean;
	bouncerDetected = false;
	bouncerBindInstalled = false;

	constructor(attr?: Partial<Network>) {
		_.defaults(this, attr, {
			name: "",
			nick: "",
			host: "",
			port: 6667,
			tls: false,
			userDisconnected: false,
			rejectUnauthorized: false,
			password: "",
			awayMessage: "",
			commands: [],
			username: "",
			realname: "",
			leaveMessage: "",
			highlights: "",
			highlightExceptions: "",
			ignoreGlobalHighlights: false,
			highlightIgnoreNicks: "",
			previewBlockChannels: "",
			previewBlockDomains: "",
			previewBlockNicks: "",
			sasl: "",
			saslAccount: "",
			saslPassword: "",
			channels: [],
			irc: null,
			serverOptions: {
				CHANTYPES: ["#", "&"],
				PREFIX: new Prefix([
					{symbol: "!", mode: "Y"},
					{symbol: "@", mode: "o"},
					{symbol: "%", mode: "h"},
					{symbol: "+", mode: "v"},
				]),
				NETWORK: "",
				supportsReply: false,
				supportsTyping: false,
				supportsAwayNotify: false,
				MONITOR: null,
				software: {bouncer: null, server: null},
				availableCaps: [],
			},

			proxyHost: "",
			proxyPort: 1080,
			proxyUsername: "",
			proxyPassword: "",
			proxyEnabled: false,

			chanCache: [],
			ignoreList: [],
			keepNick: null,
			monitorList: [],
			toBeMonitored: [],
			typingObserved: false,
			typingRefusals: new TypingRefusals(),
			customHighlightRegex: null,
			customHighlightExceptionRegex: null,
			highlightIgnoreMatcher: null,
		});

		if (!this.uuid) {
			this.uuid = crypto.randomUUID();
		}

		if (!this.name) {
			this.name = this.host;
		}

		this.channels.unshift(
			new Chan({
				name: this.name,
				type: ChanType.LOBBY,
				// The lobby only starts as muted if every channel (unless it's special) is muted.
				// This is A) easier to implement and B) stops some confusion on startup.
				muted:
					this.channels.length >= 1 &&
					this.channels.every((chan) => chan.muted || chan.type === ChanType.SPECIAL),
			})
		);
	}

	validate(this: Network, client: Client) {
		// Remove !, :, @ and whitespace characters from nicknames and usernames
		const cleanNick = (str: string) => str.replace(/[\x00\s:!@]/g, "_").substring(0, 100);

		// Remove new lines and limit length; anything but a string (from a
		// malformed request) becomes empty
		const cleanString = (str: unknown) =>
			typeof str === "string" ? str.replace(/[\x00\r\n]/g, "").substring(0, 300) : "";

		// Highlight lists get more room than other fields
		const cleanHighlights = (str: unknown) =>
			typeof str === "string" ? str.replace(/[\x00\r\n]/g, " ").substring(0, 2000) : "";

		const cleanBlockList = (str: unknown) =>
			typeof str === "string"
				? str.replace(/[\x00\r\n]/g, " ").substring(0, previewBlockMaxLength)
				: "";

		this.setNick(cleanNick(String(this.nick || Config.getDefaultNick())));

		if (!this.username) {
			// If username is empty, make one from the provided nick
			this.username = this.nick.replace(/[^a-zA-Z0-9]/g, "");
		}

		this.username = cleanString(this.username) || "thelounge";
		this.realname = cleanString(this.realname) || this.nick;
		this.leaveMessage = cleanString(this.leaveMessage);
		this.highlights = cleanHighlights(this.highlights);
		this.highlightExceptions = cleanHighlights(this.highlightExceptions);
		this.ignoreGlobalHighlights = !!this.ignoreGlobalHighlights;
		this.highlightIgnoreNicks = cleanHighlights(this.highlightIgnoreNicks);
		this.previewBlockChannels = cleanBlockList(this.previewBlockChannels);
		this.previewBlockDomains = cleanBlockList(this.previewBlockDomains);
		this.previewBlockNicks = cleanBlockList(this.previewBlockNicks);
		this.customHighlightRegex = compileHighlightRegex(this.highlights);
		this.customHighlightExceptionRegex = compileHighlightRegex(this.highlightExceptions);
		this.highlightIgnoreMatcher = compileNickMatcher(this.highlightIgnoreNicks);
		this.password = cleanString(this.password);
		this.host = cleanString(this.host).toLowerCase();
		this.name = cleanString(this.name);
		this.saslAccount = cleanString(this.saslAccount);
		this.saslPassword = cleanString(this.saslPassword);

		this.proxyHost = cleanString(this.proxyHost);
		this.proxyPort = this.proxyPort || 1080;
		this.proxyUsername = cleanString(this.proxyUsername);
		this.proxyPassword = cleanString(this.proxyPassword);
		this.proxyEnabled = !!this.proxyEnabled;

		const error = function (network: Network, text: string) {
			network.getLobby().pushMessage(
				client,
				new Msg({
					type: MessageType.ERROR,
					text: text,
				}),
				true
			);
		};

		if (!this.port) {
			this.port = this.tls ? 6697 : 6667;
		}

		if (!["", "plain", "external"].includes(this.sasl)) {
			this.sasl = "";
		}

		if (Config.values.lockNetwork) {
			// This check is needed to prevent invalid user configurations
			if (
				!Config.values.public &&
				this.host &&
				this.host.length > 0 &&
				// hostnames are case-insensitive; this.host is lowercased above and
				// defaults.host is normalized to lowercase at config load (server/config.ts)
				this.host !== Config.values.defaults.host
			) {
				error(this, `The hostname you specified (${this.host}) is not allowed.`);
				return false;
			}

			if (Config.values.public) {
				this.name = Config.values.defaults.name;
				// Sync lobby channel name
				this.getLobby().name = Config.values.defaults.name;
			}

			this.host = Config.values.defaults.host;
			this.port = Config.values.defaults.port;
			this.tls = Config.values.defaults.tls;
			this.rejectUnauthorized = Config.values.defaults.rejectUnauthorized;
		}

		if (this.host.length === 0) {
			error(this, "You must specify a hostname to connect.");
			return false;
		}

		if (
			!Helper.isValidPort(this.port) ||
			(this.proxyEnabled && !Helper.isValidPort(this.proxyPort))
		) {
			error(this, "Port must be between 1 and 65535.");
			return false;
		}

		const stsPolicy = STSPolicies.get(this.host);

		if (stsPolicy && !this.tls) {
			error(
				this,
				`${this.host} has an active strict transport security policy, will connect to port ${stsPolicy.port} over a secure connection.`
			);

			this.port = stsPolicy.port;
			this.tls = true;
			this.rejectUnauthorized = true;
		}

		return true;
	}

	createIrcFramework(this: NetworkWithIrcFramework, client: Client) {
		this.irc = new IrcFramework.Client({
			version: false, // We handle it ourselves
			outgoing_addr: Config.values.bind,
			enable_chghost: true,
			enable_echomessage: true,
			enable_setname: true,
			enable_standardreplies: true,
			enable_multiline: true,
			cap_request_filter(requested: string[], available: Map<string, string>) {
				// Read on each connect: the switches apply on reconnect
				const off = experimentalCapsOff(client.config.clientSettings);
				return filterMetadataCaps(
					preferChathistory(requested.filter((cap) => !off.has(cap))),
					available,
					metadataEnabled(client)
				);
			},
			auto_reconnect: true,

			// Exponential backoff maxes out at 300 seconds after 9 reconnects,
			// it will keep trying for well over an hour (plus the timeouts)
			auto_reconnect_max_retries: 30,

			// TODO: this type should be set after setIrcFrameworkOptions
		}) as NetworkWithIrcFramework["irc"];

		containIrcErrors(this.irc, `${this.name} (user ${client.name || "guest"})`, (error) => {
			this.getLobby().pushMessage(
				client,
				new Msg({type: MessageType.ERROR, text: `Could not connect: ${error.message}`}),
				true
			);
		});

		this.setIrcFrameworkOptions(client);

		// Request custom capabilities
		const customCaps = [
			"znc.in/self-message", // Legacy echo-message for ZNC
			"znc.in/playback", // See http://wiki.znc.in/Playback
			...CHATHISTORY_CAPS, // Bouncer history on request, from soju
			"extended-monitor", // https://ircv3.net/specs/extensions/extended-monitor
			READ_MARKER_CAP, // Read position shared with the user's other clients
			"seedpool/enhanced", // THC enhanced client features
			...METADATA_CAPS, // Experimental; filterMetadataCaps keeps at most one
			EVENT_PLAYBACK_CAP, // Experimental: joins, parts and so on in history
			"draft/channel-rename", // RENAME keeps the channel and its history
			"no-implicit-names", // Experimental: NAMES only for opened channels
		];

		this.irc.requestCap(customCaps);

		if (this.bouncerNetId) {
			this.enableBouncerBind();
		}
	}

	/**
	 * Makes this connection bind to `bouncerNetId` on its next registration.
	 * Safe to call more than once, and on a network adopted while running.
	 */
	enableBouncerBind(this: NetworkWithIrcFramework) {
		if (!this.irc || this.bouncerBindInstalled) {
			return;
		}

		this.bouncerBindInstalled = true;
		this.irc.requestCap([BOUNCER_NETWORKS_CAP]);
		installBouncerBindHook(this.irc, () => this.bouncerNetId);
	}

	setIrcFrameworkOptions(this: NetworkWithIrcFramework, client: Client) {
		this.irc.options.host = this.host;
		this.irc.options.port = this.port;
		this.irc.options.password = this.password;
		this.irc.options.nick = this.nick;
		this.irc.options.username = Config.values.useHexIp
			? Helper.ip2hex(client.config.browser!.ip!)
			: this.username;
		this.irc.options.gecos = this.realname;
		this.irc.options.tls = this.tls;
		this.irc.options.rejectUnauthorized = this.rejectUnauthorized;
		this.irc.options.webirc = this.createWebIrc(client);
		this.irc.options.client_certificate = null;

		if (this.proxyEnabled) {
			this.irc.options.socks = {
				host: this.proxyHost,
				port: this.proxyPort,
				user: this.proxyUsername,
				pass: this.proxyPassword,
			};
		} else {
			delete this.irc.options.socks;
		}

		if (!this.sasl) {
			delete this.irc.options.sasl_mechanism;
			// irc-framework has a funny fallback where it uses nick + server pw
			// in the sasl handshake, if account is undefined, so we need an empty
			// object here to really turn it off
			this.irc.options.account = {};
		} else if (this.sasl === "external") {
			this.irc.options.sasl_mechanism = "EXTERNAL";
			this.irc.options.account = {};
			this.irc.options.client_certificate = ClientCertificate.get(this.uuid);
		} else if (this.sasl === "plain") {
			delete this.irc.options.sasl_mechanism;
			this.irc.options.account = {
				account: this.saslAccount,
				password: this.saslPassword,
			};
		}
	}

	createWebIrc(client: Client) {
		if (
			!Config.values.webirc ||
			// The password would go to a proxy the user chose
			this.proxyEnabled ||
			!Object.prototype.hasOwnProperty.call(Config.values.webirc, this.host)
		) {
			return null;
		}

		const webircObject = {
			password: Config.values.webirc[this.host],
			username: "thelounge",
			address: client.config.browser?.ip,
			hostname: client.config.browser?.hostname,
			options: {},
		};

		// https://ircv3.net/specs/extensions/webirc#options
		if (client.config.browser?.isSecure) {
			webircObject.options = {
				secure: true,
			};
		}

		if (typeof Config.values.webirc[this.host] === "function") {
			webircObject.password = null;

			return (
				Config.values.webirc[this.host] as (
					obj: typeof webircObject,
					network: Network
				) => typeof webircObject
			)(webircObject, this);
		}

		return webircObject;
	}

	edit(this: NetworkWithIrcFramework, client: Client, args: NetworkFormData) {
		const oldNetworkName = this.name;
		const oldNick = this.nick;
		const oldRealname = this.realname;
		const isBouncerManaged = Boolean(this.bouncerUuid && this.bouncerNetId);
		const preservedBouncerFields = isBouncerManaged
			? {
					name: this.name,
					host: this.host,
					port: this.port,
					tls: this.tls,
					rejectUnauthorized: this.rejectUnauthorized,
					password: this.password,
					username: this.username,
					sasl: this.sasl,
					saslAccount: this.saslAccount,
					saslPassword: this.saslPassword,
				}
			: null;

		// Put back on a failed validation, so a later save doesn't store a half-applied edit
		const previous = _.pick(this, [
			"keepNick",
			"nick",
			"host",
			"name",
			"port",
			"tls",
			"rejectUnauthorized",
			"password",
			"username",
			"realname",
			"leaveMessage",
			"highlights",
			"highlightExceptions",
			"ignoreGlobalHighlights",
			"highlightIgnoreNicks",
			"previewBlockChannels",
			"previewBlockDomains",
			"previewBlockNicks",
			"sasl",
			"saslAccount",
			"saslPassword",
			"proxyHost",
			"proxyPort",
			"proxyUsername",
			"proxyPassword",
			"proxyEnabled",
			"commands",
			"customHighlightRegex",
			"customHighlightExceptionRegex",
			"highlightIgnoreMatcher",
		]);

		this.keepNick = null;
		this.nick = String(args.nick ?? "");
		this.host = String(args.host ?? "");
		this.name = String(args.name ?? "") || this.host;
		this.port = parseInt(String(args.port ?? 6667), 10);
		this.tls = !!args.tls;
		this.rejectUnauthorized = !!args.rejectUnauthorized;
		this.password = String(args.password ?? "");
		this.username = String(args.username ?? "");
		this.realname = String(args.realname ?? "");
		this.leaveMessage = String(args.leaveMessage ?? "");
		this.highlights = String(args.highlights ?? "");
		this.highlightExceptions = String(args.highlightExceptions ?? "");
		this.ignoreGlobalHighlights = !!args.ignoreGlobalHighlights;
		this.highlightIgnoreNicks = String(args.highlightIgnoreNicks ?? "");
		this.previewBlockChannels = String(args.previewBlockChannels ?? "");
		this.previewBlockDomains = String(args.previewBlockDomains ?? "");
		this.previewBlockNicks = String(args.previewBlockNicks ?? "");
		this.sasl = String(args.sasl ?? "");
		this.saslAccount = String(args.saslAccount ?? "");
		this.saslPassword = String(args.saslPassword ?? "");

		if (preservedBouncerFields) {
			Object.assign(this, preservedBouncerFields);
		}

		this.proxyHost = String(args.proxyHost ?? "");
		this.proxyPort = parseInt(String(args.proxyPort ?? 1080), 10);
		this.proxyUsername = String(args.proxyUsername ?? "");
		this.proxyPassword = String(args.proxyPassword ?? "");
		this.proxyEnabled = !!args.proxyEnabled;

		// Split commands into an array
		const commandsStr = Array.isArray(args.commands)
			? args.commands.join("\n")
			: String(args.commands ?? "");
		this.commands = commandsStr
			.replace(/\r\n|\r|\n/g, "\n")
			.split("\n")
			.filter((command) => command.length > 0);

		// Sync lobby channel name
		this.getLobby().name = this.name;

		if (!this.validate(client)) {
			// validate() set the nick through setNick(), which also rebuilt the
			// highlight regex and the irc-framework nick
			this.setNick(previous.nick);
			Object.assign(this, previous);
			this.getLobby().name = this.name;
			return;
		}

		// The host or the login (which picks a bouncer's network) may have changed
		this.emitTrackerInfo(client);

		client.emit("network:previews", {
			uuid: this.uuid,
			...this.getPreviewBlocklist(),
		});

		if (this.name !== oldNetworkName) {
			// Send updated network name to all connected clients
			client.emit("network:name", {
				uuid: this.uuid,
				name: this.name,
			});
		}

		if (this.irc) {
			if (this.nick !== oldNick) {
				if (this.irc.connected) {
					// Send new nick straight away
					this.irc.changeNick(this.nick);
				} else {
					this.irc.user.nick = this.nick;

					// Update UI nick straight away if IRC is not connected
					client.emit("nick", {
						network: this.uuid,
						nick: this.nick,
					});
				}
			}

			if (
				this.irc.connected &&
				this.realname !== oldRealname &&
				this.irc.network.cap.isEnabled("setname")
			) {
				this.irc.raw("SETNAME", this.realname);
			}

			this.setIrcFrameworkOptions(client);

			if (this.irc.options?.username) {
				this.irc.user.username = this.irc.options.username;
			}

			if (this.irc.options?.gecos) {
				this.irc.user.gecos = this.irc.options.gecos;
			}
		}

		client.save();
	}

	destroy(client: Client) {
		this.channels.forEach((channel) => {
			client.massEventAggregator.cleanup(channel.id);
			channel.destroy();
		});
	}

	/** Whether it is to be connected without the user asking for it */
	shouldConnect() {
		return !this.userDisconnected && !this.bouncerUnlisted;
	}

	isIgnoredUser(data: Hostmask) {
		return this.ignoreList.some((entry) => Helper.compareHostmask(entry, data));
	}

	/** Mutes one channel, or the whole network when given its lobby */
	setMuteStatus(target: Chan, muted: boolean) {
		const channels = target.type === ChanType.LOBBY ? this.channels : [target];

		for (const channel of channels) {
			if (channel.type !== ChanType.SPECIAL) {
				channel.setMuteStatus(muted);
			}
		}
	}

	setNick(this: Network, nick: string) {
		this.nick = nick;
		this.highlightRegex = new RegExp(
			// Do not match letters and numbers (unless IRC color)
			"(?:^|[^\\p{Letter}\\p{Number}]|\x03[0-9]{1,2})" +
				// Escape nickname, as it may contain regex stuff
				_.escapeRegExp(nick) +
				// Do not match letters and numbers
				"(?:[^\\p{Letter}\\p{Number}]|$)",

			// Case insensitive Unicode search
			"iu"
		);

		if (this.keepNick === nick) {
			this.keepNick = null;
		}

		if (this.irc?.options) {
			this.irc.options.nick = nick;
		}
	}

	// This network's lists of links that get no preview
	getPreviewBlocklist() {
		return {
			previewBlockChannels: this.previewBlockChannels,
			previewBlockDomains: this.previewBlockDomains,
			previewBlockNicks: this.previewBlockNicks,
		};
	}

	getFilteredClone(lastActiveChannel?: number, lastMessage?: number): SharedNetwork {
		const clone: SharedNetwork = {
			uuid: this.uuid,
			name: this.name,
			...this.getTrackerInfo(),
			nick: this.nick,
			serverOptions: this.serverOptions,
			status: this.getNetworkStatus(),
			channels: this.channels.map((channel) =>
				channel.getFilteredClone(lastActiveChannel, lastMessage)
			),
			...this.getPreviewBlocklist(),
		};

		if (this.bouncerUuid && this.bouncerNetId) {
			clone.bouncerUuid = this.bouncerUuid;
			clone.bouncerNetId = this.bouncerNetId;
			clone.bouncerManaged = true;
		} else if (this.bouncerDetected) {
			clone.bouncerDetected = true;
		}

		return clone;
	}

	/**
	 * What ties this network to trackers: its key for the trackers the user
	 * adds in their settings (the host itself isn't sent), and the trackers
	 * from config.js whose users chat here.
	 */
	getTrackerInfo() {
		// trackerKey stays on the bouncer host and network id, so trackers the
		// user already added keep matching.
		return {
			trackerKey: trackerNetworkKey(
				this.host,
				this.bouncerNetId || bouncerNetworkName(this.username, this.password)
			),
			trackers: this.getTrackers(),
		};
	}

	/** The trackers whose users chat on this network, also when it's behind a bouncer. */
	getTrackers() {
		return Config.getTrackersForHost(
			this.host,
			this.irc?.network?.server,
			this.bouncerUuid && this.bouncerNetId ? this.bouncerUpstreamHost : undefined
		);
	}

	/**
	 * The host whose site has the network's icon. Behind a bouncer that's the
	 * server it lists, not the bouncer; undefined when it doesn't say.
	 */
	getSiteHost() {
		return this.bouncerUuid && this.bouncerNetId ? this.bouncerUpstreamHost : this.host;
	}

	/** Sends getTrackerInfo() again, after something it depends on changed */
	emitTrackerInfo(client: Client) {
		client.emit("network:trackers", {network: this.uuid, ...this.getTrackerInfo()});
	}

	getNetworkStatus() {
		const status = {
			connected: false,
			secure: false,
		};

		if (this.irc && this.irc.connection && this.irc.connection.transport) {
			const transport = this.irc.connection.transport;

			if (transport.socket) {
				const isLocalhost = ["127.0.0.1", "::1"].includes(transport.socket.remoteAddress);
				const isAuthorized = transport.socket.encrypted && transport.socket.authorized;

				status.connected = transport.isConnected();
				status.secure = isAuthorized || isLocalhost;
			}
		}

		return status;
	}

	addChannel(newChan: Chan) {
		let index = this.channels.length; // Default to putting as the last item in the array

		// Don't sort special channels in amongst channels/users.
		if (newChan.type === ChanType.CHANNEL || newChan.type === ChanType.QUERY) {
			// We start at 1 so we don't test against the lobby
			for (let i = 1; i < this.channels.length; i++) {
				const compareChan = this.channels[i];

				// Negative if the new chan is alphabetically before the next chan in the list, positive if after
				if (
					newChan.name.localeCompare(compareChan.name, undefined, {
						sensitivity: "base",
					}) <= 0 ||
					(compareChan.type !== ChanType.CHANNEL && compareChan.type !== ChanType.QUERY)
				) {
					index = i;
					break;
				}
			}
		}

		this.channels.splice(index, 0, newChan);

		if (newChan.type === ChanType.QUERY && this.irc?.connected) {
			this.monitor(newChan.name);
		}

		return index;
	}

	quit(quitMessage?: string) {
		if (!this.irc) {
			return;
		}

		// https://ircv3.net/specs/extensions/sts#rescheduling-expiry-on-disconnect
		STSPolicies.refreshExpiration(this.host);

		this.irc.quit(quitMessage || this.leaveMessage || Config.values.leaveMessage);
	}

	exportForEdit() {
		const isBouncerManaged = Boolean(this.bouncerUuid && this.bouncerNetId);
		const fieldsToReturn = [
			"uuid",
			"name",
			"nick",
			"realname",
			"leaveMessage",
			"highlights",
			"highlightExceptions",
			"ignoreGlobalHighlights",
			"highlightIgnoreNicks",
			"previewBlockChannels",
			"previewBlockDomains",
			"previewBlockNicks",
			"commands",

			"proxyEnabled",
			"proxyHost",
			"proxyPort",
			"proxyUsername",
			"proxyPassword",
		];

		if (!isBouncerManaged) {
			fieldsToReturn.push("password", "username", "sasl", "saslAccount", "saslPassword");

			if (!Config.values.lockNetwork) {
				fieldsToReturn.push("host");
				fieldsToReturn.push("port");
				fieldsToReturn.push("tls");
				fieldsToReturn.push("rejectUnauthorized");
			}
		}

		const data = _.pick(this, fieldsToReturn) as Network & {
			bouncerManaged?: boolean;
			bouncerDetected?: boolean;
		};

		if (isBouncerManaged) {
			data.bouncerUuid = this.bouncerUuid;
			data.bouncerNetId = this.bouncerNetId;
			data.bouncerManaged = true;
		} else {
			data.hasSTSPolicy = !!STSPolicies.get(this.host);

			if (this.bouncerDetected) {
				data.bouncerDetected = true;
			}
		}

		return data;
	}

	export() {
		const network = _.pick(this, [
			"uuid",
			"awayMessage",
			"nick",
			"name",
			"host",
			"port",
			"tls",
			"userDisconnected",
			"rejectUnauthorized",
			"password",
			"username",
			"realname",
			"leaveMessage",
			"highlights",
			"highlightExceptions",
			"ignoreGlobalHighlights",
			"highlightIgnoreNicks",
			"previewBlockChannels",
			"previewBlockDomains",
			"previewBlockNicks",
			"sasl",
			"saslAccount",
			"saslPassword",
			"commands",
			"ignoreList",

			"proxyHost",
			"proxyPort",
			"proxyUsername",
			"proxyEnabled",
			"proxyPassword",
		]) as Network;

		if (this.bouncerUuid) {
			network.bouncerUuid = this.bouncerUuid;
		}

		if (this.bouncerNetId) {
			network.bouncerNetId = this.bouncerNetId;
		}

		if (this.bouncerUpstreamHost) {
			network.bouncerUpstreamHost = this.bouncerUpstreamHost;
		}

		if (this.bouncerUnlisted) {
			network.bouncerUnlisted = true;
		}

		network.channels = this.channels
			.filter(function (channel) {
				return channel.type === ChanType.CHANNEL || channel.type === ChanType.QUERY;
			})
			.map(function (chan) {
				const keys = ["name", "muted"];

				if (chan.type === ChanType.CHANNEL) {
					keys.push("key");
				} else if (chan.type === ChanType.QUERY) {
					keys.push("type");
					keys.push("pinned");

					if (chan.lastActivity) {
						keys.push("lastActivity");
					}
				}

				return _.pick(chan, keys);
				// Override the type because we're omitting ID
			}) as Channel[];

		return network;
	}

	getChannel(name: string) {
		name = name.toLowerCase();

		return _.find(this.channels, function (that, i) {
			// Skip network lobby (it's always unshifted into first position)
			return i > 0 && that.name.toLowerCase() === name;
		});
	}

	monitor(target: string) {
		// https://ircv3.net/specs/extensions/monitor#monitor-command:
		//  > This token takes an optional parameter, of the maximum amount of targets a client may have in their monitor list.
		//  > If no parameter is specified, there is no limit
		const limit = this.serverOptions.MONITOR;

		if (!this.irc || limit === null) {
			return;
		}

		target = target.toLowerCase();

		if (this.monitorList.includes(target) || this.toBeMonitored.includes(target)) {
			return;
		}

		if (limit > 0 && this.monitorList.length >= limit) {
			this.toBeMonitored.push(target);
			return;
		}

		this.irc.addMonitor(target);
		this.monitorList.push(target);
	}

	monitorBatch(targets: string[]) {
		const limit = this.serverOptions.MONITOR;

		if (!this.irc || limit === null || targets.length === 0) {
			return;
		}

		const toAdd: string[] = [];

		for (let target of targets) {
			target = target.toLowerCase();

			if (
				this.monitorList.includes(target) ||
				this.toBeMonitored.includes(target) ||
				toAdd.includes(target)
			) {
				continue;
			}

			if (limit > 0 && this.monitorList.length + toAdd.length >= limit) {
				this.toBeMonitored.push(target);
				continue;
			}

			toAdd.push(target);
		}

		// 512-byte IRC line minus "MONITOR + \r\n" overhead, with headroom.
		const MAX_TARGETS_BYTES = 480;
		const irc = this.irc;
		let chunk: string[] = [];
		let chunkBytes = 0;

		const flush = () => {
			if (chunk.length === 0) {
				return;
			}

			irc.raw("MONITOR", "+", chunk.join(","));
			this.monitorList.push(...chunk);
			chunk = [];
			chunkBytes = 0;
		};

		for (const target of toAdd) {
			if (chunk.length > 0 && chunkBytes + 1 + target.length > MAX_TARGETS_BYTES) {
				flush();
			}

			chunkBytes += (chunk.length === 0 ? 0 : 1) + target.length;
			chunk.push(target);
		}

		flush();
	}

	// A monitored nick changing name keeps its slot: releasing it first would let
	// a queued target take it and leave the open query without status.
	renameMonitor(oldTarget: string, newTarget: string) {
		if (!this.irc) {
			return;
		}

		oldTarget = oldTarget.toLowerCase();
		newTarget = newTarget.toLowerCase();

		const index = this.monitorList.indexOf(oldTarget);

		if (index === -1) {
			this.removeMonitor(oldTarget);
			this.monitor(newTarget);
			return;
		}

		this.irc.removeMonitor(oldTarget);
		this.irc.addMonitor(newTarget);
		this.monitorList[index] = newTarget;
	}

	removeMonitor(target: string) {
		if (!this.irc) {
			return;
		}

		target = target.toLowerCase();

		const wasMonitored = this.monitorList.includes(target);

		this.monitorList = this.monitorList.filter((monitored) => monitored !== target);
		this.toBeMonitored = this.toBeMonitored.filter((pending) => pending !== target);

		if (!wasMonitored) {
			return;
		}

		this.irc.removeMonitor(target);

		const next = this.toBeMonitored[0];

		if (next !== undefined && this.serverOptions.MONITOR !== null) {
			this.toBeMonitored.shift();
			this.monitor(next);
		}
	}

	getLobby() {
		return this.channels[0];
	}
}

export default Network;

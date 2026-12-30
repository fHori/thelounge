import _ from "lodash";
import {UAParser} from "ua-parser-js";
import crypto from "crypto";
import colors from "./colors.js";

import log from "./log.js";
import type {StoredPasskey} from "./passkeys.js";
import Chan, {ChanConfig} from "./models/chan.js";
import Msg from "./models/msg.js";
import {fetchRequestedPreview} from "./plugins/irc-events/link.js";
import Config from "./config.js";
import {carryFormatting} from "../shared/ircFormatting.js";
import {condensedTypes, replyPreviewText} from "../shared/irc.js";
import {compileHighlightRegex} from "./highlights.js";
import {compileNickMatcher, type NickMatcher} from "../shared/previewBlocklist.js";
import {migrateRenamedSettings} from "../shared/settings.js";
import {messageKey} from "../shared/messageKey.js";
import {renameInChannelCategories} from "../shared/channelCategories.js";
import {MessageType, type ReplyParent} from "../shared/types/msg.js";
import {SharedMention} from "../shared/types/mention.js";

import inputs from "./plugins/inputs/index.js";
import PublicClient from "./plugins/packages/publicClient.js";
import {isAllowedPushEndpoint} from "./plugins/webpush.js";
import ThreadedSqliteMessageStorage from "./plugins/messageStorage/sqliteThread.js";
import TextFileMessageStorage from "./plugins/messageStorage/text.js";
import Network, {
	NetworkConfig,
	NetworkFormData,
	NetworkWithIrcFramework,
} from "./models/network.js";
import Bouncer, {BouncerConfig} from "./models/bouncer.js";
import ClientCertificate from "./plugins/clientCertificate.js";
import ClientManager from "./clientManager.js";
import {MessageStorage, MessageProvider} from "./plugins/messageStorage/types.js";
import {StorageCleaner} from "./storageCleaner.js";
import {
	HistoryCursor,
	SearchCursor,
	SearchQuery,
	SearchRequest,
	SearchResponse,
} from "../shared/types/storage.js";
import {SharedChan, ChanType} from "../shared/types/chan.js";
import {SharedNetwork} from "../shared/types/network.js";
import {
	BouncerAddNetworkData,
	BouncerChangeNetworkData,
	BouncerFormData,
	BouncerSyncMode,
	BouncerTestResult,
} from "../shared/types/bouncer.js";
import {ServerToClientEvents} from "../shared/types/socket-events.js";
import MassEventAggregator from "./plugins/massEventAggregator.js";
import UserIdentLookup from "./plugins/userIdentLookup.js";
import {sendReadMarker} from "./plugins/readMarker.js";
import {ensureNames} from "./plugins/lazyNames.js";
import {whoChannel} from "./plugins/channelWho.js";

// At most this often per channel, browsers are told its user list changed
const USERS_NOTICE_MS = 500;
const PASSWORD_FOR_NEW_ADDRESS = "Enter the password again for the new address.";

/** Asks for a user list the server didn't send on join (no-implicit-names). */
function askForNames(client: Client, network: Network, chan: Chan) {
	ensureNames(network, chan, () => whoChannel(client, network, chan));
}

const events = [
	"away",
	"bouncer",
	"cap",
	"connection",
	"unhandled",
	"chathistory",
	"ctcp",
	"chghost",
	"error",
	"help",
	"info",
	"invite",
	"join",
	"kick",
	"list",
	"markread",
	"mode",
	"modelist",
	"monitor",
	"motd",
	"message",
	"names",
	"nick",
	"part",
	"quit",
	"rename",
	"sasl",
	"spgroups",
	"spjoin",
	"tagmsg",
	"topic",
	"welcome",
	"whois",
	"metadata",
	"standard-reply",
];

type ClientPushSubscription = {
	endpoint: string;
	keys: {
		p256dh: string;
		auth: string;
	};
};

export type UserConfig = {
	log: boolean;
	password: string;
	passkeys?: StoredPasskey[];
	passkeyUserId?: string;
	// "<issuer> <subject>" of the OIDC account this user is linked to
	oidcSubject?: string;
	sessions: {
		[token: string]: {
			lastUse: number;
			ip: string;
			agent: string;
			pushSubscription?: ClientPushSubscription;
		};
	};
	clientSettings: {
		[key: string]: unknown;
	};
	browser?: {
		language?: string;
		ip?: string;
		hostname?: string;
		isSecure?: boolean;
	};
	networks?: NetworkConfig[];
	bouncers?: BouncerConfig[];
	historyClearedAt?: Record<string, number>;
	// Packages' client module storage, by package name (shared/packageStorage.ts)
	packageStorage?: Record<string, Record<string, unknown>>;
};

class Client {
	awayMessage!: string;
	lastActiveChannel!: number;
	attachedClients!: {
		[socketId: string]: {
			token: string;
			openChannel: number;
			// Whether the browser tab is on screen. Unset until the browser
			// says so, which older cached clients never do: assume it is.
			visible?: boolean;
		};
	};
	config!: UserConfig;
	id: string;
	idMsg!: number;
	idChan!: number;
	name!: string;
	networks!: Network[];
	bouncers!: Bouncer[];
	private bouncerTest: AbortController | null = null;
	mentions!: SharedMention[];
	manager!: ClientManager;
	messageStorage!: MessageStorage[];
	highlightRegex!: RegExp | null;
	highlightExceptionRegex!: RegExp | null;
	// From the highlightIgnoreNicks setting, null when empty
	highlightIgnoreMatcher!: NickMatcher | null;
	messageProvider?: MessageProvider;
	private storageCleaner?: StorageCleaner;
	// Settles once message ids are past the stored ones, see connect()
	private storedIdsKnown?: Promise<void>;
	// Aborted when the user is unloaded, connections still to be made on
	// startup are not made then
	private unloaded = new AbortController();
	massEventAggregator!: MassEventAggregator;
	userIdentLookup = new UserIdentLookup();

	// The user file as last written, to skip saves that change nothing
	savedData!: string;
	// Whether settings saved under an old name were moved to the new one on
	// load, so the user file still has to be written with the new names
	private settingsRenamed = false;
	// Channels with a user list notice held back, see usersChanged()
	private usersNotices = new Map<
		number,
		{pending: boolean; timer: ReturnType<typeof setTimeout>}
	>();

	constructor(manager: ClientManager, name?: string, config = {} as UserConfig) {
		this.id = crypto.randomUUID();
		_.merge(this, {
			awayMessage: "",
			lastActiveChannel: -1,
			attachedClients: {},
			config: config,
			idChan: 1,
			idMsg: 1,
			name: name,
			networks: [],
			bouncers: [],
			mentions: [],
			manager: manager,
			messageStorage: [],
			highlightRegex: null,
			highlightExceptionRegex: null,
			highlightIgnoreMatcher: null,
			messageProvider: undefined,
		});

		this.config.log = Boolean(this.config.log);
		this.config.password = String(this.config.password);

		// Initialize mass event aggregator for handling netsplits/mass reconnects
		this.massEventAggregator = new MassEventAggregator(this);

		if (!Config.values.public && this.config.log) {
			if (Config.values.messageStorage.includes("sqlite")) {
				this.messageProvider = new ThreadedSqliteMessageStorage(
					this.name,
					() => {
						this.storageCleaner?.stop();
						this.config.clientSettings.searchEnabled = false;

						if (this.manager?.sockets) {
							this.emit("setting:new", {name: "searchEnabled", value: false});
							this.emit("storage:unavailable");
						}
					},
					(status) => {
						if (this.manager?.sockets) {
							this.emit("storage:write-status", status);
						}
					}
				);

				this.applyStoragePolicy();

				this.messageStorage.push(this.messageProvider);
			}

			if (Config.values.messageStorage.includes("text")) {
				this.messageStorage.push(new TextFileMessageStorage(this.name));
			}

			for (const messageStorage of this.messageStorage) {
				messageStorage.enable().catch((e) => log.error(e));
			}

			// Message ids restart with the server while stored messages keep
			// theirs. History is only read when a channel is opened, so move
			// the counter past everything stored before the first new message.
			this.storedIdsKnown = this.messageProvider
				?.getMaxMessageId()
				.then((maxId) => {
					this.idMsg = Math.max(this.idMsg, maxId + 1);
				})
				.catch((e) => log.error(e));
		}

		if (!_.isPlainObject(this.config.sessions)) {
			this.config.sessions = {};
		}

		if (this.config.passkeys !== undefined && !Array.isArray(this.config.passkeys)) {
			delete this.config.passkeys;
		}

		if (!_.isPlainObject(this.config.clientSettings)) {
			this.config.clientSettings = {};
		}

		this.settingsRenamed = migrateRenamedSettings(this.config.clientSettings);

		if (!_.isPlainObject(this.config.browser)) {
			this.config.browser = {};
		}

		if (this.config.clientSettings.awayMessage) {
			this.awayMessage = this.config.clientSettings.awayMessage as string;
		}

		this.config.clientSettings.searchEnabled = this.messageProvider !== undefined;

		this.compileCustomHighlights();

		_.forOwn(this.config.sessions, (session) => {
			if (session.pushSubscription) {
				this.registerPushSubscription(session, session.pushSubscription, true);
			}
		});
	}

	connect() {
		if (this.networks.length !== 0 || this.bouncers.length !== 0) {
			throw new Error(`${this.name} is already connected`);
		}

		(this.config.networks || []).forEach((network) => this.connectToNetwork(network, true));
		(this.config.bouncers || []).forEach((bouncerConfig) => {
			const bouncer = new Bouncer(bouncerConfig);
			const validationError = bouncer.validate();

			if (validationError) {
				bouncer.status = "error";
				bouncer.error = validationError;
			}

			this.bouncers.push(bouncer);
		});

		// Networks and bouncers are stored directly in the client object
		// We don't need to keep them in the config object
		delete this.config.networks;
		delete this.config.bouncers;

		if (this.name) {
			log.info(`User ${colors.bold(this.name)} loaded`);

			// Networks are created instantly, but to reduce server load on startup
			// We randomize the IRC connections.
			// Channel history is not read here, see Client.open()
			const connectNetworks = () => {
				if (this.unloaded.signal.aborted) {
					return;
				}

				let delay = this.manager.clients.length * 500;
				this.networks.forEach((network) => {
					setTimeout(() => {
						// It may have been removed, or connected by hand, since
						if (
							!this.unloaded.signal.aborted &&
							network.shouldConnect() &&
							network.irc &&
							!network.irc.connected &&
							this.networks.includes(network)
						) {
							network.irc.connect();
						}
					}, delay);

					delay += 1000 + Math.floor(Math.random() * 1000);
				});

				this.bouncers.forEach((bouncer) => {
					if (bouncer.status === "error") {
						return;
					}

					setTimeout(() => {
						// It may have been removed, or edited (which connects it), since
						if (
							!this.unloaded.signal.aborted &&
							!bouncer.irc &&
							this.bouncers.includes(bouncer)
						) {
							bouncer.connect(this);
						}
					}, delay);

					delay += 500;
				});
			};

			// Storage answers from its own thread, a moment after start or
			// longer on a slow disk. Until then message ids could repeat
			// stored ones, so the networks wait for it, but not forever.
			if (this.storedIdsKnown) {
				let waited: NodeJS.Timeout | undefined;
				void Promise.race([
					this.storedIdsKnown,
					new Promise<void>((resolve) => {
						waited = setTimeout(() => {
							log.warn(
								`Message storage for ${this.name} is slow to start, connecting anyway`
							);
							resolve();
						}, 10000);
					}),
				]).then(() => {
					clearTimeout(waited);
					connectNetworks();
				});
			} else {
				connectNetworks();
			}

			this.savedData = this.manager.getDataToSave(this).newUser;

			// The hash above already sees the renamed settings, so it doesn't
			// match the file on disk, which still has the old names. Without
			// this, saving would find nothing changed and skip the write.
			if (this.settingsRenamed) {
				this.settingsRenamed = false;
				this.savedData = "";
				this.save();
			}
		}
	}

	createChannel(attr: Partial<Chan>) {
		const chan = new Chan(attr);
		chan.id = this.idChan++;

		return chan;
	}

	/** Starts or stops the storage cleaner to match `storagePolicy` */
	applyStoragePolicy() {
		const policy = Config.values.storagePolicy;

		if (!this.messageProvider || this.storageUnavailable) {
			return;
		}

		if (!policy.enabled) {
			if (this.storageCleaner && !this.storageCleaner.isStopped) {
				log.info(`Storage cleaner stopped for ${colors.bold(this.name)}`);
			}

			this.storageCleaner?.stop();
			this.storageCleaner = undefined;
			return;
		}

		if (this.storageCleaner && !this.storageCleaner.isStopped) {
			// A running cleaner reads the policy on its next pass
			return;
		}

		log.info(
			`Activating storage cleaner. Policy: ${policy.deletionPolicy}. MaxAge: ${policy.maxAgeDays} days`
		);
		this.storageCleaner = new StorageCleaner(this.messageProvider);
		this.storageCleaner.start();
	}
	emit<Ev extends keyof ServerToClientEvents>(
		event: Ev,
		...args: Parameters<ServerToClientEvents[Ev]>
	) {
		if (this.manager !== null) {
			this.manager.sockets.in(this.id).emit(event, ...args);
		}
	}

	/**
	 * Tells the browsers that a channel's users or their groups changed; one
	 * showing that channel then asks for the whole list. A netsplit or a bridge
	 * reconnecting changes it hundreds of times a second, so the first change is
	 * announced straight away and later ones at most once per USERS_NOTICE_MS.
	 */
	usersChanged(chan: Chan) {
		const held = this.usersNotices.get(chan.id);

		if (held) {
			held.pending = true;
			return;
		}

		this.emit("users", {chan: chan.id});
		this.holdUsersNotices(chan.id);
	}

	private holdUsersNotices(chanId: number) {
		const held = {
			pending: false,
			timer: setTimeout(() => {
				this.usersNotices.delete(chanId);

				if (held.pending) {
					this.emit("users", {chan: chanId});
					this.holdUsersNotices(chanId);
				}
			}, USERS_NOTICE_MS),
		};

		this.usersNotices.set(chanId, held);
	}

	find(channelId: number) {
		let network: Network | null = null;
		let chan: Chan | null | undefined = null;

		for (const n of this.networks) {
			chan = _.find(n.channels, {id: channelId});

			if (chan) {
				network = n;
				break;
			}
		}

		if (network && chan) {
			return {network, chan};
		}

		return false;
	}

	networkFromConfig(args: NetworkFormData): Network {
		let channels: Chan[] = [];

		if (Array.isArray(args.channels)) {
			let badChanConf = false;

			args.channels.forEach((chan: ChanConfig) => {
				const type = ChanType[(chan.type || "channel").toUpperCase()];

				// Browsers send this too, and what is kept here is saved
				if (typeof chan.name !== "string" || !chan.name || !type) {
					badChanConf = true;
					return;
				}

				channels.push(
					this.createChannel({
						name: chan.name,
						key: typeof chan.key === "string" ? chan.key : "",
						type: type,
						muted: chan.muted,
						pinned: chan.pinned,
						lastActivity: chan.lastActivity || 0,
					})
				);
			});

			if (badChanConf && this.name) {
				log.warn(
					"User '" +
						this.name +
						"' on network '" +
						(args.name || "") +
						"' has an invalid channel which has been ignored"
				);
			}
			// `join` is kept for backwards compatibility when updating from versions <2.0
			// also used by the "connect" window
		} else if (args.join) {
			channels = (args.join || "")
				.replace(/,/g, " ")
				.split(/\s+/g)
				.map((chan: string) => {
					if (!chan.match(/^[#&!+]/)) {
						chan = `#${chan}`;
					}

					return this.createChannel({
						name: chan,
					});
				});
		}

		// Handle commands - can be string[] or string
		const commands = Array.isArray(args.commands)
			? args.commands.filter((command) => typeof command === "string")
			: [];

		const ignoreList = Array.isArray(args.ignoreList)
			? args.ignoreList.filter((entry) =>
					[entry?.nick, entry?.ident, entry?.hostname].every(
						(part) => typeof part === "string"
					)
				)
			: [];

		return new Network({
			uuid: args.uuid,
			name: args.name || (Config.values.lockNetwork ? Config.values.defaults.name : "") || "",
			host: args.host || "",
			port: parseInt(String(args.port ?? 6667), 10),
			tls: !!args.tls,
			userDisconnected: !!args.userDisconnected,
			rejectUnauthorized: !!args.rejectUnauthorized,
			password: args.password || "",
			nick: args.nick || "",
			username: args.username || "",
			realname: args.realname || "",
			leaveMessage: args.leaveMessage || "",
			highlights: args.highlights || "",
			highlightExceptions: args.highlightExceptions || "",
			ignoreGlobalHighlights: !!args.ignoreGlobalHighlights,
			highlightIgnoreNicks: args.highlightIgnoreNicks || "",
			previewBlockChannels: args.previewBlockChannels || "",
			previewBlockDomains: args.previewBlockDomains || "",
			previewBlockNicks: args.previewBlockNicks || "",
			sasl: args.sasl || "",
			saslAccount: args.saslAccount || "",
			saslPassword: args.saslPassword || "",
			commands: commands,
			channels: channels,
			ignoreList: ignoreList,

			proxyEnabled: !!args.proxyEnabled,
			proxyHost: args.proxyHost || "",
			proxyPort: parseInt(String(args.proxyPort ?? 1080), 10),
			proxyUsername: args.proxyUsername || "",
			proxyPassword: args.proxyPassword || "",
			bouncerUuid: args.bouncerUuid || undefined,
			bouncerNetId: args.bouncerNetId || undefined,
			bouncerUpstreamHost: args.bouncerUpstreamHost || undefined,
			bouncerUnlisted: (args.bouncerNetId && args.bouncerUnlisted) || undefined,
		});
	}

	connectToNetwork(args: NetworkFormData, isStartup = false) {
		// Get channel id for lobby before creating other channels for nicer ids
		const lobbyChannelId = this.idChan++;

		const network = this.networkFromConfig(args);

		// Set network lobby channel id
		network.getLobby().id = lobbyChannelId;

		this.networks.push(network);
		this.emit("network", {
			network: network.getFilteredClone(this.lastActiveChannel, -1),
		});

		if (!network.validate(this)) {
			return;
		}

		(network as NetworkWithIrcFramework).createIrcFramework(this);

		// TODO
		// eslint-disable-next-line @typescript-eslint/no-misused-promises
		events.forEach(async (plugin) => {
			(await import(/* @vite-ignore */ `./plugins/irc-events/${plugin}.js`)).default.apply(
				this,
				[network.irc, network]
			);
		});

		if (network.userDisconnected) {
			network.getLobby().pushMessage(
				this,
				new Msg({
					text: "You have manually disconnected from this network before, use the /connect command to connect again.",
				}),
				true
			);
		} else if (network.bouncerUnlisted) {
			network.getLobby().pushMessage(
				this,
				new Msg({
					text: "The bouncer no longer lists this network. It connects again once it is listed, /quit removes it.",
				}),
				true
			);
		} else if (!isStartup) {
			// irc is created in createIrcFramework
			// TODO; fix type
			network.irc!.connect();
		}

		if (!isStartup) {
			this.save();
			network.channels.forEach((channel) => channel.loadMessages(this, network));
		}
	}

	generateToken(callback: (token: string) => void) {
		crypto.randomBytes(64, (err, buf) => {
			if (err) {
				throw err;
			}

			callback(buf.toString("hex"));
		});
	}

	calculateTokenHash(token: string) {
		return crypto.createHash("sha512").update(token).digest("hex");
	}

	// Takes the sessions from the user file, as after a password reset on disk,
	// and signs out every browser whose session is no longer in it
	replaceSessions(sessions: UserConfig["sessions"]) {
		this.config.sessions = sessions;

		_.forOwn(this.attachedClients, ({token}, socketId) => {
			if (Object.prototype.hasOwnProperty.call(sessions, token)) {
				return;
			}

			const socket = this.manager.sockets.of("/").sockets.get(socketId);

			if (socket) {
				socket.emit("sign-out");
				socket.disconnect();
			}
		});
	}

	updateSession(
		token: string,
		ip: string,
		request: {headers: Record<string, string | string[] | undefined>}
	) {
		const userAgent = request.headers["user-agent"];
		const parser = new UAParser(typeof userAgent === "string" ? userAgent : "");
		const agent = parser.getResult();
		let friendlyAgent = "";

		if (agent.browser.name) {
			friendlyAgent = `${agent.browser.name} ${agent.browser.major || ""}`;
		} else {
			friendlyAgent = "Unknown browser";
		}

		if (agent.os.name) {
			friendlyAgent += ` on ${agent.os.name}`;

			if (agent.os.version) {
				friendlyAgent += ` ${agent.os.version}`;
			}
		}

		this.config.sessions[token] = _.assign(this.config.sessions[token], {
			lastUse: Date.now(),
			ip: ip,
			agent: friendlyAgent,
		});

		this.save();
	}

	setPassword(hash: string, callback: (success: boolean) => void) {
		const oldHash = this.config.password;
		this.config.password = hash;
		this.manager.saveUser(this, (err) => {
			if (err) {
				// If user file fails to write, reset it back
				this.config.password = oldHash;
				return callback(false);
			}

			return callback(true);
		});
	}

	input(data) {
		if (typeof data.text !== "string") {
			return;
		}

		const text: string = data.text;

		// This is either a normal message or a command escaped with a leading '/'
		const isMessage = text.charAt(0) !== "/" || text.charAt(1) === "/";

		// Networks supporting draft/multiline take the whole message as a single
		// batch, everything else has to be sent one line at a time.
		if (isMessage && text.includes("\n")) {
			const target = this.find(data.target);

			if (target && target.network.irc?.network.cap.isEnabled("draft/multiline")) {
				this.inputLine(data);
				return;
			}
		}

		// Each line goes out as its own message, starting unformatted, so the
		// formatting a line leaves on is opened again on the next. Lines that
		// are commands are left as typed.
		const lines = text.split("\n");
		const carried = isMessage ? carryFormatting(lines) : lines;

		lines.forEach((line, i) => {
			const isCommand = line.charAt(0) === "/" && line.charAt(1) !== "/";
			// "//text" sends "/text"; with formatting codes put in front it no
			// longer starts with a slash, so take the escape off here
			const unescaped =
				line.startsWith("//") && !carried[i].startsWith("/")
					? carried[i].replace("//", "/")
					: carried[i];
			data.text = isCommand ? line : unescaped;
			this.inputLine(data);
		});
	}

	inputLine(data) {
		const target = this.find(data.target);

		if (!target) {
			return;
		}

		// Sending a message to a channel is higher priority than merely opening one
		// so that reloading the page will open this channel
		this.lastActiveChannel = target.chan.id;

		let text: string = data.text;

		// This is either a normal message or a command escaped with a leading '/'
		if (text.charAt(0) !== "/" || text.charAt(1) === "/") {
			if (target.chan.type === ChanType.LOBBY) {
				target.chan.pushMessage(
					this,
					new Msg({
						type: MessageType.ERROR,
						text: "Messages can not be sent to lobbies.",
					})
				);
				return;
			}

			text = "say " + text.replace(/^\//, "");
		} else {
			text = text.substring(1);
		}

		const args = text.split(" ");
		const cmd = args?.shift()?.toLowerCase() || "";

		const irc = target.network.irc;
		const connected = irc?.connected;

		const emitFailureDisconnected = () => {
			target.chan.pushMessage(
				this,
				new Msg({
					type: MessageType.ERROR,
					text: "You are not connected to the IRC network, unable to send your command.",
				})
			);
		};

		const plugin = inputs.userInputs.get(cmd);

		if (plugin) {
			if (!connected && !plugin.allowDisconnected) {
				emitFailureDisconnected();
				return;
			}

			plugin.input.apply(this, [
				target.network,
				target.chan,
				cmd,
				args,
				{replyTo: data.replyTo},
			]);
			return;
		}

		const extPlugin = inputs.pluginCommands.get(cmd);

		if (extPlugin) {
			if (!connected && !extPlugin.allowDisconnected) {
				emitFailureDisconnected();
				return;
			}

			extPlugin.input(
				new PublicClient(this, extPlugin.packageInfo),
				{network: target.network, chan: target.chan},
				cmd,
				args
			);
			return;
		}

		if (!connected) {
			emitFailureDisconnected();
			return;
		}

		// TODO: fix
		irc.raw(text);
	}

	compileCustomHighlights() {
		this.highlightRegex = compileHighlightRegex(this.config.clientSettings.highlights);
		this.highlightExceptionRegex = compileHighlightRegex(
			this.config.clientSettings.highlightExceptions
		);
		this.highlightIgnoreMatcher = compileNickMatcher(
			this.config.clientSettings.highlightIgnoreNicks
		);
	}

	async more(data: {
		target: number;
		lastId: number;
		lastTime?: number;
		condensed: boolean;
		beforeTime?: number;
		storageCursor?: HistoryCursor;
	}) {
		const target = this.find(data.target);

		if (!target) {
			return null;
		}

		const chan = target.chan;
		let messages: Msg[] = [];
		let index = 0;
		let hasMore = false;
		let storageCursor: HistoryCursor | undefined;

		const {batchSize, maxBatchSize} = this.historyBatchSizes();

		// If client requests -1, send last batch of messages
		if (!data.storageCursor && data.lastId < 0) {
			index = chan.messages.length;
		} else if (!data.storageCursor) {
			// Ids repeat across a channel's history, so the time the client
			// sends along tells which message it means. Clients that don't
			// send one are matched by id alone, as before.
			index = chan.messages.findIndex(
				(val) =>
					val.id === data.lastId &&
					(typeof data.lastTime !== "number" ||
						new Date(val.time).getTime() === data.lastTime)
			);
		}

		// If requested id is not found, an empty array will be sent
		if (index > 0) {
			let startIndex = index;

			if (data.condensed) {
				// Limit to maxBatchSize messages when condensed
				const indexToStop = Math.max(0, index - maxBatchSize);
				let realMessagesLeft = batchSize;

				for (let i = index - 1; i >= indexToStop; i--) {
					startIndex--;

					// Do not count condensed messages towards the batch
					if (condensedTypes.has(chan.messages[i].type)) {
						continue;
					}

					// Count up actual visible messages
					if (--realMessagesLeft === 0) {
						break;
					}
				}
			} else {
				startIndex = Math.max(0, index - batchSize);
			}

			messages = chan.messages.slice(startIndex, index);
			hasMore = startIndex > 0;
		}

		// Memory holds only the newest part of a channel. Once it runs out,
		// keep paging straight from storage. Those rows are not cached here:
		// with the (network, channel, time) index a page costs well under a
		// millisecond, and caching would let scrollback grow without bound.
		if (!hasMore && this.messageProvider?.canProvideMessages() && chan.isLoggable()) {
			try {
				const stored = await this.loadOlderFromStorage(
					target,
					messages,
					data.beforeTime,
					data.storageCursor
				);

				messages = stored.messages.concat(messages);
				hasMore = stored.hasMore;
				storageCursor = stored.storageCursor;
			} catch (err) {
				log.error(`Failed to load older messages from storage: ${String(err)}`);
			}
		}

		return {
			chan: chan.id,
			messages: messages,
			totalMessages: chan.messages.length,
			hasMore,
			storageCursor,
		};
	}

	private async loadOlderFromStorage(
		target: {network: Network; chan: Chan},
		inMemoryPage: Msg[],
		clientOldestTime?: number,
		cursor?: HistoryCursor
	): Promise<{messages: Msg[]; hasMore: boolean; storageCursor?: HistoryCursor}> {
		const {network, chan} = target;
		const provider = this.messageProvider!;
		const oldest =
			inMemoryPage[0] || (clientOldestTime === undefined ? chan.messages[0] : undefined);
		const anchor = oldest?.time.getTime() ?? clientOldestTime ?? Date.now();
		const remaining = this.historyBatchSizes().batchSize - inMemoryPage.length;
		const wanted = Math.max(1, remaining);
		const known = new Set(chan.messages.map(messageKey));
		const covered = this.massEventAggregator.coveredByMassEvent(chan);
		const messages: Msg[] = [];
		const batchSize = 100;
		let hasMore = false;

		// Bound each request, even if every scanned row is already visible.
		// The cursor still advances over filtered rows.
		for (let reads = 0; reads < 20 && messages.length < wanted; reads++) {
			const rows = await provider.getHistoryPage(
				network.uuid,
				chan.name,
				cursor?.time ?? anchor,
				cursor?.rowId,
				batchSize + 1
			);
			hasMore = rows.length > batchSize;

			for (let i = 0; i < Math.min(rows.length, batchSize); i++) {
				const row = rows[i];
				cursor = row.cursor;

				if (!known.has(messageKey(row.message)) && !covered(row.message)) {
					messages.push(row.message);
				}

				if (messages.length === wanted) {
					hasMore = i + 1 < rows.length;
					break;
				}
			}

			if (!hasMore) {
				break;
			}
		}

		// For a full memory page this was a lookahead only. The next request
		// still starts at the boundary, including siblings at that time.
		if (remaining <= 0) {
			return {messages: [], hasMore: messages.length > 0 || hasMore};
		}

		return {messages: messages.reverse(), hasMore, storageCursor: cursor};
	}

	// A page of history holds this many visible messages. When status
	// messages are condensed or hidden on the client they don't count,
	// up to maxBatchSize messages in total.
	private historyBatchSizes() {
		return {batchSize: 100, maxBatchSize: 1000};
	}

	getHistoryClearedAt(network: Network, channel: Chan): number {
		return this.config.historyClearedAt?.[`${network.uuid}:${channel.name.toLowerCase()}`] ?? 0;
	}

	/**
	 * Moves what is kept by channel name to the new name of a renamed channel.
	 * The time history was cleared at and its category go along, the rest is
	 * on the channel.
	 */
	renameChannelState(network: Network, oldName: string, newName: string) {
		const settings = this.config.clientSettings;
		const categories = renameInChannelCategories(
			settings.channelCategories,
			network.uuid,
			oldName,
			newName
		);
		const categoriesChanged = categories !== (settings.channelCategories ?? "");

		if (categoriesChanged) {
			settings.channelCategories = categories;
			this.emit("setting:new", {name: "channelCategories", value: categories});
		}

		const cleared = this.config.historyClearedAt;
		const oldKey = `${network.uuid}:${oldName.toLowerCase()}`;
		const newKey = `${network.uuid}:${newName.toLowerCase()}`;

		const clearedChanged = !!cleared && oldKey in cleared && oldKey !== newKey;

		if (clearedChanged) {
			const {[oldKey]: at, ...rest} = cleared;
			this.config.historyClearedAt = {...rest, [newKey]: Math.max(at, rest[newKey] ?? 0)};
		}

		if ((categoriesChanged || clearedChanged) && !Config.values.public) {
			this.manager.saveUser(this);
		}
	}

	clearHistory(data) {
		const target = this.find(data.target);

		if (!target) {
			return;
		}

		if (target.chan.isLoggable()) {
			const key = `${target.network.uuid}:${target.chan.name.toLowerCase()}`;
			this.config.historyClearedAt = {...this.config.historyClearedAt, [key]: Date.now()};

			if (!Config.values.public) {
				this.manager.saveUser(this);
			}
		}

		target.chan.clearMessages();
		target.chan.unread = 0;
		target.chan.highlight = 0;
		target.chan.firstUnread = 0;

		this.emit("history:clear", {
			target: target.chan.id,
		});

		if (!target.chan.isLoggable()) {
			return;
		}

		for (const messageStorage of this.messageStorage) {
			messageStorage.deleteChannel(target.network, target.chan).catch((e) => log.error(e));
		}
	}

	/**
	 * Searches a page newest first, handing results over in batches as they
	 * are found; see ThreadedSqliteMessageStorage.searchStream. Resolves with
	 * the cursor for older results, null when there are none.
	 */
	get storageUnavailable() {
		return (
			this.messageProvider instanceof ThreadedSqliteMessageStorage &&
			this.messageProvider.unavailable
		);
	}

	get storageWriteStatus() {
		return this.messageProvider instanceof ThreadedSqliteMessageStorage
			? this.messageProvider.writeStatus
			: null;
	}

	async searchStream(
		request: Omit<SearchRequest, "id">,
		onResults: (results: Msg[]) => void,
		cancelled: () => boolean
	): Promise<SearchCursor | null> {
		if (
			!(this.messageProvider instanceof ThreadedSqliteMessageStorage) ||
			!this.messageProvider.isEnabled
		) {
			return null;
		}

		return this.messageProvider.searchStream(request, onResults, cancelled);
	}

	async search(query: SearchQuery): Promise<SearchResponse> {
		if (!this.messageProvider?.isEnabled) {
			return {
				...query,
				results: [],
			};
		}

		return this.messageProvider.search(query);
	}

	/**
	 * The slice of stored history around a point in time, for jumping to a
	 * message the client doesn't have loaded.
	 */
	/**
	 * The message a reply answers, for a reply whose parent the browser
	 * doesn't have loaded: from memory, else from storage.
	 */
	async getReplyParent(data: {target: number; msgid: string}): Promise<ReplyParent | null> {
		const target = this.find(data.target);

		if (!target || typeof data.msgid !== "string" || !data.msgid) {
			return null;
		}

		let parent: Msg | null = target.chan.findByMsgid(data.msgid) ?? null;

		if (!parent && this.messageProvider?.isEnabled) {
			try {
				parent = await this.messageProvider.getMessageByMsgid(
					target.network.uuid,
					target.chan.name,
					data.msgid
				);
			} catch (err) {
				log.error("Failed to look up a reply's parent:", String(err));
			}
		}

		return parent
			? {
					id: parent.id,
					time: new Date(parent.time).getTime(),
					nick: parent.from?.nick,
					text: replyPreviewText(parent.text),
				}
			: null;
	}

	/**
	 * Fetches a link preview for a message that has none, such as one from
	 * storage. Messages paged from storage aren't kept in memory, so it is
	 * looked up there by its id and time.
	 */
	async fetchLinkPreview(data: {
		target: number;
		msgId: number;
		time: number;
		link: string;
		quiet?: boolean;
	}) {
		const target = this.find(data.target);

		if (
			!target ||
			typeof data.msgId !== "number" ||
			typeof data.time !== "number" ||
			typeof data.link !== "string"
		) {
			return;
		}

		const {network, chan} = target;
		const key = messageKey({id: data.msgId, time: data.time});
		let msg = chan.messages.find((m) => messageKey(m) === key);

		if (!msg && this.messageProvider?.isEnabled && chan.isLoggable()) {
			try {
				const stored = await this.messageProvider.getMessagesBefore(
					network.uuid,
					chan.name,
					data.time,
					50,
					true
				);
				msg = stored.find((m) => messageKey(m) === key);
			} catch (err) {
				log.error(`Failed to find a message for its preview: ${String(err)}`);
			}
		}

		if (msg && [MessageType.MESSAGE, MessageType.ACTION].includes(msg.type)) {
			fetchRequestedPreview(this, chan, msg, data.link, data.quiet === true);
		}
	}

	async getMessagesAround(data: {target: number; time: number}) {
		const target = this.find(data.target);

		if (!target || !this.messageProvider?.isEnabled || typeof data.time !== "number") {
			return null;
		}

		try {
			const around = await this.messageProvider.getMessagesAround(
				target.network.uuid,
				target.chan.name,
				data.time,
				200
			);

			// The time tells the client which jump this answers
			return {chan: target.chan.id, time: data.time, ...around};
		} catch (err) {
			log.error("Failed to get messages around time:", String(err));
			return null;
		}
	}

	/**
	 * The next page of stored history going forward in time, for a client that
	 * is reading an old slice and scrolling towards the present.
	 */
	async getMessagesAfter(data: {target: number; afterTime: number}) {
		const target = this.find(data.target);

		if (!target || !this.messageProvider?.isEnabled || typeof data.afterTime !== "number") {
			return null;
		}

		// Room for rows sharing the anchor's millisecond, which the client drops
		const limit = this.historyBatchSizes().batchSize + 50;

		try {
			const messages = await this.messageProvider.getMessagesAfter(
				target.network.uuid,
				target.chan.name,
				data.afterTime,
				limit
			);

			return {
				chan: target.chan.id,
				messages,
				// A short read means this page reaches the newest stored message
				hasMore: messages.length >= limit,
			};
		} catch (err) {
			log.error("Failed to get messages after time:", String(err));
			return null;
		}
	}

	open(socketId: string, target: number) {
		// Due to how socket.io works internally, normal events may arrive later than
		// the disconnect event, and because we can't control this timing precisely,
		// process this event normally even if there is no attached client anymore.
		const attachedClient =
			this.attachedClients[socketId] ||
			({} as Record<string, (typeof this.attachedClients)[0]>);

		// Opening a window like settings
		if (target === null) {
			attachedClient.openChannel = -1;
			return;
		}

		const targetNetChan = this.find(target);

		if (!targetNetChan) {
			return;
		}

		targetNetChan.chan.unread = 0;
		targetNetChan.chan.highlight = 0;

		if (targetNetChan.chan.messages.length > 0) {
			targetNetChan.chan.firstUnread =
				targetNetChan.chan.messages[targetNetChan.chan.messages.length - 1].id;
		}

		// First open of a channel this session reads its stored history
		targetNetChan.chan.loadMessages(this, targetNetChan.network, true);

		if (attachedClient.visible !== false) {
			sendReadMarker(targetNetChan.network, targetNetChan.chan);
		}

		attachedClient.openChannel = targetNetChan.chan.id;
		this.lastActiveChannel = targetNetChan.chan.id;
		askForNames(this, targetNetChan.network, targetNetChan.chan);

		this.emit("open", targetNetChan.chan.id);
	}

	sortChannels(netid: SharedNetwork["uuid"], order: SharedChan["id"][]) {
		const network = _.find(this.networks, {uuid: netid});

		if (!network) {
			return;
		}

		// A channel the browser didn't list, e.g. joined meanwhile, goes last
		const position = (chan: Chan) => {
			const index = order.indexOf(chan.id);
			return index === -1 ? order.length : index;
		};

		network.channels.sort((a, b) => {
			// Always sort lobby to the top regardless of what the client has sent
			// Because there's a lot of code that presumes channels[0] is the lobby
			if (a.type === ChanType.LOBBY) {
				return -1;
			} else if (b.type === ChanType.LOBBY) {
				return 1;
			}

			return position(a) - position(b);
		});
		this.save();
		// Sync order to connected clients
		this.emit("sync_sort:channels", {
			network: network.uuid,
			order: network.channels.map((obj) => obj.id),
		});
	}

	sortNetworks(order: SharedNetwork["uuid"][]) {
		this.networks.sort((a, b) => order.indexOf(a.uuid) - order.indexOf(b.uuid));
		this.save();
		// Sync order to connected clients
		this.emit("sync_sort:networks", {
			order: this.networks.map((obj) => obj.uuid),
		});
	}

	names(data: {target: number}) {
		const target = this.find(data.target);

		if (!target) {
			return;
		}

		// Sends the list it has now; the full one follows as "users"
		askForNames(this, target.network, target.chan);

		this.emit("names", {
			id: target.chan.id,
			users: target.chan.getSortedUsers(target.network.irc),
			groups: target.chan.groups,
		});

		// Every browser of this user gets the reply, so a change made before it
		// needs no notice of its own anymore
		const held = this.usersNotices.get(target.chan.id);

		if (held) {
			held.pending = false;
		}
	}

	part(network: Network, chan: Chan) {
		if (chan.type === ChanType.QUERY) {
			network.removeMonitor(chan.name);
		}

		network.channels = _.without(network.channels, chan);
		this.mentions = this.mentions.filter((msg) => !(msg.chanId === chan.id));
		this.massEventAggregator.cleanup(chan.id);
		chan.destroy();
		this.save();
		this.emit("part", {
			chan: chan.id,
		});
	}

	async quit(signOut?: boolean) {
		this.unloaded.abort();
		this.storageCleaner?.stop();

		const sockets = this.manager.sockets.sockets;
		const room = sockets.adapter.rooms.get(this.id);

		if (room) {
			for (const user of room) {
				const socket = sockets.sockets.get(user);

				if (socket) {
					if (signOut) {
						socket.emit("sign-out");
					}

					socket.disconnect();
				}
			}
		}

		this.userIdentLookup.clear();

		this.usersNotices.forEach(({timer}) => clearTimeout(timer));
		this.usersNotices.clear();

		this.networks.forEach((network) => {
			network.quit();
			network.destroy(this);
		});

		this.bouncers.forEach((bouncer) => {
			bouncer.destroy();
		});

		const closed = await Promise.allSettled(
			this.messageStorage.map((storage) => storage.close())
		);
		const failures = closed.filter((result) => result.status === "rejected");

		if (failures.length) {
			throw new AggregateError(
				failures.map(({reason}) => reason as unknown),
				`Could not close message storage for ${this.name}: ${failures.map(({reason}) => String(reason)).join("; ")}`
			);
		}
	}

	/**
	 * Removes a network from this client. For a bouncer network, a removal the
	 * user asked for is remembered so syncing does not add it back; pass
	 * `internal` when the bouncer itself dropped the network.
	 */
	removeNetwork(
		network: Network,
		quitMessage?: string,
		opts: {internal?: boolean; silent?: boolean} = {}
	) {
		const parentBouncer =
			network.bouncerUuid && network.bouncerNetId
				? this.bouncers.find((b) => b.uuid === network.bouncerUuid)
				: undefined;

		if (parentBouncer && network.bouncerNetId) {
			parentBouncer.forgetChild(network.bouncerNetId, !opts.internal, {
				uuid: network.uuid,
				position: this.networks.indexOf(network),
			});
		}

		const chanIds = new Set(network.channels.map((chan) => chan.id));

		this.networks = _.without(this.networks, network);
		this.mentions = this.mentions.filter((msg) => !chanIds.has(msg.chanId));
		network.destroy(this);

		if (!opts.silent) {
			this.save();
		}

		this.emit("quit", {
			network: network.uuid,
		});

		network.quit(quitMessage);
		ClientCertificate.remove(network.uuid);

		if (parentBouncer && !opts.silent) {
			this.emitBouncers();
		}
	}

	emitBouncers() {
		this.emit(
			"bouncer:list",
			this.bouncers.map((b) => b.getFilteredClone(this))
		);
	}

	addBouncer(data: BouncerFormData): string | null {
		const bouncer = new Bouncer({
			name: data.name,
			host: data.host,
			port: data.port !== undefined ? parseInt(String(data.port), 10) : undefined,
			tls: data.tls !== undefined ? Boolean(data.tls) : true,
			rejectUnauthorized:
				data.rejectUnauthorized !== undefined ? Boolean(data.rejectUnauthorized) : true,
			username: data.username,
			password: data.password,
			authMethod: data.authMethod === "pass" ? "pass" : "sasl",
			clientId: data.clientId,
			syncMode: data.syncMode === "manual" ? "manual" : "auto",
		});

		const error = bouncer.validate();

		if (error) {
			return error;
		}

		this.bouncers.push(bouncer);

		for (const network of this.networks) {
			if (
				network.bouncerDetected &&
				network.host === bouncer.host &&
				network.port === bouncer.port
			) {
				network.bouncerDetected = false;
				this.emit("network:bouncer-detected", {
					network: network.uuid,
					detected: false,
				});
			}
		}

		this.save();
		this.emitBouncers();
		bouncer.connect(this);

		return null;
	}

	addBouncerNetwork(data: BouncerAddNetworkData): string | null {
		const bouncer = this.bouncers.find((b) => b.uuid === data.bouncerUuid);

		if (!bouncer) {
			return "Bouncer not found.";
		}

		return bouncer.addUpstreamNetwork(data);
	}

	attachBouncerNetwork(bouncerUuid: string, netId: string): string | null {
		const bouncer = this.bouncers.find((b) => b.uuid === bouncerUuid);

		if (!bouncer) {
			return "Bouncer not found.";
		}

		return bouncer.attachDiscoveredNetwork(this, netId);
	}

	changeBouncerNetwork(data: BouncerChangeNetworkData): string | null {
		const bouncer = this.bouncers.find((b) => b.uuid === data.bouncerUuid);

		if (!bouncer) {
			return "Bouncer not found.";
		}

		return bouncer.changeUpstreamNetwork(this, data);
	}

	detachBouncerNetwork(bouncerUuid: string, netId: string): boolean {
		const bouncer = this.bouncers.find((b) => b.uuid === bouncerUuid);

		if (!bouncer) {
			return false;
		}

		return bouncer.detachDiscoveredNetwork(this, netId);
	}

	// Signs in with the form's settings without saving them. Editing a bouncer
	// leaves the password blank, so the saved one is used then, but only for
	// the saved address: it must never go to a host the form names instead.
	// One test runs at a time; a new one cancels the last
	async testBouncer(
		data: BouncerFormData,
		onProgress?: (progress: BouncerTestResult) => void
	): Promise<BouncerTestResult> {
		this.bouncerTest?.abort();
		const controller = new AbortController();
		this.bouncerTest = controller;

		try {
			return await this.runBouncerTest(data, controller.signal, onProgress);
		} finally {
			if (this.bouncerTest === controller) {
				this.bouncerTest = null;
			}
		}
	}

	private async runBouncerTest(
		data: BouncerFormData,
		signal: AbortSignal,
		onProgress?: (progress: BouncerTestResult) => void
	): Promise<BouncerTestResult> {
		const saved =
			typeof data.uuid === "string" ? this.bouncers.find((b) => b.uuid === data.uuid) : null;
		const candidate = new Bouncer({
			name: data.name,
			host: data.host,
			port: data.port !== undefined ? parseInt(String(data.port), 10) : undefined,
			tls: data.tls !== undefined ? Boolean(data.tls) : true,
			rejectUnauthorized:
				data.rejectUnauthorized !== undefined ? Boolean(data.rejectUnauthorized) : true,
			username: data.username,
			password: data.password || "",
			authMethod: data.authMethod === "pass" ? "pass" : "sasl",
			clientId: data.clientId,
		});

		if (!candidate.password && saved) {
			if (!saved.sameAddress(candidate)) {
				return {done: true, ok: false, message: PASSWORD_FOR_NEW_ADDRESS, steps: []};
			}

			candidate.password = saved.password;
		}

		const error = candidate.validate();

		if (error) {
			return {done: true, ok: false, message: error, steps: []};
		}

		return candidate.test(undefined, undefined, onProgress, signal);
	}

	editBouncer(data: BouncerFormData & {uuid: string}): string | null {
		const bouncer = this.bouncers.find((b) => b.uuid === data.uuid);

		if (!bouncer) {
			return "Bouncer not found.";
		}

		const prev = bouncer.export();
		const nextTls = data.tls !== undefined ? Boolean(data.tls) : prev.tls;
		const nextPort =
			data.port !== undefined && data.port !== ""
				? parseInt(String(data.port), 10)
				: prev.port;
		const nextSyncMode: BouncerSyncMode =
			data.syncMode === "manual"
				? "manual"
				: data.syncMode === "auto"
					? "auto"
					: (prev.syncMode ?? "auto");

		const candidate = new Bouncer({
			uuid: prev.uuid,
			name: data.name !== undefined ? data.name : prev.name,
			host: data.host !== undefined ? data.host : prev.host,
			port: nextPort,
			tls: nextTls,
			rejectUnauthorized:
				data.rejectUnauthorized !== undefined
					? Boolean(data.rejectUnauthorized)
					: prev.rejectUnauthorized,
			username: data.username !== undefined ? data.username : prev.username,
			password: data.password || "",
			authMethod: data.authMethod !== undefined ? data.authMethod : prev.authMethod,
			clientId: data.clientId !== undefined ? data.clientId : prev.clientId,
			syncMode: nextSyncMode,
		});

		// The saved password stays with the saved address
		if (!candidate.password) {
			if (!bouncer.sameAddress(candidate)) {
				return PASSWORD_FOR_NEW_ADDRESS;
			}

			candidate.password = prev.password;
		}

		const error = candidate.validate();

		if (error) {
			return error;
		}

		const connectionChanged =
			candidate.host !== prev.host ||
			candidate.port !== prev.port ||
			candidate.tls !== prev.tls ||
			candidate.rejectUnauthorized !== prev.rejectUnauthorized ||
			candidate.username !== prev.username ||
			candidate.password !== prev.password ||
			candidate.authMethod !== prev.authMethod ||
			candidate.clientId !== prev.clientId;
		const syncModeChanged = nextSyncMode !== (prev.syncMode ?? "auto");

		bouncer.name = candidate.name;
		bouncer.host = candidate.host;
		bouncer.port = candidate.port;
		bouncer.tls = candidate.tls;
		bouncer.rejectUnauthorized = candidate.rejectUnauthorized;
		bouncer.username = candidate.username;
		bouncer.password = candidate.password;
		bouncer.authMethod = candidate.authMethod;
		bouncer.clientId = candidate.clientId;
		bouncer.syncMode = nextSyncMode;

		// The sync mode only decides what happens to networks the bouncer
		// lists later; the ones already listed keep whatever state they have.
		if (syncModeChanged) {
			const added = new Set(
				this.networks
					.filter((n) => n.bouncerUuid === bouncer.uuid && n.bouncerNetId)
					.map((n) => n.bouncerNetId as string)
			);

			bouncer.enabledNetIds.clear();
			bouncer.disabledNetIds.clear();

			for (const netId of nextSyncMode === "manual" ? added : bouncer.discovered.keys()) {
				if (nextSyncMode === "manual") {
					bouncer.enabledNetIds.add(netId);
				} else if (!added.has(netId)) {
					bouncer.disabledNetIds.add(netId);
				}
			}
		}

		this.save();
		this.emitBouncers();

		if (connectionChanged) {
			bouncer.updateChildNetworks(this);
			bouncer.connect(this);
		}

		return null;
	}

	removeBouncer(uuid: string): boolean {
		const bouncer = this.bouncers.find((b) => b.uuid === uuid);

		if (!bouncer) {
			return false;
		}

		bouncer.destroy();
		this.bouncers = this.bouncers.filter((b) => b.uuid !== uuid);

		const managed = this.networks.filter((n) => n.bouncerUuid === uuid);

		for (const network of managed) {
			this.removeNetwork(network, undefined, {internal: true, silent: true});
		}

		this.save();
		this.emitBouncers();

		return true;
	}

	clientAttach(socketId: string, token: string, visible?: boolean) {
		if (this.awayMessage && _.size(this.attachedClients) === 0) {
			this.networks.forEach((network) => {
				// Only remove away on client attachment if
				// there is no away message on this network
				if (network.irc && !network.awayMessage) {
					network.irc.raw("AWAY");
				}
			});
		}

		const openChannel = this.lastActiveChannel;
		this.attachedClients[socketId] = {token, openChannel};

		if (typeof visible === "boolean") {
			this.attachedClients[socketId].visible = visible;
		}
	}

	clientDetach(socketId: string) {
		delete this.attachedClients[socketId];

		if (this.awayMessage && _.size(this.attachedClients) === 0) {
			this.networks.forEach((network) => {
				// Only set away on client deattachment if
				// there is no away message on this network
				if (network.irc && !network.awayMessage) {
					network.irc.raw("AWAY", this.awayMessage);
				}
			});
		}
	}

	registerPushSubscription(
		session: {
			lastUse: number;
			ip: string;
			agent: string;
			pushSubscription?: ClientPushSubscription;
		},
		subscription: PushSubscriptionJSON,
		noSave = false
	) {
		if (
			!_.isPlainObject(subscription) ||
			typeof subscription.endpoint !== "string" ||
			!isAllowedPushEndpoint(subscription.endpoint) ||
			!_.isPlainObject(subscription.keys) ||
			!subscription.keys || // TS compiler doesn't understand isPlainObject
			typeof subscription.keys.p256dh !== "string" ||
			typeof subscription.keys.auth !== "string"
		) {
			session.pushSubscription = undefined;
			return;
		}

		const data = {
			endpoint: subscription.endpoint,
			keys: {
				p256dh: subscription.keys.p256dh,
				auth: subscription.keys.auth,
			},
		};

		session.pushSubscription = data;

		if (!noSave) {
			this.save();
		}

		return data;
	}

	unregisterPushSubscription(token: string) {
		if (!Object.prototype.hasOwnProperty.call(this.config.sessions, token)) {
			return;
		}

		this.config.sessions[token].pushSubscription = undefined;
		this.save();
	}

	save = _.debounce(
		function SaveClient(this: Client) {
			if (Config.values.public) {
				return;
			}

			this.manager.saveUser(this);
		},
		5000,
		{maxWait: 20000}
	);
}

export default Client;

// TODO: this should exist elsewhere?
export type IrcEventHandler = (
	this: Client,
	irc: NetworkWithIrcFramework["irc"],
	network: NetworkWithIrcFramework
) => void;

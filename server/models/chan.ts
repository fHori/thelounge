import _ from "lodash";
import log from "../log.js";
import Config from "../config.js";
import Helper from "../helper.js";
import User from "./user.js";
import Msg from "./msg.js";
import storage from "../plugins/storage.js";
import Client from "../client.js";
import Network from "./network.js";
import Prefix from "./prefix.js";
import {MessageType, SharedMsg} from "../../shared/types/msg.js";
import {ChanType, SpecialChanType, ChanState, UserGroup} from "../../shared/types/chan.js";
import {SharedNetworkChan} from "../../shared/types/network.js";
import {messageKey} from "../../shared/messageKey.js";
import {insertByTime} from "../../shared/insertByTime.js";
import {sendReadMarkerIfBeingRead} from "../plugins/readMarker.js";
import {chathistoryEnabled, requestHistory} from "../plugins/chathistory.js";
import {fillMentionedUsers} from "../plugins/mentionedUsers.js";

// Playback requestPlayback() holds until the channel is joined, by its start
const deferredPlayback = new WeakMap<Chan, number>();

// The first read of a channel's history takes only its newest rows: a quiet
// channel or a DM has each row on its own page of the database, so reading
// all of maxHistory on a cold disk took seconds (15s on a slow one). Older
// pages come from storage as the client scrolls back.
const firstLoadRows = 200;

// Most messages a reconnecting client is sent per channel. Past this many
// missed ones it gets the newest page instead and scrolls back for the rest.
const reconnectPageSize = 100;

const UNREAD_LOG_LIMIT = 10000;

// The messages that count as activity for sorting DMs, unlike joins and quits
const ACTIVITY_TYPES = new Set([MessageType.MESSAGE, MessageType.ACTION, MessageType.NOTICE]);

export type ChanConfig = {
	name: string;
	key?: string;
	muted?: boolean;
	pinned?: boolean;
	type?: string;
	lastActivity?: number;
};

class Chan {
	// TODO: don't force existence, figure out how to make TS infer it.
	id!: number;
	messages!: Msg[];
	name!: string;
	key!: string;
	topic!: string;
	firstUnread!: number;
	// Time in milliseconds up to which the IRC server says this buffer
	// was read (draft/read-marker), 0 when it never said.
	readMarker!: number;
	unread!: number;
	highlight!: number;
	// The messages counted in `unread`, oldest first. `messages` may not hold them all.
	unreadLog!: {time: number; highlight: boolean}[];
	users!: Map<string, User>;
	muted!: boolean;
	type!: ChanType;
	state!: ChanState;
	// Whether stored history has been pulled into memory (or is being pulled)
	// during this session. History is loaded on first open, not at startup.
	historyLoaded!: boolean;
	pinned!: boolean;
	// Time in milliseconds of the newest message, action or notice, which
	// the DM list sorts by. 0 when none has been seen.
	lastActivity!: number;

	isOnline?: boolean | null;
	userAway!: string | null;
	special?: SpecialChanType;
	data?: unknown;
	closed?: boolean;
	num_users?: number;
	groups?: UserGroup[];

	// The messages in `messages` that carry an IRCv3 msgid, by that id: how
	// replies find their parent, and how a message played back twice (by a
	// bouncer, after a reconnect) is told apart. Kept in step with
	// `messages` by the methods below, the only ones that change it.
	private byMsgid = new Map<string, Msg>();

	constructor(attr?: Partial<Chan>) {
		_.defaults(this, attr, {
			id: 0,
			messages: [],
			name: "",
			key: "",
			topic: "",
			type: ChanType.CHANNEL,
			state: ChanState.PARTED,
			firstUnread: 0,
			readMarker: 0,
			unread: 0,
			highlight: 0,
			unreadLog: [],
			users: new Map(),
			muted: false,
			pinned: false,
			lastActivity: 0,
			historyLoaded: false,
			userAway: null,
		});

		if (this.type === ChanType.QUERY) {
			this.isOnline = this.isOnline ?? null;
		}
	}

	/** Moves `lastActivity` up to `msg`, returns whether it moved */
	noteActivity(msg: Msg): boolean {
		if (!ACTIVITY_TYPES.has(msg.type)) {
			return false;
		}

		const time = msg.time.getTime();

		if (!(time > this.lastActivity)) {
			return false;
		}

		this.lastActivity = time;
		return true;
	}

	destroy() {
		this.dereferencePreviews(this.messages);
	}

	pushMessage(client: Client, msg: Msg, increasesUnread = false) {
		const chanId = this.id;
		msg.id = client.idMsg++;

		// If this channel is open in any of the clients, do not increase unread counter
		const isOpen = _.find(client.attachedClients, {openChannel: chanId}) !== undefined;

		if (msg.self) {
			// reset counters/markers when receiving self-/echo-message
			this.unread = 0;
			this.firstUnread = msg.id;
			this.highlight = 0;
		} else if (msg.time.getTime() <= this.readMarker) {
			// Already read on another client, typically history played back by a bouncer
		} else if (!isOpen) {
			if (!this.firstUnread) {
				this.firstUnread = msg.id;
			}

			if (increasesUnread || msg.highlight) {
				this.trimUnreadLog();
				this.unread++;
				this.unreadLog.push({time: msg.time.getTime(), highlight: !!msg.highlight});

				if (this.unreadLog.length > UNREAD_LOG_LIMIT) {
					this.unreadLog.shift();
				}
			}

			if (msg.highlight) {
				this.highlight++;
			}
		}

		if (this.noteActivity(msg) && this.type === ChanType.QUERY) {
			client.save();
		}

		client.emit("msg", {chan: chanId, msg, unread: this.unread, highlight: this.highlight});

		// Never store messages in public mode as the session
		// is completely destroyed when the page gets closed
		if (Config.values.public) {
			return;
		}

		// showInActive is only processed on "msg", don't need it on page reload
		if (msg.showInActive) {
			delete msg.showInActive;
		}

		this.writeUserLog(client, msg);

		if (Config.values.maxHistory >= 0 && this.messages.length > Config.values.maxHistory) {
			const deleted = this.messages.splice(
				0,
				this.messages.length - Config.values.maxHistory
			);
			this.forgetMsgids(deleted);

			// If maxHistory is 0, image would be dereferenced before client had a chance to retrieve it,
			// so for now, just don't implement dereferencing for this edge case.
			if (Config.values.maxHistory > 0) {
				this.dereferencePreviews(deleted);
			}
		}
	}

	// `unread` is reset in several places, the newest entries are the ones still unread
	trimUnreadLog() {
		const excess = this.unreadLog.length - this.unread;

		if (excess > 0) {
			this.unreadLog.splice(0, excess);
		}
	}

	dereferencePreviews(messages: Msg[]) {
		if (!Config.values.prefetch || !Config.values.prefetchStorage) {
			return;
		}

		messages.forEach((message) => {
			if (message.previews) {
				message.previews.forEach((preview) => {
					if (preview.thumb) {
						storage.dereference(preview.thumb);
						preview.thumb = "";
					}
				});
			}
		});
	}

	getSortedUsers(irc?: Network["irc"]) {
		const users = Array.from(this.users.values());

		if (!irc || !irc.network || !irc.network.options || !irc.network.options.PREFIX) {
			return users;
		}

		const userModeSortPriority = {};
		irc.network.options.PREFIX.forEach((prefix, index) => {
			userModeSortPriority[prefix.symbol] = index;
		});

		userModeSortPriority[""] = 99; // No mode is lowest

		// Lowercased once per user, not once per comparison
		return users
			.map((user) => ({user, mode: user.mode, nick: user.nick.toLowerCase()}))
			.sort((a, b) => {
				if (a.mode === b.mode) {
					return a.nick < b.nick ? -1 : 1;
				}

				return userModeSortPriority[a.mode] - userModeSortPriority[b.mode];
			})
			.map(({user}) => user);
	}

	findMessage(msgId: number) {
		return this.messages.find((message) => message.id === msgId);
	}

	findUser(nick: string) {
		return this.users.get(nick.toLowerCase());
	}

	getUser(nick: string) {
		return this.findUser(nick) || new User({nick}, new Prefix([]));
	}

	setUser(user: User) {
		this.users.set(user.nick.toLowerCase(), user);
	}

	removeUser(user: User) {
		this.users.delete(user.nick.toLowerCase());
	}

	/**
	 * The messages with an id above `lastMessage`, in channel order, or null
	 * when there are more than `limit` of them.
	 *
	 * Ids are not in channel order: a message a bouncer plays back late is
	 * put where its time belongs, but gets the next id. So the whole list is
	 * walked from the newest end until `limit` is exceeded.
	 */
	missedSince(lastMessage: number, limit: number): Msg[] | null {
		const missed: Msg[] = [];

		for (let i = this.messages.length - 1; i >= 0; i--) {
			const message = this.messages[i];

			if (message.id > lastMessage) {
				if (missed.length === limit) {
					return null;
				}

				missed.push(message);
			}
		}

		return missed.reverse();
	}

	/**
	 * Get a clean clone of this channel that will be sent to the client.
	 * This function performs manual cloning of channel object for
	 * better control of performance and memory usage.
	 *
	 * @param {(int|bool)} lastActiveChannel - Last known active user channel id (needed to control how many messages are sent)
	 *                                         If true, channel is assumed active.
	 * @param {int} lastMessage - Last message id seen by active client to avoid sending duplicates.
	 */
	getFilteredClone(
		lastActiveChannel?: number | boolean,
		lastMessage?: number
	): SharedNetworkChan {
		let msgs: SharedMsg[];
		let historySync: SharedNetworkChan["historySync"] = "reset";

		if (lastMessage !== undefined && lastMessage > -1) {
			// A reconnecting client: send what it missed, unless that is more
			// than a page. Then send the newest page in one piece instead, so
			// the client can replace what it holds without leaving a gap.
			const missed = this.missedSince(lastMessage, reconnectPageSize);

			if (missed) {
				msgs = missed;
				historySync = "delta";
			} else {
				msgs = this.messages.slice(-reconnectPageSize);
			}
		} else {
			// If channel is active, send up to 100 last messages, for all others send just 1
			// Client will automatically load more messages whenever needed based on last seen messages
			const messagesToSend =
				lastActiveChannel === true || this.id === lastActiveChannel ? 100 : 1;
			msgs = this.messages.slice(-messagesToSend);
		}

		return {
			id: this.id,
			messages: msgs,
			historySync,
			totalMessages: this.messages.length,
			historyLoaded: this.historyLoaded,
			name: this.name,
			key: this.key,
			topic: this.topic,
			firstUnread: this.firstUnread,
			unread: this.unread,
			highlight: this.highlight,
			muted: this.muted,
			type: this.type,
			state: this.state,
			pinned: this.pinned,
			lastActivity: this.lastActivity,

			isOnline: this.isOnline,
			userAway: this.userAway,
			special: this.special,
			data: this.data,
			closed: this.closed,
			num_users: this.num_users,
			groups: this.groups,
		};
		// TODO: funny array mutation below might need to be reproduced
		// static optionalProperties = ["userAway", "special", "data", "closed", "num_users"];
		// return Object.keys(this).reduce((newChannel, prop) => {
		// 	if (Chan.optionalProperties.includes(prop)) {
		// 		if (this[prop] !== undefined || (Array.isArray(this[prop]) && this[prop].length)) {
		// 			newChannel[prop] = this[prop];
		// 		}
		// 	}
	}

	writeUserLog(client: Client, msg: Msg) {
		insertByTime(this.messages, msg);
		this.rememberMsgids([msg]);
		this.storeMessage(client, msg);
	}

	/** The message in memory with this IRCv3 msgid, if there is one */
	findByMsgid(msgid: string): Msg | undefined {
		return this.byMsgid.get(msgid);
	}

	/**
	 * The message in memory that a line played back without a msgid repeats:
	 * same type, sender and text in the same second. soju's file store keeps
	 * neither msgids nor milliseconds. `skip` leaves out candidates that can't
	 * be the original, such as lines of the same playback.
	 */
	findSameLine(
		line: {type: MessageType; nick: string; text: string; time: number},
		skip?: (msg: Msg) => boolean
	): Msg | undefined {
		const second = Math.floor(line.time / 1000);
		const nick = line.nick.toLowerCase();

		// Sorted by time: walk back from the newest until before that second
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const msg = this.messages[i];
			const msgSecond = Math.floor(msg.time.getTime() / 1000);

			if (msgSecond < second) {
				break;
			}

			if (
				msgSecond === second &&
				msg.type === line.type &&
				msg.text === line.text &&
				msg.from?.nick?.toLowerCase() === nick &&
				!skip?.(msg)
			) {
				return msg;
			}
		}

		return undefined;
	}

	clearMessages() {
		this.dereferencePreviews(this.messages);
		this.messages = [];
		this.byMsgid.clear();
	}

	private rememberMsgids(messages: Msg[]) {
		for (const msg of messages) {
			if (msg.msgid) {
				this.byMsgid.set(msg.msgid, msg);
			}
		}
	}

	private forgetMsgids(messages: Msg[]) {
		for (const msg of messages) {
			if (msg.msgid && this.byMsgid.get(msg.msgid) === msg) {
				this.byMsgid.delete(msg.msgid);
			}
		}
	}

	/**
	 * Writes a message to message storage only, without adding it to the
	 * in-memory history.
	 */
	storeMessage(client: Client, msg: Msg) {
		// Are there any logs enabled
		if (client.messageStorage.length === 0) {
			return;
		}

		// Is this particular message or channel loggable
		if (!msg.isLoggable() || !this.isLoggable()) {
			// Because notices are nasty and can be shown in active channel on the client
			// if there is no open query, we want to always log notices in the sender's name
			if (msg.type === MessageType.NOTICE && msg.showInActive) {
				this.name = msg.from.nick || ""; // TODO: check if || works
			} else {
				return;
			}
		}

		// Find the parent network where this channel is in
		const target = client.find(this.id);

		if (!target) {
			return;
		}

		for (const messageStorage of client.messageStorage) {
			messageStorage.index(target.network, this, msg).catch((e) => log.error(e));
		}
	}

	/**
	 * Pulls this channel's stored history into memory, once per session.
	 *
	 * `lazy` is the first-open path for a channel that existed at startup. It
	 * never asks the bouncer for playback: requestPlayback() already did when
	 * the connection registered. Neither does `fromPlayback`, for a query that
	 * a line played back by the bouncer opened.
	 */
	loadMessages(client: Client, network: Network, lazy = false, fromPlayback = false) {
		if (this.historyLoaded) {
			return;
		}

		if (!this.isLoggable()) {
			return;
		}

		if (!network.irc) {
			// Network created, but misconfigured
			log.warn(
				`Failed to load messages for ${client.name}, network ${network.name} is not initialized.`
			);
			return;
		}

		// Set before the read resolves so a second open() can't start another one
		this.historyLoaded = true;

		const askBouncer = !lazy && !fromPlayback && supportsPlayback(network);

		if (!client.messageProvider) {
			if (askBouncer) {
				// if we do have a message provider we might be able to only fetch partial history,
				// so delay the cap in this case.
				requestBouncerHistory(client, this, network, 0);
			}

			return;
		}

		const limit = Math.min(historyLimit(), firstLoadRows);

		client.messageProvider
			.getMessages(
				network,
				this,
				(maxId) => {
					client.idMsg = Math.max(client.idMsg, maxId + 1);
				},
				limit
			)
			.then((stored) => {
				if (stored.length === 0) {
					if (askBouncer) {
						requestBouncerHistory(client, this, network, 0);
					}

					if (lazy) {
						// Tell clients there is nothing older, they assume
						// there might be until the first load reports back.
						// What arrived since startup may not be written yet:
						// send it, a client may hold only the newest of it.
						const toSend = this.messages.slice(-100);

						client.emit("more", {
							chan: this.id,
							messages: toSend,
							totalMessages: this.messages.length,
							hasMore: this.messages.length > toSend.length,
						});
					}

					return;
				}

				// Messages that arrived since startup are already in memory
				// and, being logged, are part of what was just read back.
				const inMemory = new Set(this.messages.map(messageKey));
				const fromBefore = stored.filter((m) => !inMemory.has(messageKey(m)));
				// So are the messages a mass event summary in memory stands for
				const covered = client.massEventAggregator.coveredByMassEvent(this);
				const messages = fromBefore.filter((m) => !covered(m));

				// Stored before the user list was there
				fillMentionedUsers(this, messages);

				Helper.unshiftMany(this.messages, messages);
				this.rememberMsgids(messages);

				// Seeds it for a DM saved before it was tracked
				const before = this.lastActivity;
				messages.forEach((m) => this.noteActivity(m));

				if (this.lastActivity !== before && this.type === ChanType.QUERY) {
					client.save();
				}

				if (!this.firstUnread) {
					this.firstUnread = this.messages[this.messages.length - 1].id;
				}

				if (lazy) {
					// The buffer was opened before its history was in memory
					sendReadMarkerIfBeingRead(client, network, this);
				}

				// Only the newest page goes to the client, it pages back
				// through the rest when scrolling up. The page includes
				// what arrived since startup: a client that loaded while
				// another buffer was open got only the newest of those, and
				// drops the ones it already has.
				const toSend = this.messages.slice(-100);

				client.emit("more", {
					chan: this.id,
					messages: toSend,
					totalMessages: this.messages.length,
					// Anything older than what is sent here is still reachable,
					// either from memory or straight from storage
					hasMore: this.messages.length > toSend.length || stored.length >= limit,
				});

				if (askBouncer) {
					// From before the line that opened this query, if one did:
					// it may already be stored, and the gap is before it
					const newest = fromBefore[fromBefore.length - 1];
					requestBouncerHistory(client, this, network, newest?.time.getTime() ?? 0);
				}
			})
			.catch((err: Error) => {
				// Let a later open() try again
				this.historyLoaded = false;
				log.error(`Failed to load messages for ${client.name}: ${err.toString()}`);
			});
	}

	/**
	 * Asks the bouncer (ZNC playback or IRCv3 chathistory) for what it kept
	 * since the newest message we hold, to fill the gap while The Lounge was
	 * stopped or disconnected. Runs on every registration for the channels
	 * already in the list; channels added after that ask from loadMessages().
	 * Replayed messages we already have are dropped by msgid and messageKey.
	 *
	 * Only messages from before `connectedAt` count: the bouncer's join burst
	 * for this connection may be stored before storage is read, and would make
	 * the gap look filled.
	 *
	 * Resolves to the time of that newest message, if there is one.
	 */
	async requestPlayback(
		client: Client,
		network: Network,
		connectedAt: number
	): Promise<number | undefined> {
		if (!this.isLoggable() || !supportsPlayback(network)) {
			return undefined;
		}

		let newest: Msg | undefined;

		try {
			if (client.messageProvider) {
				[newest] = await client.messageProvider.getMessagesBefore(
					network.uuid,
					this.name,
					connectedAt,
					1
				);
			} else {
				newest = _.findLast(this.messages, (m) => m.time.getTime() < connectedAt);
			}
		} catch (err) {
			log.error(`Failed to read the newest message of ${this.name}: ${String(err)}`);
		}

		const from = newest?.time.getTime() ?? 0;

		// A server keeps no chathistory for channels we aren't in (Ergo fails
		// the request), and those are joined one by one after registration:
		// ask once rejoined. A bouncer is in them already, and so is ZNC.
		if (
			this.type === ChanType.CHANNEL &&
			this.state !== ChanState.JOINED &&
			!network.serverOptions.software.bouncer &&
			!network.irc?.network.cap.isEnabled("znc.in/playback")
		) {
			deferredPlayback.set(this, from);
		} else if (network.irc?.connected) {
			// The connection may have dropped while storage was read
			requestBouncerHistory(client, this, network, from);
		}

		return from || undefined;
	}

	/** Asks for the history requestPlayback() held back until we joined. */
	requestDeferredPlayback(client: Client, network: Network) {
		const from = deferredPlayback.get(this);

		if (from === undefined) {
			return;
		}

		deferredPlayback.delete(this);

		if (network.irc?.connected && supportsPlayback(network)) {
			requestBouncerHistory(client, this, network, from);
		}
	}

	isLoggable() {
		return this.type === ChanType.CHANNEL || this.type === ChanType.QUERY;
	}

	setMuteStatus(muted: boolean) {
		this.muted = !!muted;
	}
}

// Mirrors the row limit SqliteMessageStorage.getMessages() applies
function historyLimit() {
	return Config.values.maxHistory < 0 ? 100000 : Config.values.maxHistory;
}

function supportsPlayback(network: Network) {
	return (
		network.irc?.network.cap.isEnabled("znc.in/playback") === true ||
		chathistoryEnabled(network.irc)
	);
}

// `from` is in ms, 0 for everything the bouncer has
function requestBouncerHistory(client: Client, channel: Chan, network: Network, from: number) {
	if (!network.irc) {
		throw new Error(
			`requestBouncerHistory: no irc field on network "${network.name}", this is a bug`
		);
	}

	from = Math.max(from, client.getHistoryClearedAt(network, channel));

	if (network.irc.network.cap.isEnabled("znc.in/playback")) {
		// ZNC takes whole seconds
		const seconds = Math.floor(from / 1000).toString();
		network.irc.raw("ZNC", "*playback", "PLAY", channel.name, seconds);
		return;
	}

	requestHistory(network, channel.name, from);
}

export default Chan;

export type Channel = Chan;

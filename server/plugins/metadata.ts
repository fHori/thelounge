import type Client from "../client.js";
import type Network from "../models/network.js";
import Msg from "../models/msg.js";
import {ChanType} from "../../shared/types/chan.js";
import {isExperimentalEnabled} from "../../shared/experimental.js";
import {
	avatarUrl,
	cleanText,
	ChannelMetadata,
	foldName,
	MetadataState,
	MetadataUpdate,
	UserMetadata,
	userTextFields,
	VALUE_LIMITS,
} from "../../shared/metadata.js";
import avatars from "./metadataAvatars.js";
import {namesPending} from "./lazyNames.js";

// IRCv3 metadata (draft/metadata-2; Ergo also offers it as draft/metadata-3
// with the same messages). The server keeps what it hears for users it shares
// a channel or a query with, and tells the browsers a cleaned view of it.

export const METADATA_CAPS = ["draft/metadata-3", "draft/metadata-2"];
export const METADATA_EXPERIMENT = "experimentalMetadata";
// Display setting: off, no avatars are fetched or shown for this user
export const METADATA_AVATARS_SETTING = "showAvatars";

// Most wanted first: max-subs may cut the list short
export const SUBSCRIBE_KEYS = [
	"avatar",
	"display-name",
	"pronouns",
	"status",
	"bot",
	"homepage",
	"color",
];

const VALID_KEY = /^[a-z0-9_./-]+$/;
const NICK_LIKE = /^[^\s,*?!@#&:][^\s,*?!@]{0,63}$/;

const UPDATE_MS = 250;
const LOOKUP_AGAIN_MS = 10 * 60 * 1000;
// How long to keep someone we share no channel with and don't monitor: nothing
// says when they leave, and someone else may take the nick
const UNSEEN_MS = 10 * 60 * 1000;
const LOOKUPS_PER_MINUTE = 20;
const SYNC_ATTEMPTS = 5;
const SYNC_MAX_DELAY_S = 120;
const ECHO_MS = 5000;

export type MetadataCapInfo = {
	beforeConnect: boolean;
	maxSubs: number | null;
	maxKeys: number | null;
	maxValueBytes: number | null;
};

/** The capability's value: "before-connect,max-subs=100,max-keys=20" */
export function parseMetadataCap(value: string | undefined | null): MetadataCapInfo {
	const info: MetadataCapInfo = {
		beforeConnect: false,
		maxSubs: null,
		maxKeys: null,
		maxValueBytes: null,
	};

	const number = (text: string | undefined) => {
		if (text === undefined || !/^\d+$/.test(text)) {
			return null;
		}

		return parseInt(text, 10);
	};

	for (const token of (value || "").split(",")) {
		const [name, text] = token.split("=", 2);

		switch (name) {
			case "before-connect":
				info.beforeConnect = true;
				break;
			case "max-subs":
				info.maxSubs = number(text);
				break;
			case "max-keys":
				info.maxKeys = number(text);
				break;
			case "max-value-bytes":
				info.maxValueBytes = number(text);
				break;
		}
	}

	return info;
}

/**
 * Whether a metadata capability means anything can be set. A bouncer (soju)
 * offers it on every network, and says max-keys=0 where the server has none.
 */
export const metadataOffered = (value: string | undefined | null) =>
	parseMetadataCap(value).maxKeys !== 0;

/** The keys to SUB, within max-subs. With no limit given, all of them. */
export function keysToSubscribe(info: MetadataCapInfo) {
	return info.maxSubs === null ? SUBSCRIBE_KEYS.slice() : SUBSCRIBE_KEYS.slice(0, info.maxSubs);
}

/**
 * The capability request filter: neither metadata capability unless the
 * experiment is on, and then only one, the newer if both are offered.
 */
export function filterMetadataCaps(
	requested: string[],
	available: Map<string, string> | undefined,
	enabled: boolean
) {
	const rest = requested.filter((name) => !METADATA_CAPS.includes(name));

	if (!enabled || !available) {
		return rest;
	}

	const wanted = METADATA_CAPS.find((name) => requested.includes(name) && available.has(name));

	return wanted ? [...rest, wanted] : rest;
}

type Irc = NonNullable<Network["irc"]>;

export function enabledMetadataCap(irc: Irc | undefined) {
	const cap = irc?.network?.cap;

	if (!cap) {
		return null;
	}

	return METADATA_CAPS.find((name) => cap.isEnabled(name)) ?? null;
}

export function metadataEnabled(client: Client) {
	return isExperimentalEnabled(client.config.clientSettings, METADATA_EXPERIMENT);
}

export function avatarsWanted(client: Client) {
	return (
		metadataEnabled(client) && client.config.clientSettings[METADATA_AVATARS_SETTING] !== false
	);
}

type Entry = {name: string; values: Record<string, string>};

export class NetworkMetadata {
	users = new Map<string, Entry>();
	channels = new Map<string, Entry>();
	subscribed = new Set<string>();

	// Sync-later retries by folded target
	syncAttempts = new Map<string, number>();
	syncTimers = new Map<string, ReturnType<typeof setTimeout>>();

	// Lazy lookups: when each nick was last asked about, and recent requests
	lookedUp = new Map<string, number>();
	lookupTimes: number[] = [];

	// Users we may not see leaving, by folded nick, and until when to keep them
	unseen = new Map<string, number>();
	unseenTimer: ReturnType<typeof setTimeout> | null = null;
	// Queries forgotten when they went offline, asked about once they are back
	offline = new Set<string>();

	// A /metadata command's replies are shown until then, for that target
	echo: {until: number; target: string; chanId: number} | null = null;

	// Folded names the browsers have yet to hear about
	changedUsers = new Set<string>();
	changedChannels = new Set<string>();
	updateTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(public casemapping = "rfc1459") {}

	fold(name: string) {
		return foldName(name, this.casemapping);
	}

	same(a: string, b: string) {
		return this.fold(a) === this.fold(b);
	}

	/** Stores one key; value null removes it. Returns whether anything changed. */
	set(target: string, key: string, value: string | null, isChannel: boolean) {
		const map = isChannel ? this.channels : this.users;
		const folded = this.fold(target);
		let entry = map.get(folded);

		if (value === null) {
			if (!entry || !(key in entry.values)) {
				return false;
			}

			delete entry.values[key];

			if (Object.keys(entry.values).length === 0) {
				map.delete(folded);
			}
		} else {
			if (!entry) {
				entry = {name: target, values: {}};
				map.set(folded, entry);
			}

			entry.name = target;

			if (entry.values[key] === value) {
				return false;
			}

			// Kept a little longer than shown, so cleaning still sees where it ends
			entry.values[key] = value.slice(0, (VALUE_LIMITS[key] ?? 256) * 4);
		}

		(isChannel ? this.changedChannels : this.changedUsers).add(folded);
		return true;
	}

	rename(oldNick: string, newNick: string) {
		const from = this.fold(oldNick);
		const to = this.fold(newNick);
		const entry = this.users.get(from);

		this.lookedUp.delete(from);

		if (!entry) {
			// A stale entry under the new nick belonged to someone else
			if (this.users.delete(to)) {
				this.changedUsers.add(to);
			}

			return;
		}

		this.users.delete(from);
		entry.name = newNick;
		this.users.set(to, entry);
		this.changedUsers.add(from);
		this.changedUsers.add(to);
	}

	removeUser(nick: string) {
		const folded = this.fold(nick);
		this.lookedUp.delete(folded);

		if (this.users.delete(folded)) {
			this.changedUsers.add(folded);
		}
	}

	renameChannel(oldName: string, newName: string) {
		const from = this.fold(oldName);
		const to = this.fold(newName);
		const entry = this.channels.get(from);

		if (!entry) {
			return;
		}

		this.channels.delete(from);
		entry.name = newName;
		this.channels.set(to, entry);
		this.changedChannels.add(from);
		this.changedChannels.add(to);
	}

	removeChannel(name: string) {
		const folded = this.fold(name);

		if (this.channels.delete(folded)) {
			this.changedChannels.add(folded);
		}
	}

	/** Whether a lookup of `nick` may be sent now; counts it if so */
	allowLookup(nick: string, now = Date.now()) {
		const folded = this.fold(nick);
		const last = this.lookedUp.get(folded);

		if (last !== undefined && now - last < LOOKUP_AGAIN_MS) {
			return false;
		}

		this.lookupTimes = this.lookupTimes.filter((t) => now - t < 60 * 1000);

		if (this.lookupTimes.length >= LOOKUPS_PER_MINUTE) {
			return false;
		}

		this.lookupTimes.push(now);
		this.lookedUp.set(folded, now);
		return true;
	}

	/** Delay in ms before the next SYNC of `target`, or null to give up */
	nextSyncDelay(target: string, retryAfter: number | null) {
		const folded = this.fold(target);
		const attempt = (this.syncAttempts.get(folded) ?? 0) + 1;

		if (attempt > SYNC_ATTEMPTS) {
			return null;
		}

		this.syncAttempts.set(folded, attempt);
		const backoff = Math.min(5 * 2 ** (attempt - 1), SYNC_MAX_DELAY_S);
		const seconds = Math.min(Math.max(retryAfter ?? backoff, 1), SYNC_MAX_DELAY_S);

		return seconds * 1000;
	}

	synced(target: string) {
		this.syncAttempts.delete(this.fold(target));
	}

	clearTimers() {
		this.syncTimers.forEach((timer) => clearTimeout(timer));
		this.syncTimers.clear();

		if (this.updateTimer) {
			clearTimeout(this.updateTimer);
			this.updateTimer = null;
		}

		if (this.unseenTimer) {
			clearTimeout(this.unseenTimer);
			this.unseenTimer = null;
		}
	}

	reset() {
		this.clearTimers();
		this.users.clear();
		this.channels.clear();
		this.subscribed.clear();
		this.syncAttempts.clear();
		this.lookedUp.clear();
		this.unseen.clear();
		this.offline.clear();
		this.lookupTimes = [];
		this.echo = null;
		this.changedUsers.clear();
		this.changedChannels.clear();
	}
}

const states = new WeakMap<Network, NetworkMetadata>();

export function metadataFor(network: Network) {
	let state = states.get(network);
	const casemapping = String(network.irc?.network?.supports?.("CASEMAPPING") || "rfc1459");

	if (!state) {
		state = new NetworkMetadata(casemapping);
		states.set(network, state);
	} else if (state.casemapping !== casemapping && state.users.size === 0) {
		state.casemapping = casemapping;
	}

	return state;
}

export function isChannelName(network: Network, name: string) {
	return network.serverOptions.CHANTYPES.includes(name[0]);
}

export function sharesChannel(network: Network, nick: string) {
	return network.channels.some((chan) => chan.type === ChanType.CHANNEL && !!chan.findUser(nick));
}

function hasQuery(network: Network, nick: string) {
	return network.channels.some(
		(chan) => chan.type === ChanType.QUERY && chan.name.toLowerCase() === nick.toLowerCase()
	);
}

/** With user lists loaded on open: some channel's list isn't loaded yet */
function hasUnknownUsers(network: Network) {
	return network.channels.some((chan) => namesPending(network, chan));
}

/** Whether `nick` shares a channel with us (or may do), or has a query open */
export function isRelevantUser(network: Network, nick: string) {
	return sharesChannel(network, nick) || hasQuery(network, nick) || hasUnknownUsers(network);
}

/** Forgets `nick` after a while, unless something will tell when they leave */
export function watchUnseen(client: Client, network: Network, nick: string) {
	const state = metadataFor(network);
	const folded = state.fold(nick);

	if (
		!state.users.has(folded) ||
		state.unseen.has(folded) ||
		state.same(nick, network.irc?.user?.nick ?? network.nick) ||
		sharesChannel(network, nick)
	) {
		return;
	}

	state.unseen.set(folded, Date.now() + UNSEEN_MS);
	state.unseenTimer ??= setTimeout(() => forgetUnseen(client, network), UNSEEN_MS);
}

function forgetUnseen(client: Client, network: Network) {
	const state = metadataFor(network);
	const now = Date.now();
	state.unseenTimer = null;

	for (const [folded, until] of state.unseen) {
		// Set in this order, so the rest are later
		if (until > now) {
			state.unseenTimer ??= setTimeout(() => forgetUnseen(client, network), until - now);
			break;
		}

		state.unseen.delete(folded);
		const nick = state.users.get(folded)?.name;

		if (!nick || sharesChannel(network, nick)) {
			continue;
		}

		if (
			hasUnknownUsers(network) ||
			network.monitorList.some((monitored) => state.same(monitored, nick))
		) {
			// userOffline() is told, unless they are taken off the list first
			watchUnseen(client, network, nick);
			continue;
		}

		state.removeUser(nick);
		scheduleUpdate(client, network);

		if (hasQuery(network, nick)) {
			lookupUser(client, network, nick);
		}
	}
}

/** MONITOR says `nick` left: whoever has the nick next may be someone else */
export function userOffline(client: Client, network: Network, nick: string) {
	const state = metadataFor(network);

	if (state.users.has(state.fold(nick)) && !sharesChannel(network, nick)) {
		state.removeUser(nick);
		state.offline.add(state.fold(nick));
		scheduleUpdate(client, network);
	}
}

export function userOnline(client: Client, network: Network, nick: string) {
	const state = metadataFor(network);

	if (state.offline.delete(state.fold(nick)) && hasQuery(network, nick)) {
		lookupUser(client, network, nick);
	}
}

/** Lets the avatar store know which copies are shown, and update those who see one */
export function trackAvatars(clients: () => Client[]) {
	const eachEntry = (
		fn: (
			url: string,
			client: Client,
			network: Network,
			folded: string,
			channel: boolean
		) => void
	) => {
		for (const client of clients()) {
			if (!avatarsWanted(client)) {
				continue;
			}

			for (const network of client.networks) {
				const state = states.get(network);

				for (const map of state ? [state.users, state.channels] : []) {
					for (const [folded, entry] of map) {
						const url = avatarUrl(entry.values.avatar);

						if (url) {
							fn(url, client, network, folded, map === state!.channels);
						}
					}
				}
			}
		}
	};

	avatars.inUse = () => {
		const urls = new Set<string>();
		eachEntry((url) => urls.add(url));
		return urls;
	};

	avatars.replaced = (replaced) =>
		eachEntry((url, client, network, folded, channel) => {
			if (url === replaced) {
				const state = metadataFor(network);
				(channel ? state.changedChannels : state.changedUsers).add(folded);
				scheduleUpdate(client, network);
			}
		});
}

function userView(client: Client, network: Network, entry: Entry): UserMetadata | null {
	const view = userTextFields(entry.values);

	if (avatarsWanted(client)) {
		const url = avatarUrl(entry.values.avatar);

		if (url) {
			const folded = metadataFor(network).fold(entry.name);
			const path = avatars.get(url, () => markUser(client, network, folded));

			if (path) {
				view.avatar = path;
			}
		}
	}

	return Object.keys(view).length ? view : null;
}

function channelView(client: Client, network: Network, entry: Entry): ChannelMetadata | null {
	const view: ChannelMetadata = {};
	const displayName = cleanText(entry.values["display-name"], VALUE_LIMITS["display-name"]);

	if (displayName) {
		view.displayName = displayName;
	}

	if (avatarsWanted(client)) {
		const url = avatarUrl(entry.values.avatar);

		if (url) {
			const folded = metadataFor(network).fold(entry.name);
			const path = avatars.get(url, () => {
				metadataFor(network).changedChannels.add(folded);
				scheduleUpdate(client, network);
			});

			if (path) {
				view.avatar = path;
			}
		}
	}

	return Object.keys(view).length ? view : null;
}

function markUser(client: Client, network: Network, folded: string) {
	metadataFor(network).changedUsers.add(folded);
	scheduleUpdate(client, network);
}

/** Everything known on `network`, for a browser that just connected */
export function metadataState(client: Client, network: Network): MetadataState {
	const state = metadataFor(network);
	const result: MetadataState = {
		network: network.uuid,
		casemapping: state.casemapping,
		users: {},
		channels: {},
	};

	for (const [folded, entry] of state.users) {
		const view = userView(client, network, entry);

		if (view) {
			result.users[folded] = view;
		}
	}

	for (const [folded, entry] of state.channels) {
		const view = channelView(client, network, entry);

		if (view) {
			result.channels[folded] = view;
		}
	}

	return result;
}

/** Sends the browsers what changed, at most every UPDATE_MS */
export function scheduleUpdate(client: Client, network: Network) {
	const state = metadataFor(network);

	if (state.updateTimer) {
		return;
	}

	state.updateTimer = setTimeout(() => {
		state.updateTimer = null;
		flushUpdate(client, network);
	}, UPDATE_MS);
}

export function flushUpdate(client: Client, network: Network) {
	const state = metadataFor(network);

	if (state.changedUsers.size === 0 && state.changedChannels.size === 0) {
		return;
	}

	const update: MetadataUpdate = {network: network.uuid, users: {}, channels: {}};

	for (const folded of state.changedUsers) {
		const entry = state.users.get(folded);
		update.users[folded] = entry ? userView(client, network, entry) : null;
	}

	for (const folded of state.changedChannels) {
		const entry = state.channels.get(folded);
		update.channels[folded] = entry ? channelView(client, network, entry) : null;
	}

	state.changedUsers.clear();
	state.changedChannels.clear();

	if (metadataEnabled(client)) {
		client.emit("metadata:update", update);
	}
}

/** Asks for a user's keys, when not known and not asked about recently */
export function lookupUser(client: Client, network: Network, nick: string) {
	const irc = network.irc;
	const state = metadataFor(network);

	if (
		!metadataEnabled(client) ||
		!irc?.connection?.connected ||
		!enabledMetadataCap(irc) ||
		state.subscribed.size === 0 ||
		!NICK_LIKE.test(nick) ||
		state.same(nick, irc.user.nick) ||
		state.users.has(state.fold(nick))
	) {
		return false;
	}

	if (!state.allowLookup(nick)) {
		return false;
	}

	irc.raw("METADATA", nick, "GET", ...state.subscribed);
	return true;
}

/** Shows the replies to a /metadata command in `chanId` for a few seconds */
export function expectReplies(network: Network, target: string, chanId: number) {
	metadataFor(network).echo = {until: Date.now() + ECHO_MS, target, chanId};
}

/** Whether a FAIL METADATA should be shown: only while a /metadata command waits */
export function metadataErrorsWanted(network: Network) {
	const echo = metadataFor(network).echo;
	return !!echo && Date.now() < echo.until;
}

export function echoReply(
	client: Client,
	network: Network,
	target: string,
	key: string,
	value: string | null
) {
	const state = metadataFor(network);
	const echo = state.echo;

	if (!echo || Date.now() >= echo.until) {
		return;
	}

	const own = network.irc?.user?.nick ?? network.nick;
	const wanted = echo.target === "*" ? own : echo.target;

	if (state.fold(wanted) !== state.fold(target === "*" ? own : target)) {
		return;
	}

	const found = client.find(echo.chanId);
	const chan = found ? found.chan : network.getLobby();
	const shown = cleanText(value ?? "", 400);

	chan.pushMessage(
		client,
		new Msg({
			text:
				value === null
					? `${target === "*" ? own : target}: ${key} is not set`
					: `${target === "*" ? own : target}: ${key} = ${shown ?? ""}`,
		}),
		true
	);
}

export function isValidKey(key: string) {
	return VALID_KEY.test(key);
}

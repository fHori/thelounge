import type Network from "../models/network.js";

// IRCv3 chathistory: the bouncer (soju) keeps the history and hands out pages
// of it on request. https://ircv3.net/specs/extensions/chathistory
export const CHATHISTORY_CAPS = ["draft/chathistory", "chathistory"];

// Lines per request, lowered to the server's ISUPPORT CHATHISTORY limit
const PAGE_SIZE = 100;

// A gap of more than this many full pages is left to scrolling back in the
// bouncer's own client: this is to catch up after a restart, not to mirror it
const MAX_PAGES = 10;

// Targets with something new while disconnected, asked for in one go
const TARGETS_LIMIT = 100;

// Start of the last TARGETS request, which its reply doesn't repeat
const targetsSince = new WeakMap<Network, number>();

type Pending = {pages: number; limit: number};

// Requests waiting for their batch, by casemapped target: soju names the
// batch after the target as it stores it, which is lowercase
const pending = new WeakMap<Network, Map<string, Pending>>();

type Irc = NonNullable<Network["irc"]>;

export function chathistoryEnabled(irc: Irc | undefined) {
	const cap = irc?.network?.cap;

	if (!cap) {
		return false;
	}

	return CHATHISTORY_CAPS.some((name) => cap.isEnabled(name));
}

/**
 * The capability request filter: with chathistory on offer, znc.in/playback
 * is not asked for. Ergo offers both, and so does ZNC with the znc-ircv3
 * chathistory module next to the playback module; chathistory is the better
 * of the two on either, and stock ZNC never offers it.
 */
export function preferChathistory(requested: string[]) {
	if (CHATHISTORY_CAPS.some((name) => requested.includes(name))) {
		return requested.filter((name) => name !== "znc.in/playback");
	}

	return requested;
}

export function pageSize(irc: Irc) {
	const advertised = Number(irc.network.supports("CHATHISTORY"));

	// Missing, 0 (no limit) or junk
	if (!Number.isFinite(advertised) || advertised <= 0) {
		return PAGE_SIZE;
	}

	return Math.min(PAGE_SIZE, advertised);
}

function timestamp(ms: number) {
	return `timestamp=${new Date(ms).toISOString()}`;
}

function pendingFor(network: Network) {
	let map = pending.get(network);

	if (!map) {
		map = new Map();
		pending.set(network, map);
	}

	return map;
}

/**
 * Asks for the lines of `target` after `after` (ms), or its newest page when
 * there is nothing to start from. Further pages follow from onHistoryBatch().
 */
export function requestHistory(network: Network, target: string, after: number) {
	const irc = network.irc;

	if (!irc || !chathistoryEnabled(irc)) {
		return;
	}

	const limit = pageSize(irc);
	pendingFor(network).set(target.toLowerCase(), {pages: 1, limit});

	if (after > 0) {
		irc.raw("CHATHISTORY", "AFTER", target, timestamp(after), String(limit));
	} else {
		irc.raw("CHATHISTORY", "LATEST", target, "*", String(limit));
	}
}

/**
 * A chathistory batch ended. A full page means there may be more after its
 * last line: ask for the next one.
 */
export function onHistoryBatch(
	network: Network,
	target: string,
	lastTime: number | undefined,
	count: number
) {
	const map = pending.get(network);
	const key = target.toLowerCase();
	const request = map?.get(key);

	if (!map || !request) {
		return;
	}

	const irc = network.irc;

	if (
		!irc?.connected ||
		count < request.limit ||
		!lastTime ||
		request.pages >= MAX_PAGES ||
		!chathistoryEnabled(irc)
	) {
		map.delete(key);
		return;
	}

	request.pages++;
	irc.raw("CHATHISTORY", "AFTER", target, timestamp(lastTime), String(request.limit));
}

/** A request for a channel renamed before its batch came keeps paging on. */
export function renameRequest(network: Network, oldName: string, newName: string) {
	const map = pending.get(network);
	const request = map?.get(oldName.toLowerCase());

	if (map && request) {
		map.delete(oldName.toLowerCase());
		map.set(newName.toLowerCase(), request);
	}
}

export function forgetRequests(network: Network) {
	pending.delete(network);
}

/**
 * Asks which targets had lines after `since`, to find private conversations
 * that started while The Lounge was away.
 */
export function requestTargets(network: Network, since: number) {
	const irc = network.irc;

	if (!irc || !chathistoryEnabled(irc) || since <= 0) {
		return;
	}

	targetsSince.set(network, since);

	// Lines arriving from now on come in live, a day ahead covers clock skew
	const until = Date.now() + 24 * 60 * 60 * 1000;
	irc.raw("CHATHISTORY", "TARGETS", timestamp(since), timestamp(until), String(TARGETS_LIMIT));
}

/**
 * The reply to requestTargets(). Channels we have, and private conversations
 * we have open, asked for their own history on connect. Channels we are not
 * in are left alone. The rest are private conversations started while The
 * Lounge was away: their lines create the query as they come in, with the
 * nick as written instead of the lowercase one soju lists.
 */
export function onTargetsBatch(network: Network, targets: string[]) {
	const irc = network.irc;
	const since = targetsSince.get(network);
	targetsSince.delete(network);

	if (!irc?.connected || !since) {
		return;
	}

	const advertised = irc.network.supports("CHANTYPES");
	const chanTypes = typeof advertised === "string" && advertised ? advertised : "#&";
	const ownNick = irc.user.nick.toLowerCase();

	for (const target of targets) {
		if (
			!target ||
			chanTypes.includes(target[0]) ||
			target.toLowerCase() === ownNick ||
			network.getChannel(target)
		) {
			continue;
		}

		requestHistory(network, target, since);
	}
}

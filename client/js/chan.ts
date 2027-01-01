import {markRaw, reactive} from "vue";
import {ClientChan, ClientMessage, ClientNetwork, HistorySlice} from "./types";
import {SharedNetworkChan} from "../../shared/types/network";
import {SharedMsg, MessageType} from "../../shared/types/msg";
import {ChanType} from "../../shared/types/chan";
import {messageKey} from "../../shared/messageKey";
import {insertByTime} from "../../shared/insertByTime";
import {extractInputHistory} from "./helpers/inputHistory";
import drafts from "./drafts";

/**
 * Opts a message out of Vue's deep reactivity. Call this on every message
 * before it is put into a channel's `messages` array.
 *
 * Messages do not change once created, yet a reactive message costs a proxy
 * plus dependency tracking for every field any computed reads, which adds up
 * to ~1 KB and a slower list rebuild per loaded message. The one part that is
 * mutated in place is `previews` (shown/hidden state, late arriving link
 * previews), so that array is kept reactive explicitly.
 */
export function markMsgRaw<T extends SharedMsg>(msg: T): T {
	if (msg.previews) {
		msg.previews = reactive(msg.previews);
	}

	return markRaw(msg);
}

export function markMsgsRaw<T extends SharedMsg>(msgs: T[]): T[] {
	for (const msg of msgs) {
		markMsgRaw(msg);
	}

	return msgs;
}

/**
 * Prepends messages the channel doesn't hold yet, ignoring the rest.
 *
 * History can reach the client twice (a page it asked for and the page the
 * server sends when it first reads a channel from storage), so everything is
 * matched by id and time (see messageKey). Prepending happens in slices because `unshift(...items)`
 * throws once `items` is larger than the engine's argument limit, which is
 * as low as 65k in some browsers.
 */
export function prependMessages(channel: ClientChan, incoming: SharedMsg[]): number {
	const known = new Set<string>();

	for (const message of channel.messages) {
		known.add(messageKey(message));
	}

	const fresh = markMsgsRaw(incoming.filter((m) => !known.has(messageKey(m))));
	const chunkSize = 10000;

	for (let end = fresh.length; end > 0; end -= chunkSize) {
		channel.messages.unshift(...fresh.slice(Math.max(0, end - chunkSize), end));
	}

	return fresh.length;
}

function appendMessages(channel: ClientChan, incoming: SharedMsg[]): number {
	const known = new Set(channel.messages.map(messageKey));
	const fresh = markMsgsRaw(incoming.filter((m) => !known.has(messageKey(m))));
	const chunkSize = 10000;

	for (let start = 0; start < fresh.length; start += chunkSize) {
		channel.messages.push(...fresh.slice(start, start + chunkSize));
	}

	return fresh.length;
}

/**
 * Leaves out the live mass event summaries whose messages are among the stored
 * rows they are about to be shown with.
 *
 * The messages a summary stands for are written to storage but never sent
 * live, and the summary itself is only held in memory. Stored rows that reach
 * the present therefore hold the individual messages of a summary that is
 * also in the live list. The stored rows win, as they are what any later
 * reload shows. A summary counts as covered once the newest message it
 * describes falls within the stored rows; older ones it describes are then
 * stored too and come with scrolling up.
 */
export function withoutCoveredSummaries<T extends SharedMsg>(stored: SharedMsg[], live: T[]): T[] {
	if (stored.length === 0) {
		return live;
	}

	let oldest = Infinity;
	let newest = -Infinity;

	for (const m of stored) {
		const time = new Date(m.time).getTime();
		oldest = Math.min(oldest, time);
		newest = Math.max(newest, time);
	}

	return live.filter((m) => {
		const summary = m.type === MessageType.MASS_EVENT && m.massEventSummary;

		if (!summary) {
			return true;
		}

		const end = new Date(summary.endTime).getTime();
		return !(end >= oldest && end <= newest);
	});
}

// How many live messages a history slice holds on to before giving up and
// leaving them to be read back from storage
const maxBufferedLive = 500;

/**
 * Puts the stored messages around some point in time on screen, for jumping to
 * a message that isn't loaded.
 *
 * If they connect to what is already loaded they are simply added to it.
 * Otherwise they replace it and the channel becomes a history slice: a window
 * into the past that can be extended in both directions, and that live
 * messages stay out of until it has been extended all the way to the present.
 */
export function showMessagesAround(
	channel: ClientChan,
	data: {messages: SharedMsg[]; hasMoreBefore: boolean; hasMoreAfter: boolean}
): void {
	if (data.messages.length === 0) {
		return;
	}

	endHistoryRequest(channel);

	const loaded = new Set(channel.messages.map(messageKey));
	const firstLoaded = data.messages.findIndex((m) => loaded.has(messageKey(m)));

	if (firstLoaded >= 0 && !channel.historySlice) {
		// The target was older than everything loaded, so what comes before
		// the loaded messages sits directly in front of them. Stored rows
		// past that point that aren't loaded are not added among them: they
		// are rows a live mass event summary already stands for.
		prependMessages(channel, data.messages.slice(0, firstLoaded));
	} else if (!data.hasMoreAfter) {
		// Reaches the newest stored message: this is the present, keep
		// anything newer that is only in memory
		const fetched = new Set(data.messages.map(messageKey));
		const newer = withoutCoveredSummaries(
			data.messages,
			(channel.historySlice?.live || channel.messages).filter(
				(m) => !fetched.has(messageKey(m))
			)
		);

		channel.messages = markMsgsRaw(data.messages).concat(newer);
		channel.historySlice = undefined;
	} else {
		channel.messages = markMsgsRaw(data.messages);
		channel.historySlice = {hasNewer: true, loadingNewer: false, live: [], liveDropped: false};
	}

	channel.storageHistoryCursor = undefined;
	channel.moreHistoryAvailable = data.hasMoreBefore;
}

/**
 * Extends a history slice towards the present with the next page from storage.
 * Once storage has nothing newer, the live messages collected meanwhile are
 * added and the channel is a normal, live one again.
 */
export function showMessagesAfter(
	channel: ClientChan,
	data: {messages: SharedMsg[]; hasMore: boolean}
): void {
	const slice = channel.historySlice;

	if (!slice) {
		return;
	}

	slice.loadingNewer = false;
	const added = appendMessages(channel, data.messages);

	if (data.hasMore) {
		// Nothing new in a full page would mean asking for it again forever
		slice.hasNewer = added > 0;
		return;
	}

	if (slice.liveDropped) {
		// Live messages were dropped since this page was requested, they are
		// in storage by now: ask again
		return;
	}

	appendMessages(channel, withoutCoveredSummaries(channel.messages, slice.live));
	channel.historySlice = undefined;
}

/**
 * Takes a message that arrived live. Returns false when the channel is showing
 * a history slice, in which case the message is held back instead of shown.
 */
export function receiveLiveMessage(channel: ClientChan, message: SharedMsg): boolean {
	const slice = channel.historySlice;

	if (!slice) {
		insertByTime(channel.messages, markMsgRaw(message));
		return true;
	}

	insertByTime(slice.live, markMsgRaw(message));

	if (slice.live.length > maxBufferedLive) {
		slice.live = [];
		slice.liveDropped = true;
		slice.hasNewer = true;
	}

	return false;
}

/**
 * Puts in the nicks the server found in messages once it had the user list.
 * Messages aren't reactive, so each is replaced for it to be drawn again.
 */
export function setMentionedUsers(
	channel: ClientChan,
	found: {id: number; time: number; users: string[]}[]
): void {
	const byId = new Map(found.map((entry) => [entry.id, entry]));

	for (const messages of [channel.messages, channel.historySlice?.live ?? []]) {
		messages.forEach((message, i) => {
			const entry = byId.get(message.id);

			// Ids repeat across history, the time says which message it is
			if (entry && new Date(message.time).getTime() === entry.time) {
				messages[i] = markMsgRaw({...message, users: entry.users});
			}
		});
	}
}

/**
 * Brings a channel up to date with what the server sent on reconnect.
 *
 * A "delta" is what was missed while disconnected. Those messages are taken
 * like live ones that arrived late: each goes where its time puts it (a
 * bouncer may have played older ones back meanwhile), and a channel showing
 * a history slice keeps them aside for when it reaches the present.
 *
 * A "reset" is the newest page, sent when too much was missed. It replaces
 * the messages held, and the storage cursor that pointed below them. A
 * history slice stays on screen, its live messages are dropped instead and
 * come back from storage.
 */
export function applyReconnectHistory(
	channel: ClientChan,
	shared: Pick<SharedNetworkChan, "messages" | "historySync" | "historyLoaded" | "totalMessages">
): void {
	const slice = channel.historySlice;

	if (shared.historySync === "delta") {
		const held = new Set(channel.messages.map(messageKey));

		for (const message of slice?.live || []) {
			held.add(messageKey(message));
		}

		for (const message of shared.messages) {
			if (!held.has(messageKey(message))) {
				receiveLiveMessage(channel, message);
			}
		}

		return;
	}

	if (slice) {
		slice.live = [];
		slice.liveDropped = true;
		slice.hasNewer = true;
		return;
	}

	channel.messages = markMsgsRaw(shared.messages);
	channel.storageHistoryCursor = undefined;
	channel.moreHistoryAvailable =
		!shared.historyLoaded || shared.totalMessages > shared.messages.length;
}

/**
 * The highest message id the client holds, for the server to send what
 * came after it on reconnect, or -1 when it holds none.
 *
 * This is not the id of the last message in each list: a message played
 * back by a bouncer is put where its time belongs, but has a newer id.
 */
export function newestMessageId(networks: ClientNetwork[]): number {
	let newest = -1;

	for (const network of networks) {
		for (const channel of network.channels) {
			for (const message of channel.messages) {
				newest = Math.max(newest, message.id);
			}

			for (const message of channel.historySlice?.live || []) {
				newest = Math.max(newest, message.id);
			}
		}
	}

	return newest;
}

type PendingJump = {
	channel: ClientChan;
	time: number;
	timer: ReturnType<typeof setTimeout>;
	onCancel?: () => void;
};

// Jumps waiting for the server to send the history around their target, by
// channel id. An answer is only applied while its jump is still waiting:
// one that arrives after the user went elsewhere would replace what the
// channel shows with an old slice.
const pendingJumps = new Map<number, PendingJump>();

let nextHistoryRequest = 1;

/**
 * Records that a page of older messages is asked for, and returns the id to
 * send along. The server sends it back, so the page is only added while the
 * channel still shows what it was asked for: whatever replaces or shortens the
 * messages gives the request up.
 */
export function startHistoryRequest(channel: ClientChan): number {
	channel.historyRequest = nextHistoryRequest++;
	channel.historyLoading = true;
	return channel.historyRequest;
}

/** Whether a page of older messages is the one the channel waits for. */
export function isHistoryRequest(channel: ClientChan, request: number): boolean {
	return channel.historyRequest === request;
}

/** Ends the request for older messages, answered or given up. */
export function endHistoryRequest(channel: ClientChan): void {
	channel.historyRequest = undefined;
	channel.historyLoading = pendingJumps.has(channel.id);
}

/** The same for the next page of a history slice towards the present. */
export function startNewerRequest(slice: HistorySlice): number {
	slice.newerRequest = nextHistoryRequest++;
	slice.loadingNewer = true;
	// Whatever arrived live up to now is in storage and comes with this page
	slice.liveDropped = false;
	return slice.newerRequest;
}

/**
 * Takes the request an answer from the server is for. Returns false when the
 * slice it was for is gone, and the answer is to be ignored.
 */
export function takeNewerRequest(channel: ClientChan, request: number | undefined): boolean {
	const slice = channel.historySlice;

	if (!slice || slice.newerRequest === undefined || slice.newerRequest !== request) {
		return false;
	}

	slice.newerRequest = undefined;
	slice.loadingNewer = false;
	return true;
}

// How long a jump waits for its answer
export const pendingJumpTimeout = 30 * 1000;

/**
 * Records that the history around `time` was asked for to jump to a message
 * in `channel`. Replaces a jump already waiting there. `onCancel` runs when
 * the jump is given up rather than answered.
 */
export function startPendingJump(channel: ClientChan, time: number, onCancel?: () => void): void {
	cancelPendingJump(channel.id);

	const timer = setTimeout(() => cancelPendingJump(channel.id), pendingJumpTimeout);
	pendingJumps.set(channel.id, {channel, time, timer, onCancel});
	channel.historyLoading = true;
}

/**
 * Gives up the jump waiting in a channel, if any: its answer will be ignored.
 */
export function cancelPendingJump(chanId: number): void {
	const pending = pendingJumps.get(chanId);

	if (!pending) {
		return;
	}

	clearTimeout(pending.timer);
	pendingJumps.delete(chanId);
	pending.channel.historyLoading = pending.channel.historyRequest !== undefined;
	pending.onCancel?.();
}

/**
 * Gives up every waiting jump, for when the connection to the server is lost.
 */
export function cancelAllPendingJumps(): void {
	for (const chanId of [...pendingJumps.keys()]) {
		cancelPendingJump(chanId);
	}
}

/**
 * Gives up every history request still waiting for an answer, for when the
 * connection to the server is lost. Their answers won't come, and a channel
 * left loading can't ask for older messages again.
 */
export function cancelAllHistoryRequests(networks: ClientNetwork[]): void {
	cancelAllPendingJumps();

	for (const network of networks) {
		for (const channel of network.channels) {
			endHistoryRequest(channel);

			// A history slice outlives the reconnect, its request doesn't
			if (channel.historySlice) {
				channel.historySlice.newerRequest = undefined;
				channel.historySlice.loadingNewer = false;
			}
		}
	}
}

/**
 * Takes the jump an answer from the server is for. Returns false when no jump
 * for that channel and time is waiting any more, and the answer is to be
 * ignored.
 */
export function takePendingJump(chanId: number, time: number | undefined): boolean {
	const pending = pendingJumps.get(chanId);

	if (!pending || pending.time !== time) {
		return false;
	}

	clearTimeout(pending.timer);
	pendingJumps.delete(chanId);
	pending.channel.historyLoading = pending.channel.historyRequest !== undefined;
	return true;
}

/**
 * Drops a history slice. The channel is left empty and has to be filled with
 * the latest messages again by asking the server for them.
 */
export function leaveHistorySlice(channel: ClientChan): void {
	if (!channel.historySlice) {
		return;
	}

	endHistoryRequest(channel);
	channel.historySlice = undefined;
	channel.messages = [];
	channel.storageHistoryCursor = undefined;
	channel.moreHistoryAvailable = true;
}

/**
 * Drops the oldest messages beyond `limit`. They are paged back in from the
 * server when scrolled to, and a jump fetches the history around any message,
 * so there is no reason to hold more than what is likely to be looked at.
 *
 * A history slice is never trimmed: its messages are a window into the past
 * that the user is reading, not the newest part of the channel.
 */
export function trimMessages(channel: ClientChan, limit: number): void {
	if (channel.historySlice || limit <= 0 || channel.messages.length <= limit) {
		return;
	}

	endHistoryRequest(channel);
	channel.messages.splice(0, channel.messages.length - limit);
	channel.storageHistoryCursor = undefined;
	channel.moreHistoryAvailable = true;
}

/**
 * How many messages a channel keeps once a live message arrived in it, 0 for
 * no limit.
 */
export function liveMessageLimit(channel: ClientChan, isActiveChannel: boolean): number {
	if (!isActiveChannel) {
		// Nobody is looking at it, keep about what opening it shows
		return 100;
	}

	if (channel.scrolledToBottom) {
		// One history page holds up to 1000 messages when status messages
		// are condensed or hidden
		return 1500;
	}

	// The user is reading older messages (possibly a message jumped to),
	// leave them alone
	return 0;
}

export function toClientChan(shared: SharedNetworkChan, networkUuid?: string): ClientChan {
	const history: string[] = [""].concat(extractInputHistory(shared.messages, 99));
	// filter the unused vars
	const {
		messages,
		...props
	}: Partial<Pick<SharedNetworkChan, "historySync">> & Omit<SharedNetworkChan, "historySync"> =
		shared;
	// Only means something for a channel being merged on reconnect
	delete props.historySync;
	const channel: ClientChan = {
		...props,
		editTopic: false,
		pendingMessage: networkUuid ? drafts.load(networkUuid, shared) : "",
		inputHistoryPosition: 0,
		historyLoading: false,
		scrolledToBottom: true,
		typingNicks: [],
		users: [],
		usersOutdated: shared.type === ChanType.CHANNEL ? true : false,
		// The server reads stored history when a channel is first opened.
		// Until then it can't tell how much there is, so assume there is more.
		moreHistoryAvailable:
			!shared.historyLoaded || shared.totalMessages > shared.messages.length,
		inputHistory: history,
		replyingTo: null,
		messages: sharedMsgToClientMsg(messages),
		// Initialize groups for reactivity (will be populated by SPGROUPS)
		groups: shared.groups || undefined,
	};
	return channel;
}

function sharedMsgToClientMsg(shared: SharedMsg[]): ClientMessage[] {
	// TODO: this is a stub for now, we will want to populate client specific stuff here
	return markMsgsRaw(shared);
}

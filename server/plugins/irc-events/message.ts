import Msg from "../../models/msg.js";
import LinkPrefetch from "./link.js";
import {cleanIrcMessage, replyPreviewText} from "../../../shared/irc.js";
import Client, {IrcEventHandler} from "../../client.js";
import Chan from "../../models/chan.js";
import User from "../../models/user.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";
import {bridgedSender} from "../../../shared/shoutbox-bridge/sender.js";
import {MessageEventArgs} from "irc-framework";
import {requestReadMarker, scheduleReadMarker, wasReadElsewhere} from "../readMarker.js";
import {chathistoryEnabled} from "../chathistory.js";

// A channel name a tag may name: one of the server's channel prefixes, no
// spaces, commas or control characters (https://modern.ircdocs.horse/#channels)
export function isChannelName(name: string, chantypes: string[] | undefined) {
	return (
		name.length > 1 &&
		name.length <= 200 &&
		(chantypes?.length ? chantypes : ["#", "&"]).includes(name[0]) &&
		!/[\s,\p{Cc}]/u.test(name)
	);
}

// The nick of whoever relayed a message, from the draft/relaymsg tag
export function isRelayerNick(nick: string) {
	return nick.length > 0 && nick.length <= 64 && !/[\s,\p{Cc}]/u.test(nick);
}

const nickRegExp = /(?:\x03[0-9]{1,2}(?:,[0-9]{1,2})?)?([\p{Letter}\p{Number}_[\]\\`^{|}-]+)/gu;

type HandleInput = {
	nick: string;
	hostname: string;
	ident: string;
	target: string;
	type: MessageType;
	time?: number;
	text?: string;
	from_server?: boolean;
	message: string;
	group?: string;
	tags?: {[key: string]: string};
	msgid?: string;
	/** https://ircv3.net/specs/client-tags/channel-context */
	channelContext?: string;
	/** The same tag under its draft name, only shown on the query */
	draftChannelContext?: string;
	/** https://ircv3.net/specs/extensions/relaymsg */
	relayedBy?: string;
	/** https://ircv3.net/specs/client-tags/reply */
	replyTo?: string;
	multiline?: boolean;
	batch?: Batch;
};

type Batch = {id?: string; type?: string; parent?: Batch | null};

// The chathistory batch a line was played back in, directly or as part of a
// multiline message in one
function chathistoryBatch(batch?: Batch | null): Batch | undefined {
	if (batch?.type === "chathistory") {
		return batch;
	}

	return batch?.parent?.type === "chathistory" ? batch.parent : undefined;
}

function isChathistory(batch?: Batch | null) {
	return chathistoryBatch(batch) !== undefined;
}

// Messages played back without a msgid, by the id of the batch that brought
// them: two identical lines of one playback in the same second are both real.
// A reconnect can reuse an id, which only lets a repeat through.
const playedBackIn = new WeakMap<Msg, string>();

function convertForHandle(type: MessageType, data: MessageEventArgs): HandleInput {
	return {
		...data,
		type: type,
		msgid: data.tags?.msgid,
		channelContext: data.tags?.["+channel-context"],
		draftChannelContext: data.tags?.["+draft/channel-context"],
		relayedBy: data.tags?.["draft/relaymsg"] ?? data.tags?.relaymsg,
		// +draft/reply is the tag's name from before the spec was ratified
		replyTo: data.tags?.["+reply"] ?? data.tags?.["+draft/reply"],
		multiline: data.multiline,
		batch: (data as {batch?: Batch}).batch,
	};
}

export default <IrcEventHandler>function (this: Client, irc, network) {
	irc.on("notice", (data) => {
		handleMessage.call(this, convertForHandle(MessageType.NOTICE, data));
	});

	irc.on("action", (data) => {
		handleMessage.call(this, convertForHandle(MessageType.ACTION, data));
	});

	irc.on("privmsg", (data) => {
		handleMessage.call(this, convertForHandle(MessageType.MESSAGE, data));
	});

	irc.on("wallops", (data) => {
		data.from_server = true;
		handleMessage.call(this, convertForHandle(MessageType.WALLOPS, data));
	});

	function handleMessage(this: Client, data: HandleInput) {
		let chan: Chan | undefined;
		let from: User;
		let highlight = false;
		let showInActive = false;
		const self = data.nick === irc.user.nick;

		// Some servers send messages without any nickname
		if (!data.nick) {
			data.from_server = true;
			data.nick = data.hostname || network.host;
		}

		// Check if the sender is in our ignore list
		const shouldIgnore = !self && network.isIgnoredUser(data);

		// Server messages that aren't targeted at a channel go to the server window
		if (
			data.from_server &&
			(!data.target ||
				!network.getChannel(data.target) ||
				network.getChannel(data.target)?.type !== ChanType.CHANNEL)
		) {
			chan = network.getLobby();
			from = chan.getUser(data.nick);
		} else {
			if (shouldIgnore) {
				return;
			}

			let target = data.target;

			// If the message is targeted at us, use sender as target instead
			if (target.toLowerCase() === irc.user.nick.toLowerCase()) {
				target = data.nick;
			}

			// +channel-context: route private messages to the specified channel
			// https://ircv3.net/specs/client-tags/channel-context
			if (data.channelContext && target === data.nick) {
				const contextChan = network.getChannel(data.channelContext);

				// Only from someone in that channel, so a stranger can't make a
				// private message look like it was said there
				if (
					contextChan &&
					contextChan.type === ChanType.CHANNEL &&
					contextChan.findUser(data.nick)
				) {
					chan = contextChan;
				}
			}

			if (!chan) {
				chan = network.getChannel(target);
			}

			if (typeof chan === "undefined") {
				// Send notices that are not targeted at us into the server window
				if (data.type === MessageType.NOTICE) {
					showInActive = true;
					chan = network.getLobby();
				} else {
					chan = this.createChannel({
						type: ChanType.QUERY,
						name: target,
					});

					this.emit("join", {
						network: network.uuid,
						chan: chan.getFilteredClone(true),
						shouldOpen: false,
						index: network.addChannel(chan),
					});
					this.save();
					// A played back line asked for the history it is part of
					chan.loadMessages(this, network, false, isChathistory(data.batch));
					// Started while The Lounge was away, it may have been read elsewhere
					requestReadMarker(network, chan);
				}
			}

			from = chan.getUser(data.nick);

			// Query messages (unless self or muted) always highlight
			if (chan.type === ChanType.QUERY) {
				highlight = !self;
			} else if (chan.type === ChanType.CHANNEL) {
				from.lastMessage = data.time || Date.now();
			}
		}

		// ZNC playback starts at whole seconds. Discard any earlier messages from
		// the same second as the clear, including playback already in flight.
		if (
			data.time &&
			(irc.network.cap.isEnabled("znc.in/playback") || chathistoryEnabled(irc)) &&
			data.time <= this.getHistoryClearedAt(network, chan)
		) {
			return;
		}

		// A message we already have, played back again by a bouncer after a
		// reconnect. Storage ignores these too, for channels whose history
		// isn't in memory yet.
		if (data.msgid && chan.findByMsgid(data.msgid)) {
			return;
		}

		// The same, from a bouncer that plays lines back without their msgid
		// and to the second (soju's file store). Matched by sender and text.
		const playback = data.msgid ? undefined : chathistoryBatch(data.batch)?.id;

		if (
			playback &&
			data.time &&
			chan.findSameLine(
				{type: data.type, nick: data.nick, text: data.message, time: data.time},
				(candidate) => playedBackIn.get(candidate) === playback
			)
		) {
			return;
		}

		// https://ircv3.net/specs/extensions/bot-mode
		if (data.tags && "bot" in data.tags) {
			from.isBot = true;
		}

		// msg is constructed down here because `from` is being copied in the constructor
		const msg = new Msg({
			type: data.type,
			time: data.time ? new Date(data.time) : undefined,
			text: data.message,
			self: self,
			from: from,
			highlight: highlight,
			users: [],
			msgid: data.msgid,
			replyTo: data.replyTo,
			multiline: data.multiline,
		});

		// The channel a private message is about, shown on it as a link
		const context = data.draftChannelContext ?? data.channelContext;

		if (
			chan.type === ChanType.QUERY &&
			context &&
			isChannelName(context, network.serverOptions.CHANTYPES)
		) {
			msg.channelContext = context;
		}

		if (data.relayedBy && isRelayerNick(data.relayedBy)) {
			msg.relayedBy = data.relayedBy;
		}

		if (data.replyTo && chan) {
			const parentMsg = chan.findByMsgid(data.replyTo);

			if (parentMsg) {
				msg.replyToNick = parentMsg.from?.nick;
				msg.replyToText = replyPreviewText(parentMsg.text);

				// Replies to our own messages should highlight like a mention
				if (parentMsg.self && !msg.self) {
					msg.highlight = true;
				}
			}
		}

		if (showInActive) {
			msg.showInActive = true;
		}

		// remove IRC formatting for custom highlight testing
		const cleanMessage = cleanIrcMessage(data.message);

		// Self messages in channels are never highlighted
		// Non-self messages are highlighted as soon as the nick is detected
		if (!msg.highlight && !msg.self) {
			msg.highlight = network.highlightRegex?.test(data.message);

			// If we still don't have a highlight, test against custom highlights:
			// the user's global ones (unless this network opts out), then its own
			if (!msg.highlight && this.highlightRegex && !network.ignoreGlobalHighlights) {
				msg.highlight = this.highlightRegex.test(cleanMessage);
			}

			if (!msg.highlight && network.customHighlightRegex) {
				msg.highlight = network.customHighlightRegex.test(cleanMessage);
			}
		}

		// if highlight exceptions match, global or for this network, do not highlight at all
		if (msg.highlight && this.highlightExceptionRegex?.test(cleanMessage)) {
			msg.highlight = false;
		}

		if (msg.highlight && network.customHighlightExceptionRegex?.test(cleanMessage)) {
			msg.highlight = false;
		}

		// Nobody on the ignore lists, global or for this network, highlights:
		// by nick or as a bridged sender
		const ignoreLists = [this.highlightIgnoreMatcher, network.highlightIgnoreMatcher].filter(
			(list): list is NonNullable<typeof list> => !!list
		);

		if (msg.highlight && ignoreLists.length) {
			const bridged =
				msg.type === MessageType.MESSAGE || msg.type === MessageType.ACTION
					? bridgedSender(msg, network.getTrackerInfo(), chan)
					: undefined;
			const ignored = (nick?: string) => ignoreLists.some((list) => list(nick));

			if (ignored(msg.from?.nick) || (bridged && ignored(bridged.nick))) {
				msg.highlight = false;
			}
		}

		if (data.group) {
			msg.statusmsgGroup = data.group;
		}

		let match: RegExpExecArray | null;

		while ((match = nickRegExp.exec(data.message))) {
			if (chan.findUser(match[1])) {
				msg.users.push(match[1]);
			}
		}

		// No prefetch URLs unless are simple MESSAGE or ACTION types
		if ([MessageType.MESSAGE, MessageType.ACTION].includes(data.type)) {
			LinkPrefetch(this, chan, msg, cleanMessage);
		}

		if (playback) {
			playedBackIn.set(msg, playback);
		}

		chan.pushMessage(this, msg, !msg.self);

		// Read as it arrives when the buffer is open, the marker follows
		scheduleReadMarker(this, network, chan);

		// Same messages the client notifies about with "Notify for all messages" on
		const notify =
			msg.highlight ||
			(!msg.self &&
				msg.type === MessageType.MESSAGE &&
				this.config.clientSettings.notifyAllMessages === true);

		// Do not send notifications if the channel is muted, for messages older than
		// 15 minutes (znc buffer for example) or ones already read on another client
		if (
			!chan.muted &&
			notify &&
			(!data.time || data.time > Date.now() - 900000) &&
			!wasReadElsewhere(chan, msg)
		) {
			let title = chan.name;
			// Notifications are single line, so preview the first line that has text
			let body = cleanMessage.includes("\n")
				? (cleanMessage.split("\n").find((line) => line.trim().length > 0) ?? cleanMessage)
				: cleanMessage;

			if (msg.type === MessageType.ACTION) {
				// For actions, do not include colon in the message
				body = `${data.nick} ${body}`;
			} else if (chan.type !== ChanType.QUERY) {
				// In channels, prepend sender nickname to the message
				body = `${data.nick}: ${body}`;
			}

			// If a channel is active on any this, highlight won't increment and notification will say (0 mention)
			if (chan.highlight > 0) {
				title += ` (${chan.highlight} ${
					chan.type === ChanType.QUERY ? "new message" : "mention"
				}${chan.highlight > 1 ? "s" : ""})`;
			}

			if (chan.highlight > 1) {
				body += `\n\n… and ${chan.highlight - 1} other message${
					chan.highlight > 2 ? "s" : ""
				}`;
			}

			this.manager.webPush.push(
				this,
				{
					type: "notification",
					chanId: chan.id,
					timestamp: data.time || Date.now(),
					title: title,
					body: body,
				},
				true
			);
		}

		// Keep track of all mentions in channels for this this
		if (msg.highlight && chan.type === ChanType.CHANNEL) {
			this.mentions.push({
				chanId: chan.id,
				msgId: msg.id,
				type: msg.type,
				time: msg.time,
				text: msg.text,
				from: msg.from,
			});

			if (this.mentions.length > 100) {
				this.mentions.splice(0, this.mentions.length - 100);
			}
		}
	}
};

import type Client from "../client.js";
import type Chan from "../models/chan.js";
import type Msg from "../models/msg.js";
import {MessageType} from "../../shared/types/msg.js";

const nickRegExp = /(?:\x03[0-9]{1,2}(?:,[0-9]{1,2})?)?([\p{Letter}\p{Number}_[\]\\`^{|}-]+)/gu;

const chatTypes = new Set([MessageType.MESSAGE, MessageType.ACTION, MessageType.NOTICE]);

// As many of the newest messages as a browser shows at once
const MAX_MESSAGES = 500;

/** The nicks of people in the channel that a text names, as written in it */
export function mentionedUsers(chan: Chan, text: string) {
	return Array.from(text.matchAll(nickRegExp), (match) => match[1]).filter((nick) =>
		chan.findUser(nick)
	);
}

/**
 * Adds the nicks missing from messages that came before the channel's user
 * list did, when only we were known to be there. Returns the messages where
 * it found some.
 */
export function fillMentionedUsers(chan: Chan, messages: Msg[]) {
	return messages.slice(-MAX_MESSAGES).filter((msg) => {
		if (!chatTypes.has(msg.type) || !msg.text) {
			return false;
		}

		const known = new Set(msg.users);
		const missing = mentionedUsers(chan, msg.text).filter((nick) => !known.has(nick));

		msg.users = [...known, ...new Set(missing)];
		return missing.length > 0;
	});
}

/** The channel's user list came in: look again at the messages it has */
export function userListLoaded(client: Client, chan: Chan) {
	const messages = fillMentionedUsers(chan, chan.messages);

	if (messages.length > 0) {
		client.emit("msg:users", {
			chan: chan.id,
			messages: messages.map(({id, time, users}) => ({id, time: time.getTime(), users})),
		});
	}
}

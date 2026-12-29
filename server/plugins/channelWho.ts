import type Client from "../client.js";
import type Chan from "../models/chan.js";
import type Network from "../models/network.js";
import {ChanType} from "../../shared/types/chan.js";
import {unknownAway} from "../../shared/away.js";

/** Sends WHO for a channel we joined, for the away status of its users. */
export function whoChannel(client: Client, network: Network, chan: Chan) {
	const irc = network.irc;

	if (chan.type !== ChanType.CHANNEL || !irc) {
		return;
	}

	irc.who(chan.name, (whoData: {users: {nick: string; away: boolean}[]}) => {
		for (const whoUser of whoData.users) {
			const user = chan.findUser(whoUser.nick);

			if (user && (!whoUser.away || !user.away)) {
				// WHO only tells us whether they are away, not why, so keep a
				// reason we already have from away-notify
				user.away = whoUser.away ? unknownAway : "";
			}

			// Sync away status to matching query channel
			const away = whoUser.away ? unknownAway : null;
			const queryChan = network.getChannel(whoUser.nick);

			if (
				queryChan?.type === ChanType.QUERY &&
				(away ? !queryChan.userAway : queryChan.userAway !== null)
			) {
				queryChan.userAway = away;

				client.emit("user:away", {
					chan: queryChan.id,
					nick: whoUser.nick,
					away: away,
				});
			}
		}

		client.usersChanged(chan);
	});
}

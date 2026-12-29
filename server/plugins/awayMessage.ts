import type Client from "../client.js";
import type Network from "../models/network.js";
import {ChanType} from "../../shared/types/chan.js";
import {unknownAway} from "../../shared/away.js";

/**
 * WHO only tells whether people are away. A WHOIS also tells why: fills that in
 * wherever they are shown as away without a message.
 */
export function learnAwayMessage(client: Client, network: Network, nick: string, away: unknown) {
	if (typeof away !== "string" || !away || away === unknownAway) {
		return;
	}

	for (const chan of network.channels) {
		if (chan.type === ChanType.QUERY) {
			if (chan.name.toLowerCase() !== nick.toLowerCase() || chan.userAway !== unknownAway) {
				continue;
			}

			chan.userAway = away;
		} else {
			const user = chan.findUser(nick);

			if (user?.away !== unknownAway) {
				continue;
			}

			user.away = away;
		}

		client.emit("user:away", {chan: chan.id, nick, away});
	}
}

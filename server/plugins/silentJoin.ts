import type Client from "../client.js";
import type Chan from "../models/chan.js";
import type Network from "../models/network.js";
import {ChanState, ChanType} from "../../shared/types/chan.js";
import {whoChannel} from "./channelWho.js";
import {ensureNames, forgetNames, isOpenInBrowser, lazyNamesEnabled} from "./lazyNames.js";

// Some servers put people in a channel without sending them a JOIN (SAJOIN).
// What only its members get tells us instead: its messages, and a user list
// with us in it.

/** Asks for what usually follows a JOIN: modes, users and who is away. */
export function requestChannelInfo(client: Client, network: Network, chan: Chan) {
	network.irc?.raw("MODE", chan.name);

	const who = () => whoChannel(client, network, chan);

	// Otherwise asked for once a browser shows it
	if (!lazyNamesEnabled(network)) {
		network.irc?.raw("NAMES", chan.name);
		who();
	} else if (isOpenInBrowser(client, chan)) {
		ensureNames(network, chan, who);
	}
}

/** Marks a channel we thought we weren't in as joined. Returns whether it did. */
export function noticeSilentJoin(client: Client, chan: Chan) {
	if (chan.type !== ChanType.CHANNEL || chan.state !== ChanState.PARTED) {
		return false;
	}

	chan.state = ChanState.JOINED;
	forgetNames(chan);
	client.emit("channel:state", {chan: chan.id, state: chan.state});
	return true;
}

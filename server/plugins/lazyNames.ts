import _ from "lodash";
import type Client from "../client.js";
import type Chan from "../models/chan.js";
import type Network from "../models/network.js";
import {ChanState, ChanType} from "../../shared/types/chan.js";

// IRCv3 no-implicit-names (experimental switch): the server sends no user
// list on JOIN, so connecting to many big channels is quick. A channel's list
// is asked for once a browser shows the channel or its user list, and kept up
// to date from then on until we leave it or the connection drops.
//
// Channels never opened have no user list. Their quits and nick changes show
// nowhere, since those are shown where the user is known to be, and our own
// op status there is unknown. Asking for every list in the background would
// bring the flood on connect back, only later.
export const NO_IMPLICIT_NAMES_CAP = "no-implicit-names";

// Channels whose NAMES was sent on this connection
const asked = new WeakSet<Chan>();

export function lazyNamesEnabled(network: Network) {
	return network.irc?.network?.cap?.isEnabled(NO_IMPLICIT_NAMES_CAP) === true;
}

/** Whether we are in a channel whose user list was never asked for */
export function namesPending(network: Network, chan: Chan) {
	return (
		chan.type === ChanType.CHANNEL &&
		chan.state === ChanState.JOINED &&
		!asked.has(chan) &&
		lazyNamesEnabled(network)
	);
}

export function isOpenInBrowser(client: Client, chan: Chan) {
	return _.find(client.attachedClients, {openChannel: chan.id}) !== undefined;
}

/**
 * Asks for the user list of a channel the server sent none for, once.
 * Returns whether it did.
 */
export function ensureNames(network: Network, chan: Chan, onAsked?: (chan: Chan) => void) {
	if (
		chan.type !== ChanType.CHANNEL ||
		chan.state !== ChanState.JOINED ||
		asked.has(chan) ||
		!network.irc?.connection?.registered ||
		!lazyNamesEnabled(network)
	) {
		return false;
	}

	asked.add(chan);
	network.irc.raw("NAMES", chan.name);
	onAsked?.(chan);
	return true;
}

/** Joined again, kicked or disconnected: the list has to be asked for anew. */
export function forgetNames(chan: Chan) {
	asked.delete(chan);
}

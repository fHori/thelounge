import {Agent, buildConnector, fetch as undiciFetch} from "undici";

import Config from "../config.js";
import {NonPublicAddressError, publicLookup, refusedHost} from "./publicAddress.js";

export type OutgoingFetchOptions = {
	/** Largest response header block to accept, in bytes (Node's default is 16 KiB) */
	maxHeaderSize?: number;
	/** Refuse to connect to loopback, private and other non-public addresses */
	publicOnly?: boolean;
};

let agents: {bind: string; byKey: Map<string, Agent>} | null = null;

// Connects only to public addresses. Host names are checked by the lookup,
// IP literals (which skip the lookup) before connecting.
function publicConnector(): buildConnector.connector {
	const connect = buildConnector({lookup: publicLookup});

	return (options, callback) => {
		if (refusedHost(options.hostname)) {
			callback(new NonPublicAddressError(), null);
			return;
		}

		connect(options, callback);
	};
}

function getAgent(bind: string, maxHeaderSize: number | undefined, publicOnly: boolean) {
	if (agents?.bind !== bind) {
		// The bind address changed (config reload), stop reusing the old connections
		agents?.byKey.forEach((agent) => void agent.close());
		agents = {bind, byKey: new Map()};
	}

	const key = `${maxHeaderSize || ""}:${publicOnly ? "public" : ""}`;
	let agent = agents.byKey.get(key);

	if (!agent) {
		// `localAddress` has to be a top level option: undici passes its own
		// (empty) localAddress to the connector, overriding `connect.localAddress`
		agent = new Agent({
			...(bind ? {localAddress: bind} : {}),
			...(maxHeaderSize ? {maxHeaderSize} : {}),
			...(publicOnly ? {connect: publicConnector()} : {}),
		});
		agents.byKey.set(key, agent);
	}

	return agent;
}

/**
 * fetch() for requests The Lounge makes on its own behalf (link prefetch,
 * update checks). When `bind` is set in the config, the connection is made from
 * that local address, as all other outgoing connections are.
 *
 * A bound request, or one with its own limits, goes through undici's own fetch
 * together with its Agent: mixing Node's bundled undici (global fetch) with an
 * Agent from a different undici release is not guaranteed to work.
 */
export default function outgoingFetch(
	url: string,
	init: RequestInit = {},
	options: OutgoingFetchOptions = {}
): Promise<Response> {
	const bind = Config.values.bind || "";

	if (!bind && !options.maxHeaderSize && !options.publicOnly) {
		return globalThis.fetch(url, init);
	}

	return undiciFetch(url, {
		...(init as Parameters<typeof undiciFetch>[1]),
		dispatcher: getAgent(bind, options.maxHeaderSize, !!options.publicOnly),
	}) as unknown as Promise<Response>;
}

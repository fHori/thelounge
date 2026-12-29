import type Client from "../../client.js";
import type Network from "../../models/network.js";
import type Chan from "../../models/chan.js";
import type {TrackerInfo} from "../../../shared/types/network.js";

/**
 * What packages with the advanced API see of users' networks: live, read-only,
 * and without what they don't need. The models themselves hold passwords,
 * tokens and the IRC connection, so they are never handed out.
 */

export type PackageChannel = {
	readonly id: number;
	readonly name: string;
	readonly type: string;
};

export type PackageNetwork = {
	readonly uuid: string;
	readonly name: string;
	readonly host: string;
	readonly nick: string;
	readonly connected: boolean;
	readonly channels: readonly PackageChannel[];
	/** The trackers whose users chat on it, from config.js. */
	readonly trackers: readonly TrackerInfo[];
};

export type PackageClient = {readonly name: string; readonly networks: readonly PackageNetwork[]};

const networkViews = new WeakMap<Network, PackageNetwork>();
const clientViews = new WeakMap<Client, PackageClient>();

export const channelView = (chan: Chan): PackageChannel =>
	Object.freeze({id: chan.id, name: chan.name, type: chan.type});

export function networkView(network: Network): PackageNetwork {
	let view = networkViews.get(network);

	if (!view) {
		view = Object.freeze({
			get uuid() {
				return network.uuid;
			},
			get name() {
				return network.name;
			},
			get host() {
				return network.host;
			},
			get nick() {
				return network.nick;
			},
			get connected() {
				return Boolean(network.irc?.connected);
			},
			get channels() {
				return Object.freeze(network.channels.map(channelView));
			},
			get trackers() {
				return Object.freeze(network.getTrackers() ?? []);
			},
		});
		networkViews.set(network, view);
	}

	return view;
}

export function clientView(client: Client): PackageClient {
	let view = clientViews.get(client);

	if (!view) {
		view = Object.freeze({
			get name() {
				return client.name;
			},
			get networks() {
				return Object.freeze(client.networks.map(networkView));
			},
		});
		clientViews.set(client, view);
	}

	return view;
}

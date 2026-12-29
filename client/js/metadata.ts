import {computed, reactive, watch} from "vue";
import {ChanType} from "../../shared/types/chan";
import socket from "./socket";
import {store} from "./store";
import {
	ChannelMetadata,
	foldName,
	MetadataState,
	MetadataUpdate,
	UserMetadata,
} from "../../shared/metadata";

// IRCv3 metadata the server sent, by network. Kept apart from the store and
// from the user lists, so big channels don't grow the state the app starts with.

type NetworkMetadata = {
	casemapping: string;
	users: Record<string, UserMetadata>;
	channels: Record<string, ChannelMetadata>;
};

const networks = reactive<Record<string, NetworkMetadata>>({});

const networksWithAvatars = computed(
	() =>
		new Set(
			Object.keys(networks).filter((uuid) =>
				Object.values(networks[uuid].users).some((user) => user.avatar)
			)
		)
);

// The server only ever sends its own stored copies; anything else is dropped
const STORED_AVATAR = /^storage\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{20,}\.(png|jpg|gif|webp)$/;

function checked<T extends {avatar?: string}>(entry: T): T {
	if (entry.avatar !== undefined && !STORED_AVATAR.test(entry.avatar)) {
		const copy = {...entry};
		delete copy.avatar;
		return copy;
	}

	return entry;
}

export function applyState(data: MetadataState) {
	const users: Record<string, UserMetadata> = {};
	const channels: Record<string, ChannelMetadata> = {};

	Object.entries(data.users).forEach(([key, value]) => (users[key] = checked(value)));
	Object.entries(data.channels).forEach(([key, value]) => (channels[key] = checked(value)));

	networks[data.network] = {casemapping: data.casemapping, users, channels};
}

export function applyUpdate(data: MetadataUpdate) {
	const network = networks[data.network];

	if (!network) {
		return;
	}

	for (const [key, value] of Object.entries(data.users)) {
		if (value) {
			network.users[key] = checked(value);
		} else {
			delete network.users[key];
		}
	}

	for (const [key, value] of Object.entries(data.channels)) {
		if (value) {
			network.channels[key] = checked(value);
		} else {
			delete network.channels[key];
		}
	}
}

export function metadataOn() {
	return store.state.settings.experimentalMetadata === true;
}

export function userMetadata(networkUuid: string | undefined, nick: string | undefined) {
	if (!networkUuid || !nick || !metadataOn()) {
		return undefined;
	}

	const network = networks[networkUuid];
	return network?.users[foldName(nick, network.casemapping)];
}

export function channelMetadata(networkUuid: string | undefined, name: string | undefined) {
	if (!networkUuid || !name || !metadataOn()) {
		return undefined;
	}

	const network = networks[networkUuid];
	return network?.channels[foldName(name, network.casemapping)];
}

export function userAvatar(networkUuid: string | undefined, nick: string | undefined) {
	return userMetadata(networkUuid, nick)?.avatar;
}

/** Whether someone on the network has an avatar set */
export function hasUserAvatars(networkUuid: string) {
	return metadataOn() && networksWithAvatars.value.has(networkUuid);
}

const askedAt = new Map<string, number>();

/** Asks the server about a user someone opened; it decides whether to look */
export function lookupUser(networkUuid: string | undefined, nick: string | undefined) {
	if (!networkUuid || !nick || !metadataOn() || userMetadata(networkUuid, nick)) {
		return;
	}

	const key = `${networkUuid} ${nick.toLowerCase()}`;
	const now = Date.now();

	if (now - (askedAt.get(key) ?? 0) < 5 * 60 * 1000) {
		return;
	}

	askedAt.set(key, now);
	socket.emit("metadata:lookup", {network: networkUuid, nick});
}

socket.on("metadata:state", applyState);
socket.on("metadata:update", applyUpdate);

// Opening a query counts as opening that user
watch(
	() => store.state.activeChannel,
	(active) => {
		if (active?.channel.type === ChanType.QUERY) {
			lookupUser(active.network.uuid, active.channel.name);
		}
	}
);

import {store} from "../store";

/**
 * Where a synced network's details are edited on its bouncer, or null while
 * the bouncer is offline or no longer lists it.
 */
export function bouncerNetworkEditLink(bouncerUuid?: string, netId?: string): string | null {
	if (!bouncerUuid || !netId) {
		return null;
	}

	const bouncer = store.getters.findBouncer(bouncerUuid);

	if (
		bouncer?.status !== "connected" ||
		!bouncer.discoveredNetworks.some((n) => n.netId === netId)
	) {
		return null;
	}

	return `/settings/bouncers?bouncer=${encodeURIComponent(bouncerUuid)}&network=${encodeURIComponent(netId)}`;
}

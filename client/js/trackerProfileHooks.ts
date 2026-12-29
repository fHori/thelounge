import {channelView, networkView} from "./themeView";
import type {ThemeChannel, ThemeNetwork} from "../../shared/types/theme-view";
import type {ClientChan, ClientNetwork} from "./types";

/**
 * Profile lookups modules add for trackers whose profiles core can't link to
 * by itself (the `tracker.profile` hook, see themeModules.ts), such as ones
 * where finding a user takes the person's own tracker login.
 */

export type TrackerProfileQuery = {
	network: ClientNetwork;
	channel: ClientChan;
	nick: string;
	// Set for a user bridged from that tracker's shoutbox
	tracker?: string;
};

// The same for modules
export type ThemeTrackerProfileQuery = Omit<TrackerProfileQuery, "network" | "channel"> & {
	network: ThemeNetwork;
	channel: ThemeChannel;
};

// Finds the profile's address: null when there is none, throws with a message
// to show when the lookup can't be done
export type TrackerProfileLookup = () => Promise<string | null>;

type Hook = {theme: string; id: number; fn: (q: ThemeTrackerProfileQuery) => unknown};

export const trackerProfileHooks: Hook[] = [];

/** The first module lookup offered for this nick, or null. */
export function moduleProfileLookup(query: TrackerProfileQuery): TrackerProfileLookup | null {
	if (trackerProfileHooks.length === 0) {
		return null;
	}

	const args = Object.freeze({
		...query,
		network: networkView(query.network),
		channel: channelView(query.channel),
	});

	for (const hook of [...trackerProfileHooks]) {
		try {
			const lookup = hook.fn(args);

			if (typeof lookup === "function") {
				return lookup as TrackerProfileLookup;
			}
		} catch (e) {
			// eslint-disable-next-line no-console
			console.error(`Theme ${hook.theme}: tracker.profile hook failed`, e);
		}
	}

	return null;
}

/** An address a module found, if it is one to open: https only. */
export function usableProfileUrl(url: unknown): string | null {
	if (typeof url !== "string" || url.length > 2048) {
		return null;
	}

	try {
		return new URL(url).protocol === "https:" ? url : null;
	} catch {
		return null;
	}
}

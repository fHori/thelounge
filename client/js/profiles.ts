import {reactive} from "vue";
import socket from "./socket";
import storage from "./localStorage";
import type {UserProfile} from "../../shared/types/profile";

/**
 * Profiles from WHOIS (asked silently, see server/plugins/userIdentLookup.ts),
 * for a DM's profile panel and the details page.
 */

// failed: the last request got no answer
type Entry = {loading: boolean; profile: UserProfile | null; at: number; failed?: boolean};

// The server gives up on the WHOIS sooner than this
const answerTimeout = 10 * 1000;

const profiles = reactive(new Map<string, Entry>());
const unanswered = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const key = (target: number, nick: string) => `${target}:${nick.toLowerCase()}`;

socket.on("profile:info", (data) => {
	if (!data || typeof data.nick !== "string") {
		return;
	}

	const k = key(Number(data.target), data.nick);
	clearTimeout(timers.get(k));
	timers.delete(k);
	profiles.set(k, {
		loading: false,
		profile: data.profile && typeof data.profile === "object" ? data.profile : null,
		at: Date.now(),
	});
});

// No answer (the connection went away): not loading any more. Asked again on the
// next connection, or with Refresh.
function giveUp(k: string) {
	clearTimeout(timers.get(k));
	timers.delete(k);
	unanswered.add(k);
	const entry = profiles.get(k);

	if (entry) {
		profiles.set(k, {...entry, loading: false, at: Date.now(), failed: true});
	}
}

socket.on("disconnect", () => [...timers.keys()].forEach(giveUp));

socket.on("init", () => {
	for (const k of unanswered) {
		const entry = profiles.get(k);

		if (entry && !entry.loading) {
			profiles.set(k, {...entry, at: 0});
		}
	}

	unanswered.clear();
});

/** The profile of `nick`, asking the server when unknown or older than a few minutes. */
export function getProfile(target: number, nick: string, refresh = false): Entry {
	const k = key(target, nick);
	const entry = profiles.get(k);

	if (!entry || (!entry.loading && (refresh || Date.now() - entry.at > 5 * 60 * 1000))) {
		profiles.set(k, {loading: true, profile: entry?.profile ?? null, at: Date.now()});
		unanswered.delete(k);
		timers.set(
			k,
			setTimeout(() => giveUp(k), answerTimeout)
		);
		socket.emit("profile:get", {target, nick, refresh});
	}

	return profiles.get(k)!;
}

// Whether the profile panel next to a DM is open (themes that show it)
const panelKey = "thelounge.state.profilePanel";
export const profilePanel = reactive({
	open: (() => {
		try {
			return storage.get(panelKey) !== "false";
		} catch {
			return true;
		}
	})(),
});

export function toggleProfilePanel() {
	profilePanel.open = !profilePanel.open;
	storage.set(panelKey, String(profilePanel.open));
}

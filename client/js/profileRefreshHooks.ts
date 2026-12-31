import {channelView, networkView} from "./themeView";
import {setAvatarLookup} from "./avatars";
import type {ThemeChannel, ThemeNetwork} from "../../shared/types/theme-view";
import type {ClientChan, ClientNetwork} from "./types";

/**
 * Packages that hear when Refresh is pressed on someone's profile (the
 * `profile.refresh` hook, see themeModules.ts), such as ones that keep a copy
 * of a picture from elsewhere.
 */

export type ProfileRefresh = {nick: string; network: ThemeNetwork; channel: ThemeChannel};

type Hook = {theme: string; id: number; fn: (arg: ProfileRefresh) => unknown};

export const profileRefreshHooks: Hook[] = [];

// The button doesn't wait longer than this for a package
const longestMs = 10 * 1000;

/**
 * Tells the packages; resolves once they're done, or after ten seconds, with
 * false if one of them answered false (it couldn't).
 */
export async function runProfileRefresh(network: ClientNetwork, channel: ClientChan, nick: string) {
	if (profileRefreshHooks.length === 0) {
		return true;
	}

	const arg = Object.freeze({nick, network: networkView(network), channel: channelView(channel)});

	const work = profileRefreshHooks.map(async (hook) => {
		try {
			return (await hook.fn(arg)) !== false;
		} catch (e) {
			// eslint-disable-next-line no-console
			console.error(`Package ${hook.theme}: profile.refresh hook failed`, e);
			return false;
		}
	});
	const done = Promise.all(work);
	setAvatarLookup(network.uuid, nick, done);

	let timer: ReturnType<typeof setTimeout> | undefined;
	const answers = await Promise.race([
		done,
		new Promise<boolean[]>((resolve) => (timer = setTimeout(() => resolve([]), longestMs))),
	]);
	clearTimeout(timer);
	return !answers.includes(false);
}

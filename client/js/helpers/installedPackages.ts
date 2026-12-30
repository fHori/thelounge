import {store} from "../store";
import type {ConfigTheme} from "../../../shared/types/config";

/** Themes that came as packages, unlike the built-in ones. */
export const packageThemes = (): ConfigTheme[] =>
	(store.state.serverConfiguration?.themes ?? []).filter((theme) => theme.version);

export const hasPackages = () =>
	!!store.state.serverConfiguration?.plugins?.length || packageThemes().length > 0;

/** "thelounge-tracker-avatars" as "Tracker avatars", for one without a name of its own. */
export function packageTitle(name: string, displayName: string) {
	const short = /^(?:@[^/]+\/)?thelounge-(?:plugin-)?(.+)$/.exec(name)?.[1];

	if (displayName !== name || !short) {
		return displayName;
	}

	const words = short.replace(/[-_]+/g, " ").trim();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

import {store} from "./store";
import {userMetadata} from "./metadata";
import colorClass from "./helpers/colorClass";
import {contrast, lift, windowColor} from "./themeColors";

// Name colours: the one someone set on IRC (metadata.ts), or else one of the
// theme's 32 by their nick.

const readable = new Map<string, string>();

/** `color`, moved toward white or black until it can be read on `background` */
export function readableColor(color: string, background: string): string {
	const key = color + background;
	let result = readable.get(key);

	if (!result) {
		const toward =
			contrast("#ffffff", background) > contrast("#000000", background)
				? "#ffffff"
				: "#000000";
		result = lift(color, toward, background, 4.5);

		if (readable.size >= 1000) {
			readable.clear();
		}

		readable.set(key, result);
	}

	return result;
}

/** The colour someone set, readable on the theme's window, or null */
export function ownNickColor(network: string | undefined, nick: string | undefined) {
	const color = store.state.settings.ownNickColors
		? userMetadata(network, nick)?.color
		: undefined;

	return color ? readableColor(color, windowColor.value) : null;
}

/** The class that colours a name. With "color-own", avatarStyle() has the colour. */
export const nickColorClass = (network: string | undefined, nick: string) =>
	ownNickColor(network, nick) ? "color-own" : colorClass(nick);

import {ChanType} from "../../../shared/types/chan";
import {cleanIrcMessage} from "../../../shared/irc";
import {unknownAway} from "../../../shared/away";
import {getProfile} from "../profiles";
import type {ClientChan, ClientNetwork} from "../types";

/** "Away: Lunch", or "Away" without a message. */
export function awayLabel(away: string | null | undefined): string {
	const message = away && away !== unknownAway ? cleanIrcMessage(away) : "";
	return message ? `Away: ${message.replace(/\s+/g, " ")}` : "Away";
}

/** Someone's away message where they are shown in `channel`; empty when they're here. */
export function awayIn(channel: ClientChan, nick: string): string {
	const lower = nick.toLowerCase();

	if (channel.type === ChanType.QUERY && channel.name.toLowerCase() === lower) {
		return channel.userAway ?? "";
	}

	return channel.users.find((user) => user.nick.toLowerCase() === lower)?.away ?? "";
}

/**
 * Asks for the message of someone we only know is away. The answer updates the
 * user list ("user:away").
 */
export function askAwayMessage(network: ClientNetwork, channel: ClientChan, nick: string) {
	if (network.status.connected && awayIn(channel, nick) === unknownAway) {
		getProfile(channel.id, nick);
	}
}

/**
 * What client modules see of networks, channels and settings (api.view, slot
 * props and hook arguments). Read-only and live: reading a field in a Vue
 * computed or render follows its changes. The same network or channel is
 * always the same object.
 */

export interface ThemeTracker {
	readonly id: string;
	readonly name: string;
	/** The tracker's own channels; undefined is the whole network. */
	readonly channels?: readonly string[];
}

export interface ThemeChannel {
	readonly id: number;
	readonly name: string;
	readonly type: "channel" | "lobby" | "query" | "special";
	readonly topic: string;
	readonly unread: number;
	readonly mentions: number;
	readonly muted: boolean;
	/** People in the channel, and how many of them aren't away. */
	readonly memberCount: number;
	readonly onlineCount: number;
}

export interface ThemeNetwork {
	readonly uuid: string;
	readonly name: string;
	/** The user's own nick on it. */
	readonly nick: string;
	readonly connected: boolean;
	/** The network's own window, where server messages go. */
	readonly lobby: ThemeChannel;
	/** Every window of the network, the lobby first. */
	readonly channels: readonly ThemeChannel[];
	/** Mentions in channels that aren't muted. */
	readonly mentions: number;
	/** Trackers whose users chat on it. */
	readonly trackers: readonly ThemeTracker[];
}

export interface ThemeConversation {
	readonly network: ThemeNetwork;
	readonly channel: ThemeChannel;
}

export interface ThemeView {
	readonly networks: readonly ThemeNetwork[];
	/** The open conversation; null on settings and other pages. */
	readonly active: ThemeConversation | null;
	/** The open conversation, or the one open before. */
	readonly last: ThemeConversation | null;
	readonly connected: boolean;
	/** The Lounge account's name; null in public mode. */
	readonly username: string | null;
	/** Whether the sidebar shows every network's direct messages (the homeDms feature). */
	readonly homeOpen: boolean;
	/** Whether a newer version of The Lounge is out. */
	readonly updateAvailable: boolean;
	readonly appearance: Readonly<{
		theme: string;
		compactSidebar: boolean;
		coloredNicks: boolean;
		statusStyle: string;
	}>;
	network(uuid: string): ThemeNetwork | null;
	channel(id: number): ThemeConversation | null;
}

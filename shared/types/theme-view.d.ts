export interface ThemeChannel {
	readonly id: number;
	readonly name: string;
	readonly type: "channel" | "lobby" | "query" | "special";
	readonly unread: number;
	readonly mentions: number;
	readonly muted: boolean;
}

export interface ThemeNetwork {
	readonly uuid: string;
	readonly name: string;
	readonly nick: string;
	readonly connected: boolean;
	readonly channels: readonly ThemeChannel[];
	readonly mentions: number;
}

export interface ThemeView {
	readonly networks: readonly ThemeNetwork[];
	readonly active: Readonly<{networkId: string; channel: ThemeChannel}> | null;
	readonly lastNetworkId: string | null;
	readonly connected: boolean;
	readonly appearance: Readonly<{
		theme: string;
		compactSidebar: boolean;
		coloredNicks: boolean;
		statusStyle: string;
	}>;
}

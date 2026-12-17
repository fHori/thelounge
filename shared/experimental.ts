// Experimental features: each is a switch in Settings → Experimental, off
// by default. The switches are settings synced to the server, so server code
// checks them with isExperimentalEnabled(client.config.clientSettings, key).
//
// Adding one: an entry here is enough for the setting, the switch, the
// settings search and the list of networks that offer its capabilities.

export type ExperimentalKey = `experimental${string}`;

export type ExperimentalFeature = {
	// Setting name: "experimental" + the feature in PascalCase
	key: ExperimentalKey;
	label: string;
	description?: string;
	// "reconnect": it changes what is asked of the server when connecting
	applies: "now" | "reconnect";
	// Capabilities it needs; the page lists the networks offering any of them
	caps?: string[];
	// Other words for the settings search
	words?: string;
};

export const experimentalFeatures: ExperimentalFeature[] = [
	{
		key: "experimentalReactions",
		label: "Reactions",
		description: "React to messages with emoji, and see others' reactions.",
		applies: "now",
		caps: ["message-tags"],
		words: "emoji react draft/react",
	},
	{
		key: "experimentalChannelContext",
		label: "Private message origin",
		description: "Show which channel a private message was sent from.",
		applies: "now",
		caps: ["message-tags"],
		words: "channel-context query dm",
	},
	{
		key: "experimentalRelaymsg",
		label: "Relayed messages",
		description: "Mark messages a bridge relays from another network.",
		applies: "reconnect",
		caps: ["draft/relaymsg"],
		words: "relaymsg bridge relay",
	},
];

export function isExperimentalEnabled(
	settings: Record<string, unknown> | undefined,
	key: ExperimentalKey
) {
	return settings?.[key] === true;
}

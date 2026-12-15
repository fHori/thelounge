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
		key: "experimentalPreAway",
		label: "Connect as away",
		description:
			"When no browser is open, reconnect already marked away, so channels never see you come back for a moment.",
		applies: "reconnect",
		caps: ["draft/pre-away"],
		words: "pre-away away reconnect",
	},
	{
		key: "experimentalExtendedIsupport",
		label: "Read server limits before signing in",
		description:
			"Ask the server for its limits, such as the away message length, while connecting.",
		applies: "reconnect",
		caps: ["draft/extended-isupport"],
		words: "isupport extended-isupport limits",
	},
];

export function isExperimentalEnabled(
	settings: Record<string, unknown> | undefined,
	key: ExperimentalKey
) {
	return settings?.[key] === true;
}

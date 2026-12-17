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
		key: "experimentalMetadata",
		label: "Profile metadata",
		description: "Avatars, pronouns and status that people set on IRC.",
		applies: "reconnect",
		caps: ["draft/metadata-3", "draft/metadata-2"],
		words: "metadata avatar pronouns status display name ircv3",
	},
];

export function isExperimentalEnabled(
	settings: Record<string, unknown> | undefined,
	key: ExperimentalKey
) {
	return settings?.[key] === true;
}

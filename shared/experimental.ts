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
	// Capabilities asked for only while it is on (applies: "reconnect")
	requestsCaps?: string[];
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
	{
		key: "experimentalEventPlayback",
		label: "Joins and parts in history",
		description: "Shows the joins, parts, nick, topic and mode changes missed while away.",
		applies: "reconnect",
		caps: ["draft/event-playback"],
		requestsCaps: ["draft/event-playback"],
		words: "event playback chathistory",
	},
	{
		key: "experimentalLazyNames",
		label: "Load user lists on open",
		description: "Skips every channel's user list when connecting.",
		applies: "reconnect",
		caps: ["no-implicit-names"],
		requestsCaps: ["no-implicit-names"],
		words: "names nicklist no-implicit-names",
	},
];

export function isExperimentalEnabled(
	settings: Record<string, unknown> | undefined,
	key: ExperimentalKey
) {
	return settings?.[key] === true;
}

/** Capabilities left out of the request because their feature is off. */
export function experimentalCapsOff(settings: Record<string, unknown> | undefined) {
	return new Set(
		experimentalFeatures
			.filter((feature) => !isExperimentalEnabled(settings, feature.key))
			.flatMap((feature) => feature.requestsCaps ?? [])
	);
}

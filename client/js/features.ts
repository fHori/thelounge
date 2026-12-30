import {computed} from "vue";
import {store} from "./store";
import {
	featureEnabled,
	features,
	parseFeatureValues,
	type FeatureName,
	type FeatureValues,
} from "../../shared/features";

/**
 * Whether an optional feature is on (see shared/features.ts): the user's choice,
 * else the selected theme's default, else the built-in one. Reactive.
 */

const userValues = computed(() => parseFeatureValues(store.state.settings.features));

const themeValues = computed<FeatureValues>(
	() =>
		store.state.serverConfiguration?.themes.find((t) => t.name === store.state.settings.theme)
			?.features || {}
);

// A feature with its own core setting (Discover): see featureEnabled
const ownSetting = (name: FeatureName): string | undefined =>
	(features[name] as {setting?: string}).setting;

const settingOn = (name: FeatureName) => {
	const setting = ownSetting(name);
	return setting ? (store.state.settings as Record<string, unknown>)[setting] === true : false;
};

export function feature(name: FeatureName): boolean {
	return featureEnabled(name, userValues.value, themeValues.value, settingOn(name));
}

/** What the theme (or the built-in default) says, ignoring the user's choice. */
export function featureDefault(name: FeatureName): boolean {
	return featureEnabled(name, {}, themeValues.value);
}

/**
 * A theme that turns a feature on itself has its own layout for it. With any
 * other theme core lays it out in full.
 */
export const themeLaysOut = (name: FeatureName) => themeValues.value[name] === true;

export function userFeatureChoice(name: FeatureName): boolean | undefined {
	return userValues.value[name];
}

/** Saves the user's choice; null goes back to the theme's default. */
export function setFeature(name: FeatureName, enabled: boolean | null) {
	const setting = ownSetting(name);
	const next = {...userValues.value};

	// A feature with its own setting: the setting follows, and the choice is
	// kept so it wins over the theme's default
	if (setting) {
		void store.dispatch("settings/update", {
			name: setting,
			value: enabled === true,
			sync: true,
		});

		if (enabled === null) {
			delete next[name];
		} else {
			next[name] = enabled;
		}
	} else if (enabled === null || enabled === featureDefault(name)) {
		delete next[name];
	} else {
		next[name] = enabled;
	}

	void store.dispatch("settings/update", {
		name: "features",
		value: Object.keys(next).length ? JSON.stringify(next) : "",
		sync: true,
	});
}

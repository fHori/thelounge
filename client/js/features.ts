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

// A feature with its own core setting (Discover) follows that setting only
const ownSetting = (name: FeatureName): string | undefined =>
	(features[name] as {setting?: string}).setting;

export function feature(name: FeatureName): boolean {
	const setting = ownSetting(name);

	if (setting) {
		return Boolean((store.state.settings as Record<string, unknown>)[setting]);
	}

	return featureEnabled(name, userValues.value, themeValues.value);
}

/** What the theme (or the built-in default) says, ignoring the user's choice. */
export function featureDefault(name: FeatureName): boolean {
	return featureEnabled(name, {}, themeValues.value);
}

export function userFeatureChoice(name: FeatureName): boolean | undefined {
	return userValues.value[name];
}

/** Saves the user's choice; null goes back to the theme's default. */
export function setFeature(name: FeatureName, enabled: boolean | null) {
	const setting = ownSetting(name);

	if (setting) {
		void store.dispatch("settings/update", {
			name: setting,
			value: Boolean(enabled),
			sync: true,
		});
		return;
	}

	const next = {...userValues.value};

	if (enabled === null || enabled === featureDefault(name)) {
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

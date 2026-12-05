import storage from "./localStorage";
import socket from "./socket";
import {config, createState, SettingsState} from "./settings";
import {Store} from "vuex";
import {reactive} from "vue";
import {State} from "./store";
import {migrateRenamedSettings} from "../../shared/settings";

// Settings the selected theme owns ("coreSettings"): the state holds the
// theme's value, and the user's own waits here. It's what is saved and
// synced, and comes back when they switch to a theme that doesn't own it.
const userValues = reactive(new Map<string, unknown>());

/** Whether the selected theme sets this setting (its row is hidden then). */
export const themeOwnsSetting = (name: string) => userValues.has(name);

// What to save or sync for a setting: the user's value, not a theme's
const ownValue = (state: SettingsState, name: string) =>
	userValues.has(name) ? userValues.get(name) : (state as Record<string, unknown>)[name];

/** The settings a theme may own from its coreSettings, with the right types. */
export function themeSettingValues(raw: Record<string, unknown> | undefined) {
	const result: Record<string, unknown> = {};

	for (const [name, value] of Object.entries(raw ?? {})) {
		if (config[name]?.themeable && typeof value === typeof config[name].default) {
			result[name] = value;
		}
	}

	return result;
}

export function createSettingsStore(store: Store<State>) {
	return {
		namespaced: true,
		state: assignStoredSettings(createState() as SettingsState, loadFromLocalStorage()),
		mutations: {
			set(state, {name, value}) {
				state[name] = value;
			},
		},
		actions: {
			syncAll({state}, force = false) {
				if (state.syncSettings === false && force === false) {
					return;
				}

				store.commit("serverHasSettings", true);

				for (const name in state) {
					if (config[name].sync !== "never" && config[name].sync !== "server") {
						socket.emit("setting:set", {name, value: ownValue(state, name)});
					}
				}
			},
			// The selected theme's coreSettings take over; ones it no longer sets
			// go back to the user's
			ownByTheme({state, commit}) {
				const theme = store.state.serverConfiguration?.themes.find(
					(t) => t.name === state.theme
				);
				const owned = themeSettingValues(theme?.coreSettings);

				for (const [name, value] of [...userValues]) {
					if (!(name in owned)) {
						userValues.delete(name);
						commit("set", {name, value});
						config[name].apply(store, value);
					}
				}

				for (const [name, value] of Object.entries(owned)) {
					if (!userValues.has(name)) {
						userValues.set(name, state[name]);
					}

					if (state[name] !== value) {
						commit("set", {name, value});
						config[name].apply(store, value);
					}
				}
			},
			applyAll({state}) {
				for (const settingName in config) {
					config[settingName].apply(store, state[settingName], true);
				}
			},
			update({state, commit}, {name, value, sync = false}) {
				if (ownValue(state, name) === value) {
					return;
				}

				const settingConfig = config[name];

				// Trying to update a non existing setting (e.g. server has an old key)
				if (!settingConfig) {
					return;
				}

				if (settingConfig.sync === "server") {
					// Only the server decides these, whether settings sync is on or not
					if (sync) {
						return;
					}
				} else if (
					sync === false &&
					(state.syncSettings === false || settingConfig.sync === "never")
				) {
					return;
				}

				// The theme's value stays in use; the user's is kept for later
				if (userValues.has(name)) {
					userValues.set(name, value);
					saveToLocalStorage(state);
				} else {
					commit("set", {name, value});
					saveToLocalStorage(state);
					settingConfig.apply(store, value);
				}

				if (!sync) {
					return;
				}

				if (
					(state.syncSettings && settingConfig.sync !== "never") ||
					settingConfig.sync === "always"
				) {
					socket.emit("setting:set", {name, value});
				}
			},
		},
	};
}

// Server-owned settings are not kept, the server sends them on every load
function saveToLocalStorage(state: SettingsState) {
	const stored: Record<string, unknown> = {};

	for (const name in state) {
		if (config[name]?.sync !== "server") {
			stored[name] = ownValue(state, name);
		}
	}

	storage.set("settings", JSON.stringify(stored));
}

function loadFromLocalStorage(): Record<string, unknown> {
	let storedSettings: Record<string, unknown> = {};

	try {
		storedSettings = JSON.parse(storage.get("settings") || "{}");
	} catch {
		storage.remove("settings");
	}

	if (!storedSettings) {
		return {};
	}

	// Settings renamed since they were stored, keep the user's value
	if (migrateRenamedSettings(storedSettings)) {
		storage.set("settings", JSON.stringify(storedSettings));
	}

	// Older The Lounge versions converted highlights to an array, turn it back into a string
	if (storedSettings.highlights !== null && typeof storedSettings.highlights === "object") {
		storedSettings.highlights = (storedSettings.highlights as string[]).join(", ");
	}

	return storedSettings;
}

/**
 * Essentially Object.assign but does not overwrite and only assigns
 * if key exists in both supplied objects and types match
 *
 * @param {object} defaultSettings
 * @param {object} storedSettings
 */
function assignStoredSettings(
	defaultSettings: SettingsState,
	storedSettings: Record<string, unknown>
) {
	const newSettings = {...defaultSettings};

	for (const key in defaultSettings) {
		// Make sure the setting in local storage has the same type that the code expects
		if (
			config[key]?.sync !== "server" &&
			typeof storedSettings[key] !== "undefined" &&
			typeof defaultSettings[key] === typeof storedSettings[key]
		) {
			newSettings[key] = storedSettings[key];
		}
	}

	return newSettings;
}

import {store} from "../store";
import type {SettingsPage} from "./settingsPages";

// Help's pages, shown in the same menu as Settings
export function helpPages(): SettingsPage[] {
	const pages: SettingsPage[] = [
		{name: "About", path: "", group: "Horizon Lounge", icon: "about"},
	];

	if (store.state.serverConfiguration?.plugins?.length) {
		pages.push({name: "Plugins", path: "plugins", group: "Horizon Lounge", icon: "plugins"});
	}

	pages.push({name: "Shortcuts", path: "shortcuts", group: "Reference", icon: "shortcuts"});

	if (navigator.maxTouchPoints > 0) {
		pages.push({name: "Gestures", path: "gestures", group: "Reference", icon: "gestures"});
	}

	pages.push(
		{
			name: "Autocompletion",
			path: "autocompletion",
			group: "Reference",
			icon: "autocompletion",
		},
		{name: "Commands", path: "commands", group: "Reference", icon: "commands"}
	);

	return pages;
}

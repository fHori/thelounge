// Settings that were saved under a different (misspelled) name, old name to new
export const renamedSettings: Readonly<Record<string, string>> = {
	jumptoEabled: "jumpToEnabled",
	filterdmsEnabled: "filterDmsEnabled",
};

/**
 * Moves settings saved under an old name to their current name, in place.
 * A value already saved under the new name wins. Returns whether anything
 * changed, so the caller knows to save the settings again.
 */
export function migrateRenamedSettings(settings: Record<string, unknown>): boolean {
	let changed = false;

	for (const [oldName, newName] of Object.entries(renamedSettings)) {
		if (!Object.prototype.hasOwnProperty.call(settings, oldName)) {
			continue;
		}

		if (!Object.prototype.hasOwnProperty.call(settings, newName)) {
			settings[newName] = settings[oldName];
		}

		delete settings[oldName];
		changed = true;
	}

	return changed;
}

// Settings the server sets itself; clients may not change them
export const serverOwnedSettings: ReadonlySet<string> = new Set(["searchEnabled"]);

// Accessibility sliders, in percent
export const messageSize = {min: 80, max: 150, step: 10, default: 100} as const;
export const saturation = {min: 0, max: 100, step: 10, default: 100} as const;

// How many link previews one message gets, a synced setting the server reads
export const previewsPerMessage = {
	name: "previewsPerMessage",
	min: 1,
	max: 10,
	default: 5,
} as const;

/**
 * The user's previews-per-message value as a whole number from 1 to 10.
 * Anything that isn't a number (unset, or a hand-edited user file) gets the
 * default.
 */
export function clampPreviewsPerMessage(value: unknown): number {
	const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;

	if (typeof number !== "number" || !Number.isFinite(number)) {
		return previewsPerMessage.default;
	}

	return Math.min(previewsPerMessage.max, Math.max(previewsPerMessage.min, Math.round(number)));
}

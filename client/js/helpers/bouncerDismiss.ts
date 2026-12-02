import {ref} from "vue";

const HINT_KEY = "thelounge.bouncerHintDismissed";
const DETECTED_KEY = "thelounge.bouncerDetectedDismissed";

function readFlag(key: string): boolean {
	try {
		return window.localStorage.getItem(key) === "1";
	} catch {
		return false;
	}
}

function readList(key: string): string[] {
	try {
		const raw = window.localStorage.getItem(key);

		if (!raw) {
			return [];
		}

		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed)
			? parsed.filter((id): id is string => typeof id === "string" && id.length > 0)
			: [];
	} catch {
		return [];
	}
}

export const bouncerHintDismissed = ref<boolean>(readFlag(HINT_KEY));
const dismissedDetectedIds = ref<string[]>(readList(DETECTED_KEY));

export function dismissBouncerHint(): void {
	bouncerHintDismissed.value = true;

	try {
		window.localStorage.setItem(HINT_KEY, "1");
	} catch {
		// Ignore storage errors (private browsing / restricted storage)
	}
}

export function isDetectedBouncerDismissed(networkUuid?: string): boolean {
	if (!networkUuid) {
		return false;
	}

	return dismissedDetectedIds.value.includes(networkUuid);
}

export function dismissDetectedBouncer(networkUuid?: string): void {
	if (!networkUuid || dismissedDetectedIds.value.includes(networkUuid)) {
		return;
	}

	dismissedDetectedIds.value = [...dismissedDetectedIds.value, networkUuid];

	try {
		window.localStorage.setItem(DETECTED_KEY, JSON.stringify(dismissedDetectedIds.value));
	} catch {
		// Ignore storage errors (private browsing / restricted storage)
	}
}

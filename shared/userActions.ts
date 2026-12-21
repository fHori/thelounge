// User actions: the user's own nick menu entries, kept in the userActions
// setting as versioned JSON. Checked by the server on setting:set, since the
// value is sent to every client of the user and saved with them.

export const userActionLimits = {
	// The whole setting, JSON included
	total: 64 * 1024,
};

export type UserActionStep = {kind: string; [key: string]: unknown};

export type UserAction = {
	id: string;
	label: string;
	// Network uuids; empty means every network
	networks: string[];
	when?: Record<string, unknown>;
	confirm?: boolean;
	steps: UserActionStep[];
	[key: string]: unknown;
};

export type UserActionsData = {v: number; actions: UserAction[]; [key: string]: unknown};

// "" or JSON of {v: number, actions: [...]}, within the size limit
export function isValidUserActions(value: unknown): value is string {
	if (typeof value !== "string" || value.length > userActionLimits.total) {
		return false;
	}

	if (value === "") {
		return true;
	}

	let parsed: unknown;

	try {
		parsed = JSON.parse(value);
	} catch {
		return false;
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return false;
	}

	const {v, actions} = parsed as Record<string, unknown>;
	return typeof v === "number" && Array.isArray(actions);
}

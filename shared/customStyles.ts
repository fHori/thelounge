// Limits for the custom stylesheet settings, checked by the server on
// setting:set. Both are sent to every client of the user and saved with them.

export const customStyleLimits = {
	// One stylesheet: userStyles, or the css of one networkStyles entry
	stylesheet: 64 * 1024,
	// The whole networkStyles value, JSON included
	networkStylesTotal: 512 * 1024,
};

export function isValidUserStyles(value: unknown): value is string {
	return typeof value === "string" && value.length <= customStyleLimits.stylesheet;
}

// networkStyles is "" or JSON of {[network uuid]: {css: string, replace?: boolean}}
export function isValidNetworkStyles(value: unknown): value is string {
	if (typeof value !== "string" || value.length > customStyleLimits.networkStylesTotal) {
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

	return Object.values(parsed as Record<string, unknown>).every((entry) => {
		if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
			return false;
		}

		const {css, replace} = entry as Record<string, unknown>;

		return (
			typeof css === "string" &&
			css.length <= customStyleLimits.stylesheet &&
			(replace === undefined || typeof replace === "boolean")
		);
	});
}

import semver from "semver";

// The fork uses calendar versions (2026.13.0) but keeps upstream's 4.x plugin
// API, so published plugins declare 4.x ranges like "^4.5.2". Accept a range
// that matches our own version or any 4.x release; the latter are flagged as
// "upstream" so the user can be told the plugin wasn't made for this fork.
const UPSTREAM_API = ">=4.0.0-0 <5.0.0-0";

export type PackageSupport = "yes" | "upstream" | "no";

export function packageSupport(range: string | undefined, version: string): PackageSupport {
	if (range === undefined || range === "") {
		return "yes";
	}

	if (!semver.validRange(range)) {
		return "no";
	}

	if (semver.satisfies(version, range, {includePrerelease: true})) {
		return "yes";
	}

	return semver.intersects(range, UPSTREAM_API, {includePrerelease: true}) ? "upstream" : "no";
}

export function supportsThisVersion(range: string, version: string): boolean {
	return packageSupport(range, version) !== "no";
}

// Per-network stylesheets: CSS that applies only while a channel or DM of
// that network is open. Stored in the networkStyles setting as JSON keyed by
// network uuid. "replace" drops the main Custom stylesheet while it applies.

export type NetworkStyle = {css: string; replace?: boolean};
export type NetworkStyles = Record<string, NetworkStyle>;

export function parseNetworkStyles(value: unknown): NetworkStyles {
	if (typeof value !== "string" || !value) {
		return {};
	}

	let parsed: unknown;

	try {
		parsed = JSON.parse(value);
	} catch {
		return {};
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return {};
	}

	const result: NetworkStyles = {};

	for (const [uuid, entry] of Object.entries(parsed as Record<string, unknown>)) {
		if (!entry || typeof entry !== "object") {
			continue;
		}

		const {css, replace} = entry as Record<string, unknown>;

		if (typeof css !== "string" || !css.trim()) {
			continue;
		}

		result[uuid] = replace === true ? {css, replace: true} : {css};
	}

	return result;
}

// Empty entries are dropped, and no entries at all saves as ""
export function serializeNetworkStyles(styles: NetworkStyles): string {
	const kept: NetworkStyles = {};

	for (const [uuid, entry] of Object.entries(styles)) {
		if (entry.css.trim()) {
			kept[uuid] = entry.replace ? {css: entry.css, replace: true} : {css: entry.css};
		}
	}

	return Object.keys(kept).length ? JSON.stringify(kept) : "";
}

// What goes in the main and the network style elements
export function stylesFor(
	userStyles: string,
	networkStyles: NetworkStyles,
	networkUuid: string | undefined
): {user: string; network: string} {
	const entry = networkUuid ? networkStyles[networkUuid] : undefined;

	if (!entry) {
		return {user: userStyles, network: ""};
	}

	return {user: entry.replace ? "" : userStyles, network: entry.css};
}

const networkStyleId = "network-specified-css";

function networkStyleElement(): HTMLStyleElement | null {
	let element = document.getElementById(networkStyleId) as HTMLStyleElement | null;

	if (!element) {
		const userCss = document.getElementById("user-specified-css");

		if (!userCss) {
			return null;
		}

		// Right after the main Custom stylesheet, so it wins on equal selectors
		element = document.createElement("style");
		element.id = networkStyleId;
		userCss.after(element);
	}

	return element;
}

type ActiveNetwork = {uuid: string; name: string} | undefined;

// Sets data-network on <html> and fills both style elements. Runs before
// Vue renders a channel switch, so the new look lands with the new channel.
export function applyNetworkStyles(
	userStyles: string,
	networkStylesSetting: string,
	network: ActiveNetwork
) {
	const root = document.documentElement;

	if (network) {
		root.dataset.network = network.name;
		root.dataset.networkId = network.uuid;
	} else {
		delete root.dataset.network;
		delete root.dataset.networkId;
	}

	if (/[?&]nocss/.test(window.location.search)) {
		return;
	}

	const {user, network: css} = stylesFor(
		userStyles,
		parseNetworkStyles(networkStylesSetting),
		network?.uuid
	);
	const userElement = document.getElementById("user-specified-css");

	// Only touch the elements when the text changes, so switching between
	// channels of one network doesn't make the browser restyle the page
	if (userElement && userElement.textContent !== user) {
		userElement.textContent = user;
	}

	const networkElement = css ? networkStyleElement() : document.getElementById(networkStyleId);

	if (networkElement && networkElement.textContent !== css) {
		networkElement.textContent = css;
	}
}

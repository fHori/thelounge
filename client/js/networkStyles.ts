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

type ActiveNetwork = {uuid: string; name: string} | undefined;

const userStyleId = "user-specified-css";
const networkAttr = "data-network-css";

// Style elements whose @imports have all loaded (or failed)
const settled = new WeakSet<HTMLStyleElement>();

// Reloaded copies by the element they take over from, switched off until then
type Copy = {element: HTMLStyleElement; loaded: boolean; finish: (ok: boolean) => void};
const copies = new Map<HTMLStyleElement, Copy>();

const hasImport = (element: HTMLStyleElement) => /@import/i.test(element.textContent ?? "");

const isShown = (element: HTMLStyleElement) => element.media !== "not all";

// Every stylesheet stays in the page and is switched on and off with media.
// Changing the text instead would load its @imports again each time.
function setShown(element: HTMLStyleElement, shown: boolean) {
	if (isShown(element) !== shown) {
		element.media = shown ? "" : "not all";
	}
}

function setCss(element: HTMLStyleElement, css: string) {
	if (element.textContent !== css) {
		dropCopy(element);
		settled.delete(element);
		element.textContent = css;
	}
}

function createStyleElement(css: string): HTMLStyleElement {
	const element = document.createElement("style");
	element.media = "not all";
	element.textContent = css;
	element.addEventListener("load", () => settled.add(element));
	element.addEventListener("error", () => settled.add(element));
	return element;
}

const userStyleElement = () => document.getElementById(userStyleId) as HTMLStyleElement | null;

const networkStyleElements = () =>
	new Map(
		Array.from(
			document.querySelectorAll<HTMLStyleElement>(`style[${networkAttr}]`),
			(element) => [element.getAttribute(networkAttr)!, element]
		)
	);

// Sets data-network on <html> and shows the stylesheets that apply. Runs
// before Vue renders a channel switch, so the new look lands with the new
// channel. The other networks' stylesheets are loaded too, switched off.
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

	const user = userStyleElement();

	if (!user) {
		return;
	}

	const styles = new Map(Object.entries(parseNetworkStyles(networkStylesSetting)));
	const elements = networkStyleElements();

	setCss(user, userStyles);
	setShown(user, !(network && styles.get(network.uuid)?.replace));

	for (const [uuid, {css}] of styles) {
		let element = elements.get(uuid);

		if (element) {
			setCss(element, css);
		} else {
			element = createStyleElement(css);
			element.setAttribute(networkAttr, uuid);
			// After the main Custom stylesheet, so it wins on equal selectors
			user.after(element);
		}

		setShown(element, uuid === network?.uuid);
	}

	for (const [uuid, element] of elements) {
		if (!styles.has(uuid)) {
			dropCopy(element);
			element.remove();
		}
	}

	useLoadedCopies();
}

// Resolves once the network's stylesheet has loaded, or after the timeout
export function networkStyleLoaded(uuid: string | undefined, timeout: number): Promise<void> {
	const element = uuid ? networkStyleElements().get(uuid) : undefined;

	if (!element || !hasImport(element) || settled.has(element)) {
		return Promise.resolve();
	}

	return new Promise((resolve) => {
		element.addEventListener("load", () => resolve(), {once: true});
		element.addEventListener("error", () => resolve(), {once: true});
		setTimeout(resolve, timeout);
	});
}

function importingElements(): HTMLStyleElement[] {
	const user = userStyleElement();
	return [...(user ? [user] : []), ...networkStyleElements().values()].filter(hasImport);
}

export const stylesUseImports = () => importingElements().length > 0;

function dropCopy(element: HTMLStyleElement) {
	const copy = copies.get(element);
	copies.delete(element);
	copy?.element.remove();
	// Edited or reloaded again, which is not a failure
	copy?.finish(true);
}

function useCopy(element: HTMLStyleElement) {
	const copy = copies.get(element)?.element;

	if (!copy) {
		return;
	}

	copies.delete(element);
	const network = element.getAttribute(networkAttr);

	if (network === null) {
		copy.id = element.id;
	} else {
		copy.setAttribute(networkAttr, network);
	}

	copy.media = element.media;
	element.remove();
}

// Puts loaded copies in place where nobody sees the change
export function useLoadedCopies() {
	for (const [element, {loaded}] of copies) {
		if (loaded && (document.hidden || !isShown(element))) {
			useCopy(element);
		}
	}
}

// Loads the stylesheets with @imports again, next to the ones in use. With
// now they take over once loaded, otherwise when they are out of sight. One
// that fails to load is dropped and the old one stays.
export async function reloadImports(now = false): Promise<boolean> {
	const results = await Promise.all(
		importingElements().map(
			(element) =>
				new Promise<boolean>((resolve) => {
					dropCopy(element);
					const copy = createStyleElement(element.textContent ?? "");
					const state: Copy = {element: copy, loaded: false, finish: resolve};
					copies.set(element, state);

					copy.addEventListener(
						"load",
						() => {
							state.loaded = true;

							// Not if the CSS was edited or reloaded again meanwhile
							if (copies.get(element) === state) {
								if (now) {
									useCopy(element);
								} else {
									useLoadedCopies();
								}
							}

							resolve(true);
						},
						{once: true}
					);
					copy.addEventListener(
						"error",
						() => {
							resolve(false);

							if (copies.get(element) === state) {
								dropCopy(element);
							}
						},
						{once: true}
					);

					element.before(copy);
				})
		)
	);

	return results.every(Boolean);
}

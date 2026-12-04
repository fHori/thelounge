import storage from "../localStorage";
import type {ClientNetwork} from "../types";

const storageKey = "thelounge.networks.collapsed";

export function loadCollapsedNetworks(): Set<string> {
	try {
		const saved: unknown = JSON.parse(storage.get(storageKey) ?? "[]");
		return new Set(
			Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []
		);
	} catch {
		return new Set();
	}
}

export default (network: Pick<ClientNetwork, "uuid" | "isCollapsed">, isCollapsed: boolean) => {
	const networks = loadCollapsedNetworks();

	network.isCollapsed = isCollapsed;

	if (isCollapsed) {
		networks.add(network.uuid);
	} else {
		networks.delete(network.uuid);
	}

	storage.set(storageKey, JSON.stringify([...networks]));
};

import {store} from "../store";
import {router} from "../router";
import {parseSearch, serializeSearch} from "../helpers/searchQuery";

export function input(args: string[]): boolean {
	if (!store.state.settings.searchEnabled) {
		return false;
	}

	// Spelled the way the server reads it, so before: and after: work here
	// as they do in the search box
	const {filters, text} = parseSearch(args.join(" "));

	router
		.push({
			name: "SearchResults",
			params: {
				id: store.state.activeChannel?.channel.id,
			},
			query: {
				q: serializeSearch(filters, text),
			},
		})
		.catch((e: Error) => {
			// eslint-disable-next-line no-console
			console.error(`Failed to push SearchResults route: ${e.message}`);
		});

	return true;
}

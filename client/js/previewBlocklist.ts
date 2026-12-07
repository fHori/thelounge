import {computed} from "vue";
import {store} from "./store";
import {ClientMessage} from "./types";
import {compilePreviewBlocklist, previewBlockSettings} from "../../shared/previewBlocklist";

// The admin's and the user's lists, compiled again when either changes
const matcher = computed(() =>
	compilePreviewBlocklist(store.state.serverConfiguration?.prefetchBlocklist || {}, {
		domains: store.state.settings[previewBlockSettings.domains],
		nicks: store.state.settings[previewBlockSettings.nicks],
	})
);

/** Whether a message's link gets no preview: a blocked domain or sender */
export function isPreviewBlocked(message: ClientMessage | undefined, link: string): boolean {
	const blocklist = matcher.value;

	if (blocklist.empty) {
		return false;
	}

	const from = message?.from;

	return (
		blocklist.url(link) ||
		blocklist.nick(from?.nick) ||
		// A bridged message names its bot here
		blocklist.nick(from?.original_nick)
	);
}

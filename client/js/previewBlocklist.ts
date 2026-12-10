import {computed} from "vue";
import {store} from "./store";
import {ClientMessage, ClientNetwork} from "./types";
import {
	compilePreviewBlocklist,
	PreviewBlockMatcher,
	previewBlockSettings,
} from "../../shared/previewBlocklist";

// The admin's and the user's lists, compiled again when either changes
const globalLists = computed(() => ({
	admin: store.state.serverConfiguration?.prefetchBlocklist || {},
	user: {
		domains: store.state.settings[previewBlockSettings.domains],
		nicks: store.state.settings[previewBlockSettings.nicks],
	},
}));
const globalMatcher = computed(() =>
	compilePreviewBlocklist(globalLists.value.admin, globalLists.value.user)
);

// Those and a network's own lists, compiled again when one of them changes
const networkMatchers = new WeakMap<object, {key: string; matcher: PreviewBlockMatcher}>();

function matcherFor(network?: ClientNetwork): PreviewBlockMatcher {
	if (
		!network ||
		(!network.previewBlockChannels &&
			!network.previewBlockDomains &&
			!network.previewBlockNicks)
	) {
		return globalMatcher.value;
	}

	const own = {
		channels: network.previewBlockChannels,
		domains: network.previewBlockDomains,
		nicks: network.previewBlockNicks,
	};
	const key = JSON.stringify([globalLists.value, own]);
	const cached = networkMatchers.get(network);

	if (cached?.key === key) {
		return cached.matcher;
	}

	const matcher = compilePreviewBlocklist(globalLists.value.admin, globalLists.value.user, own);
	networkMatchers.set(network, {key, matcher});
	return matcher;
}

/** Whether a message's link gets no preview: a blocked domain or sender */
export function isPreviewBlocked(
	message: ClientMessage | undefined,
	link: string,
	network?: ClientNetwork
): boolean {
	const blocklist = matcherFor(network);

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

/** Whether links in a channel of a network get no preview */
export function isChannelPreviewBlocked(network: ClientNetwork | undefined, channel: string) {
	return !!network && matcherFor(network).channel(channel);
}

import {computed, ComputedRef} from "vue";
import {store} from "./store";
import {ClientMessage, ClientNetwork} from "./types";
import {
	compilePreviewBlocklist,
	parseBlockEntries,
	PreviewBlockMatcher,
	previewBlockSettings,
} from "../../shared/previewBlocklist";

const noAdminList: {domains?: string[]; nicks?: string[]} = {};

// The admin's and the user's lists, compiled again when either changes
const globalLists = computed(() => ({
	admin: store.state.serverConfiguration?.prefetchBlocklist || noAdminList,
	user: {
		domains: store.state.settings[previewBlockSettings.domains],
		nicks: store.state.settings[previewBlockSettings.nicks],
	},
}));
const globalMatcher = computed(() =>
	compilePreviewBlocklist(globalLists.value.admin, globalLists.value.user)
);

// Those and a network's own lists, each network's compiled again only when
// one of them changes
const networkMatchers = new WeakMap<ClientNetwork, ComputedRef<PreviewBlockMatcher>>();

function matcherFor(network?: ClientNetwork): PreviewBlockMatcher {
	if (!network) {
		return globalMatcher.value;
	}

	let matcher = networkMatchers.get(network);

	if (!matcher) {
		matcher = computed(() =>
			!network.previewBlockChannels &&
			!network.previewBlockDomains &&
			!network.previewBlockNicks
				? globalMatcher.value
				: compilePreviewBlocklist(globalLists.value.admin, globalLists.value.user, {
						channels: network.previewBlockChannels,
						domains: network.previewBlockDomains,
						nicks: network.previewBlockNicks,
					})
		);
		networkMatchers.set(network, matcher);
	}

	return matcher.value;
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

/** The admin's and the user's lists, as shown next to a network's own */
export function globalPreviewBlockEntries() {
	const {admin, user} = globalLists.value;
	const entries = (list: {domains?: unknown; nicks?: unknown}) => ({
		domains: parseBlockEntries(list.domains),
		nicks: parseBlockEntries(list.nicks),
	});

	return {admin: entries(admin), user: entries(user)};
}

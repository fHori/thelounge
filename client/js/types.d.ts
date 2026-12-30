import {HistoryCursor} from "../../shared/types/storage";
import {SharedChan} from "../../shared/types/chan";
import {SharedNetwork} from "../../shared/types/network";
import {SharedUser} from "../../shared/types/user";
import {SharedMention} from "../../shared/types/mention";
import {LinkPreview, SharedMsg} from "../../shared/types/msg";

interface LoungeWindow extends Window {
	g_TheLoungeRemoveLoading?: () => void;
}

type ClientUser = SharedUser;

// we will eventually need to put client specific fields here
// which are not shared with the server
export type ClientMessage = SharedMsg;

type ClientChan = Omit<SharedChan, "messages"> & {
	moreHistoryAvailable: boolean;
	storageHistoryCursor?: HistoryCursor;
	editTopic: boolean;
	messages: ClientMessage[];

	// these are added in store/initChannel
	pendingMessage: string;
	inputHistoryPosition: number;
	inputHistory: string[];
	historyLoading: boolean;
	// The request for older messages the channel waits for. An answer to any
	// other one is ignored, see startHistoryRequest
	historyRequest?: number;
	scrolledToBottom: boolean;
	usersOutdated: boolean;
	typingNicks: string[];
	// msgid for a +reply; quote (with the message's id) for a server without
	// it, where the quote goes in front of the text when it's sent
	replyingTo: {msgid?: string; id?: number; nick: string; text: string; quote?: string} | null;

	users: ClientUser[];

	// Set while `messages` holds a slice of old history that is not joined up
	// with the present, which is what jumping to an old message produces.
	historySlice?: HistorySlice;
};

type HistorySlice = {
	// Storage has messages newer than the end of the slice
	hasNewer: boolean;
	loadingNewer: boolean;
	// Like historyRequest, for the next page towards the present
	newerRequest?: number;
	// Messages that arrived live while the slice is shown. They can't be
	// appended, there is a gap between the slice and them.
	live: ClientMessage[];
	// `live` overflowed and was emptied, so the gap has to be closed from
	// storage rather than from `live`
	liveDropped: boolean;
};

type InitClientChan = ClientChan & {
	// total messages is deleted after its use when init event is sent/handled
	totalMessages?: number;
};

// We omit channels so we can use ClientChan[] instead of Chan[]
type ClientNetwork = Omit<SharedNetwork, "channels"> & {
	isJoinChannelShown: boolean;
	isCollapsed: boolean;
	channels: ClientChan[];
};

type NetChan = {
	channel: ClientChan;
	network: ClientNetwork;
};

type ClientMention = SharedMention;

type ClientLinkPreview = LinkPreview & {
	sourceLoaded?: boolean;
};

interface BeforeInstallPromptEvent extends Event {
	/**
	 * Returns an array of DOMString items containing the platforms on which the event was dispatched.
	 * This is provided for user agents that want to present a choice of versions to the user such as,
	 * for example, "web" or "play" which would allow the user to chose between a web version or
	 * an Android version.
	 */
	readonly platforms: Array<string>;

	/**
	 * Returns a Promise that resolves to a DOMString containing either "accepted" or "dismissed".
	 */
	readonly userChoice: Promise<{
		outcome: "accepted" | "dismissed";
		platform: string;
	}>;

	/**
	 * Allows a developer to show the install prompt at a time of their own choosing.
	 * This method returns a Promise.
	 */
	prompt(): Promise<void>;
}

interface SortableEvent {
	originalEvent: Event;
	item: HTMLElement;
}

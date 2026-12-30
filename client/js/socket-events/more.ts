import {nextTick} from "vue";

import socket from "../socket";
import {store} from "../store";
import {endHistoryRequest, isHistoryRequest, prependMessages} from "../chan";
import {extractInputHistory} from "../helpers/inputHistory";

socket.on("more", async (data) => {
	const channel = store.getters.findChannel(data.chan)?.channel;

	if (!channel) {
		return;
	}

	const {request} = data;

	// Asked for by what the channel showed before
	if (request !== undefined && !isHistoryRequest(channel, request)) {
		return;
	}

	channel.inputHistory = channel.inputHistory.concat(
		extractInputHistory(data.messages, 100 - channel.inputHistory.length)
	);

	// The newest page, sent when the channel was first read from storage,
	// doesn't belong in front of old history
	if (request === undefined && channel.historySlice) {
		return;
	}

	channel.moreHistoryAvailable = data.hasMore;
	channel.storageHistoryCursor = data.storageCursor;
	prependMessages(channel, data.messages);

	await nextTick();

	if (
		request === undefined
			? channel.historyRequest === undefined
			: isHistoryRequest(channel, request)
	) {
		endHistoryRequest(channel);
	}
});

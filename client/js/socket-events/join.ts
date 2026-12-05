import socket from "../socket";
import {store} from "../store";
import {switchToChannel} from "../router";
import {ClientChan} from "../types";
import {toClientChan} from "../chan";
import {isQuiet} from "../quietJoins";

socket.on("join", function (data) {
	const network = store.getters.findNetwork(data.network);

	if (!network) {
		return;
	}

	const clientChan: ClientChan = toClientChan(data.chan, data.network);
	network.channels.splice(data.index || -1, 0, clientChan);

	// Queries do not automatically focus, unless the user did a whois
	if (data.chan.type === "query" && !data.shouldOpen) {
		return;
	}

	// Joined from the channel browser: stay there
	if (isQuiet(data.network, data.chan.name)) {
		return;
	}

	// Bouncer networks connect in the background; their channels only take
	// focus when the user is already looking at that network (e.g. /join).
	if (network.bouncerManaged && store.state.activeChannel?.network.uuid !== network.uuid) {
		return;
	}

	const chan = store.getters.findChannel(data.chan.id);

	if (chan) {
		switchToChannel(chan.channel);
	} else {
		// eslint-disable-next-line no-console
		console.error("Could not find channel", data.chan.id);
	}
});

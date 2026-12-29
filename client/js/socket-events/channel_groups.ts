import socket from "../socket";
import {store} from "../store";
import validGroups from "../helpers/validGroups";

// Handle channel groups from seedpool/enhanced capable servers
socket.on("channel:groups", (data) => {
	const channel = store.getters.findChannel(data.chan)?.channel;

	if (!channel) {
		return;
	}

	if (!Array.isArray(data.groups)) {
		return;
	}

	channel.groups = validGroups(data.groups);
});

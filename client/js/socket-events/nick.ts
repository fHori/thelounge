import socket from "../socket";
import {store} from "../store";
import drafts from "../drafts";
import {renameChannelInCategories} from "../channelCategories";
import {ChanType} from "../../../shared/types/chan";

socket.on("nick", function (data) {
	const network = store.getters.findNetwork(data.network);

	if (network) {
		network.nick = data.nick;
	}
});

socket.on("channel:rename", function (data) {
	const channel = store.getters.findChannel(data.chan);

	if (channel) {
		drafts.rename(channel.network.uuid, channel.channel, data.name);

		// Direct messages are renamed too, and aren't in categories
		if (channel.channel.type === ChanType.CHANNEL) {
			renameChannelInCategories(channel.network.uuid, channel.channel.name, data.name);
		}

		channel.channel.name = data.name;
	}
});

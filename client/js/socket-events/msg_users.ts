import socket from "../socket";
import {store} from "../store";
import {setMentionedUsers} from "../chan";

socket.on("msg:users", function (data) {
	const netChan = store.getters.findChannel(data.chan);

	if (netChan) {
		setMentionedUsers(netChan.channel, data.messages);
	}
});

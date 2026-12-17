import socket from "../socket";
import {store} from "../store";
import {setReactions} from "../reactions";

socket.on("msg:react", function (data) {
	const netChan = store.getters.findChannel(data.chan);

	if (netChan) {
		setReactions(netChan.channel, data.msgid, data.reactions);
	}
});

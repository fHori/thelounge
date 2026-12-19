import socket from "../socket";
import {store} from "../store";
import keepUnchangedUsers from "../helpers/keepUnchangedUsers";
import validGroups from "../helpers/validGroups";

socket.on("names", function (data) {
	const netChan = store.getters.findChannel(data.id);

	if (netChan) {
		netChan.channel.users = keepUnchangedUsers(netChan.channel.users, data.users);

		if (Array.isArray(data.groups)) {
			netChan.channel.groups = validGroups(data.groups);
		}
	}
});

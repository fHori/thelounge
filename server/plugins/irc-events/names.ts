import {IrcEventHandler} from "../../client.js";
import {forgetNames} from "../lazyNames.js";
import {whoChannel} from "../channelWho.js";
import {noticeSilentJoin} from "../silentJoin.js";
import {userListLoaded} from "../mentionedUsers.js";

export default <IrcEventHandler>function (irc, network) {
	irc.on("userlist", (data) => {
		const chan = network.getChannel(data.channel);

		if (typeof chan === "undefined") {
			return;
		}

		const newUsers = new Map();

		data.users.forEach((user) => {
			const newUser = chan.getUser(user.nick);
			newUser.setModes(user.modes, network.serverOptions.PREFIX);

			// Only there with the userhost-in-names capability
			if (user.ident && user.hostname) {
				newUser.ident = user.ident;
				newUser.hostname = user.hostname;
			}

			newUsers.set(user.nick.toLowerCase(), newUser);
		});

		chan.users = newUsers;
		userListLoaded(this, chan);

		if (newUsers.has(irc.user.nick.toLowerCase()) && noticeSilentJoin(this, chan)) {
			irc.raw("MODE", chan.name);
			whoChannel(this, network, chan);
		}

		this.usersChanged(chan);
	});

	// Lists asked for without implicit NAMES are asked for again
	irc.on("socket close", () => {
		network.channels.forEach(forgetNames);
	});

	irc.on("wholist", (data) => {
		const chan = network.getChannel(data.target);

		if (typeof chan === "undefined") {
			return;
		}

		let changed = false;

		data.users.forEach((whoUser) => {
			const user = chan.findUser(whoUser.nick);

			if (user && whoUser.bot && !user.isBot) {
				user.isBot = true;
				changed = true;
			}
		});

		if (changed) {
			this.usersChanged(chan);
		}
	});
};

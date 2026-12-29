import {IrcEventHandler} from "../../client.js";

import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {historyBatch, pushReplayed, replayTarget} from "../eventPlayback.js";

export default <IrcEventHandler>function (irc, network) {
	irc.on("quit", (data) => {
		const replay = historyBatch(data);

		// History of one buffer: the user may be in our channels now
		if (replay) {
			const chan = replayTarget(network, replay);

			if (chan) {
				pushReplayed(
					this,
					network,
					chan,
					new Msg({
						time: data.time,
						type: MessageType.QUIT,
						text: data.message || "",
						hostmask: data.ident + "@" + data.hostname,
						from: chan.getUser(data.nick),
						msgid: data.tags?.msgid,
					})
				);
			}

			return;
		}

		network.channels.forEach((chan) => {
			const user = chan.findUser(data.nick);

			if (typeof user === "undefined") {
				return;
			}

			const msg = new Msg({
				time: data.time,
				type: MessageType.QUIT,
				text: data.message || "",
				hostmask: data.ident + "@" + data.hostname,
				from: user,
				msgid: data.tags?.msgid,
			});

			// User list update callback - executed regardless of buffering
			const updateUserList = () => {
				chan.removeUser(user);
			};

			// Try to process through mass event aggregator
			const wasBuffered = this.massEventAggregator.processMessage(
				network,
				chan,
				msg,
				updateUserList
			);

			if (!wasBuffered) {
				// Not in mass event mode - process normally
				chan.pushMessage(this, msg);
				updateUserList();
			} else {
				// The browser removes users when the quit message arrives; a captured
				// quit sends none, so tell it the list changed
				this.usersChanged(chan);
			}
		});

		// If user with the nick we are trying to keep has quit, try to get this nick
		if (network.keepNick === data.nick) {
			irc.changeNick(network.keepNick);
			network.keepNick = null;
		}
	});
};

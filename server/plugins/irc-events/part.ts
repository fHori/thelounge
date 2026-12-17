import {IrcEventHandler} from "../../client.js";

import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {isReplayed, pushReplayed} from "../eventPlayback.js";

export default <IrcEventHandler>function (irc, network) {
	irc.on("part", (data) => {
		if (!data.channel) {
			return;
		}

		const chan = network.getChannel(data.channel);

		if (typeof chan === "undefined") {
			return;
		}

		const user = chan.getUser(data.nick);
		const msg = new Msg({
			type: MessageType.PART,
			time: data.time,
			text: data.message || "",
			hostmask: data.ident + "@" + data.hostname,
			from: user,
			self: data.nick === irc.user.nick,
			msgid: data.tags?.msgid,
		});

		// History: nobody leaves, and our own old part closes nothing
		if (isReplayed(data)) {
			pushReplayed(this, network, chan, msg);
			return;
		}

		// Self parts should not be buffered and need special handling
		if (data.nick === irc.user.nick) {
			chan.pushMessage(this, msg);
			this.part(network, chan);
			return;
		}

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
			// The browser removes users when the part message arrives; a captured
			// part sends none, so tell it the list changed
			this.usersChanged(chan);
		}
	});
};

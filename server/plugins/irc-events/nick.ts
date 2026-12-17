import {IrcEventHandler} from "../../client.js";

import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";
import {historyBatch, pushReplayed, replayTarget} from "../eventPlayback.js";

export default <IrcEventHandler>function (irc, network) {
	irc.on("nick", (data) => {
		const replay = historyBatch(data);

		// History of one buffer: our own nick, the user list and the names
		// of private conversations stay as they are
		if (replay) {
			const chan = replayTarget(network, replay);

			if (chan) {
				pushReplayed(
					this,
					network,
					chan,
					new Msg({
						time: data.time,
						from: chan.getUser(data.nick),
						type: MessageType.NICK,
						new_nick: data.new_nick,
						self: data.nick === irc.user.nick,
						msgid: data.tags?.msgid,
					})
				);
			}

			return;
		}

		const self = data.nick === irc.user.nick;

		if (self) {
			network.setNick(data.new_nick);

			const lobby = network.getLobby();
			const msg = new Msg({
				text: `You're now known as ${data.new_nick}`,
			});
			lobby.pushMessage(this, msg, true);

			this.save();
			this.emit("nick", {
				network: network.uuid,
				nick: data.new_nick,
			});
		}

		network.channels.forEach((chan) => {
			const user = chan.findUser(data.nick);

			if (typeof user === "undefined") {
				// Update monitor list for query channels that match the old nick
				if (
					chan.type === ChanType.QUERY &&
					chan.name.toLowerCase() === data.nick.toLowerCase()
				) {
					network.renameMonitor(chan.name, data.new_nick);
					chan.name = data.new_nick;

					const nickMsg = new Msg({
						time: data.time,
						from: chan.getUser(data.nick),
						type: MessageType.NICK,
						new_nick: data.new_nick,
					});
					chan.pushMessage(this, nickMsg);

					this.emit("channel:rename", {
						chan: chan.id,
						name: data.new_nick,
					});

					this.save();
				}

				return;
			}

			const msg = new Msg({
				time: data.time,
				from: user,
				type: MessageType.NICK,
				new_nick: data.new_nick,
			});

			// User list update callback - executed regardless of buffering
			const updateUserList = () => {
				chan.removeUser(user);
				user.nick = data.new_nick;
				chan.setUser(user);

				this.usersChanged(chan);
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
			}
		});
	});
};

import {IrcEventHandler} from "../../client.js";
import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";
import {historyBatch, pushReplayed, replayTarget} from "../eventPlayback.js";

export default <IrcEventHandler>function (irc, network) {
	const handleAway = (type: MessageType, data) => {
		const away = data.message ?? null;
		const replay = historyBatch(data);

		// History of one buffer: nobody's away state changes. Channels show
		// no away messages live, so only a private conversation keeps one.
		if (replay) {
			const chan = replayTarget(network, replay);

			if (chan?.type === ChanType.QUERY) {
				pushReplayed(
					this,
					network,
					chan,
					new Msg({
						type: type,
						text: away || "",
						time: data.time,
						from: chan.getUser(data.nick),
						self: !!data.self,
						msgid: data.tags?.msgid,
					})
				);
			}

			return;
		}

		if (data.self) {
			const msg = new Msg({
				self: true,
				type: type,
				text: away,
				time: data.time,
			});

			network.getLobby().pushMessage(this, msg, true);

			return;
		}

		network.channels.forEach((chan) => {
			let user;

			switch (chan.type) {
				case ChanType.QUERY: {
					if (data.nick.toLowerCase() !== chan.name.toLowerCase()) {
						return;
					}

					if (chan.userAway === away) {
						return;
					}

					// Store current away message on channel model,
					// because query windows have no users
					chan.userAway = away;

					this.emit("user:away", {
						chan: chan.id,
						nick: data.nick,
						away: away,
					});

					user = chan.getUser(data.nick);

					const msg = new Msg({
						type: type,
						text: away || "",
						time: data.time,
						from: user,
					});

					chan.pushMessage(this, msg);

					break;
				}

				case ChanType.CHANNEL: {
					user = chan.findUser(data.nick);

					if (!user || user.away === away) {
						return;
					}

					user.away = away;

					this.emit("user:away", {
						chan: chan.id,
						nick: data.nick,
						away: away,
					});

					break;
				}
			}
		});
	};

	irc.on("away", (data) => handleAway(MessageType.AWAY, data));
	irc.on("back", (data) => handleAway(MessageType.BACK, data));
};

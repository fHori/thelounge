import Msg from "../../models/msg.js";
import User from "../../models/user.js";
import type {IrcEventHandler} from "../../client.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanState} from "../../../shared/types/chan.js";
import {isReplayed, pushReplayed} from "../eventPlayback.js";
import {whoChannel} from "../channelWho.js";
import {ensureNames, forgetNames, isOpenInBrowser, lazyNamesEnabled} from "../lazyNames.js";

export default <IrcEventHandler>function (irc, network) {
	const joinMsg = (data) =>
		new Msg({
			time: data.time,
			from: new User({nick: data.nick}),
			hostmask: data.ident + "@" + data.hostname,
			gecos: data.gecos,
			account: data.account,
			type: MessageType.JOIN,
			self: data.nick === irc.user.nick,
			msgid: data.tags?.msgid,
		});

	irc.on("join", (data) => {
		// History of a channel we have; it doesn't join or open anything
		if (isReplayed(data)) {
			const replayChan = network.getChannel(data.channel);

			if (replayChan) {
				pushReplayed(this, network, replayChan, joinMsg(data));
			}

			return;
		}

		let chan = network.getChannel(data.channel);

		if (typeof chan === "undefined") {
			chan = this.createChannel({
				name: data.channel,
				state: ChanState.JOINED,
			});

			this.emit("join", {
				network: network.uuid,
				chan: chan.getFilteredClone(true),
				shouldOpen: false,
				index: network.addChannel(chan),
			});
			this.save();

			chan.loadMessages(this, network);

			// Request channels' modes
			network.irc.raw("MODE", chan.name);
		} else if (data.nick === irc.user.nick) {
			chan.state = ChanState.JOINED;

			this.emit("channel:state", {
				chan: chan.id,
				state: chan.state,
			});
		}

		const msg = joinMsg(data);

		const isBot = "bot" in (data.tags || {});

		// User list update callback - executed regardless of buffering
		const updateUserList = () => {
			chan.setUser(
				new User({nick: data.nick, ident: data.ident, hostname: data.hostname, isBot})
			);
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

		if (data.nick !== irc.user.nick) {
			return;
		}

		chan.requestDeferredPlayback(this, network);

		// Without implicit NAMES the user list, and WHO for away statuses with
		// it, waits until a browser shows the channel
		if (lazyNamesEnabled(network)) {
			forgetNames(chan);

			if (isOpenInBrowser(this, chan)) {
				ensureNames(network, chan, () => whoChannel(this, network, chan));
			}

			return;
		}

		// When we join a channel, send WHO to get initial away statuses
		whoChannel(this, network, chan);
	});
};

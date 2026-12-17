import type {IrcEventHandler} from "../../client.js";
import Msg from "../../models/msg.js";
import log from "../../log.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";
import {isReplayed, type EventBatch} from "../eventPlayback.js";
import {renameRequest} from "../chathistory.js";

type RenameEvent = {
	nick?: string;
	channel: string;
	new_channel: string;
	message: string;
	time?: number;
	tags?: Record<string, string>;
	batch?: EventBatch;
};

// IRCv3 draft/channel-rename: the channel keeps its tab, unread state and
// history under the new name. Without the capability the server sends a
// PART and a JOIN instead, which closes the tab and starts a new one.
// https://ircv3.net/specs/extensions/channel-rename
export default <IrcEventHandler>function (irc, network) {
	irc.on("channel rename", (data: RenameEvent) => {
		// Moving history again on a replay would be wrong, and it is no news
		if (isReplayed(data)) {
			return;
		}

		const chan = network.getChannel(data.channel);

		if (!chan || chan.type !== ChanType.CHANNEL) {
			return;
		}

		const oldName = chan.name;
		const newName = data.new_channel;

		if (oldName === newName) {
			return;
		}

		// A parted tab of the new name goes: the renamed channel is that
		// channel now, and the history of both ends up under its name
		const stale = network.getChannel(newName);

		if (stale && stale !== chan) {
			this.part(network, stale);
		}

		chan.name = newName;
		this.renameChannelState(network, oldName, newName);
		renameRequest(network, oldName, newName);

		// Before the status message, so it is stored under the new name after
		// the rows are moved; the storage thread handles requests in order
		for (const storage of this.messageStorage) {
			storage
				.renameChannel?.(network, oldName, newName)
				.catch((e) => log.error(`Could not move the history of ${oldName}: ${e}`));
		}

		chan.pushMessage(
			this,
			new Msg({
				time: data.time ? new Date(data.time) : undefined,
				type: MessageType.RENAME,
				from: data.nick ? chan.getUser(data.nick) : undefined,
				params: [oldName, newName],
				text: data.message,
				self: data.nick === irc.user.nick,
				msgid: data.tags?.msgid,
			})
		);

		this.emit("channel:rename", {chan: chan.id, name: newName});
		this.save();
	});
};

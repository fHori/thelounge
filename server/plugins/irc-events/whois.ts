import {learnAwayMessage} from "../awayMessage.js";
import Client, {IrcEventHandler} from "../../client.js";

import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";
import {requestReadMarker} from "../readMarker.js";
import {metadataEnabled} from "../metadata.js";
import {userTextFields} from "../../../shared/metadata.js";

interface WhoisData {
	nick: string;
	error?: boolean;
	idle?: number;
	logon?: number;
	whowas?: boolean;
	[key: string]: unknown;
}

export default <IrcEventHandler>function (this: Client, irc, network) {
	irc.on("whois", (data: WhoisData) => {
		handleWhois.call(this, data);
	});

	irc.on("whowas", (data: WhoisData) => {
		data.whowas = true;

		handleWhois.call(this, data);
	});

	function handleWhois(this: Client, data: WhoisData) {
		if (!data.whowas && !data.error) {
			learnAwayMessage(this, network, data.nick, data.away);
		}

		// A reply to a lookup made for a tracker profile link, which the user
		// didn't ask to see
		if (this.userIdentLookup.handleWhois(network, data)) {
			return;
		}

		// Metadata from RPL_WHOISKEYVALUE: only the cleaned text fields are kept
		if (data.metadata) {
			const fields = metadataEnabled(this)
				? userTextFields(data.metadata as Record<string, string>)
				: {};
			data.metadata = Object.keys(fields).length ? fields : undefined;
		}

		let chan = network.getChannel(data.nick);

		if (typeof chan === "undefined") {
			// Do not create new windows for errors as they may contain illegal characters
			if (data.error) {
				chan = network.getLobby()!;
			} else {
				chan = this.createChannel({
					type: ChanType.QUERY,
					name: data.nick,
				});

				this.emit("join", {
					network: network.uuid,
					chan: chan.getFilteredClone(true),
					shouldOpen: true,
					index: network.addChannel(chan),
				});
				chan.loadMessages(this, network);
				requestReadMarker(network, chan);
				this.save();
			}
		}

		let msg;

		if (data.error) {
			msg = new Msg({
				type: MessageType.ERROR,
				text: "No such nick: " + data.nick,
			});
		} else {
			// Absolute datetime in milliseconds since nick is idle
			data.idleTime = Date.now() - (data.idle ?? 0) * 1000;
			// Absolute datetime in milliseconds when nick logged on.
			data.logonTime = (data.logon ?? 0) * 1000;
			msg = new Msg({
				type: MessageType.WHOIS,
				whois: data,
			});
		}

		chan.pushMessage(this, msg);
	}
};

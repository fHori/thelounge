import {PluginInputHandler} from "./index.js";
import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";
import {rainbow} from "../../../shared/rainbow.js";

export {rainbow};

const commands = ["rainbow", "rgb"];

const input: PluginInputHandler = function ({irc}, chan, cmd, args) {
	if (chan.type !== ChanType.CHANNEL && chan.type !== ChanType.QUERY) {
		chan.pushMessage(
			this,
			new Msg({
				type: MessageType.ERROR,
				text: `${cmd} command can only be used in channels and queries.`,
			})
		);

		return;
	}

	if (args.length === 0) {
		return true;
	}

	const text = rainbow(args.join(" "));
	irc.say(chan.name, text);

	// If the IRCd does not support echo-message, simulate the message
	// being sent back to us.
	if (!irc.network.cap.isEnabled("echo-message")) {
		irc.emit("privmsg", {
			nick: irc.user.nick,
			ident: irc.user.username,
			hostname: irc.user.host,
			target: chan.name,
			message: text,
		});
	}

	return true;
};

export default {
	commands,
	input,
};

import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";
import {PluginInputHandler} from "./index.js";

const commands = ["relaymsg"];

// /relaymsg <nick> <text>: says <text> in this channel as <nick>, the way a
// bridge does (https://ircv3.net/specs/extensions/relaymsg). The server
// decides who may, and needs the nick to hold its separator, e.g. "alice/d".
const input: PluginInputHandler = function (network, chan, cmd, args) {
	const error = (text: string) =>
		chan.pushMessage(this, new Msg({type: MessageType.ERROR, text}));

	if (!network.irc.network.cap.isEnabled("draft/relaymsg")) {
		error("This server does not relay messages (draft/relaymsg).");
		return;
	}

	if (chan.type !== ChanType.CHANNEL) {
		error("/relaymsg works in channels only.");
		return;
	}

	const separator = network.irc.network.cap.available.get("draft/relaymsg") || "/";
	const [nick, ...words] = args;
	const text = words.join(" ");

	if (!nick || !text) {
		error(`Usage: /relaymsg <nick${separator}bridge> <message>`);
		return;
	}

	network.irc.raw("RELAYMSG", chan.name, nick, text);
	return true;
};

export default {
	commands,
	input,
};

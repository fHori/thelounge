import {PluginInputHandler} from "./index.js";

import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {
	enabledMetadataCap,
	expectReplies,
	isValidKey,
	metadataEnabled,
	parseMetadataCap,
} from "../metadata.js";

const commands = ["metadata"];

const BAD_KEY = "Keys use lowercase letters, digits and _ . / - only.";

const USAGE =
	"Usage: /metadata [list [nick]] | get <nick> <key…> | set <key> <value> | unset <key>";

const input: PluginInputHandler = function (network, chan, cmd, args) {
	const error = (text: string) =>
		chan.pushMessage(this, new Msg({type: MessageType.ERROR, text}), true);

	if (!metadataEnabled(this)) {
		error("Metadata is off. Turn it on in Settings → Experimental.");
		return;
	}

	const irc = network.irc;

	if (!enabledMetadataCap(irc)) {
		error("This network doesn't support metadata.");
		return;
	}

	const sub = (args[0] || "list").toLowerCase();

	const send = (target: string, ...rest: string[]) => {
		expectReplies(network, target, chan.id);
		irc.raw("METADATA", target, ...rest);
	};

	switch (sub) {
		case "list": {
			const target = args[1] || "*";
			send(target, "LIST");
			return;
		}

		case "get": {
			const [target, ...keys] = args.slice(1);

			if (!target || keys.length === 0) {
				error(USAGE);
				return;
			}

			if (!keys.every(isValidKey)) {
				error(BAD_KEY);
				return;
			}

			send(target, "GET", ...keys);
			return;
		}

		case "set":

		case "unset": {
			const key = args[1];
			const value = args
				.slice(2)
				.join(" ")
				.replace(/[\r\n\0]+/g, " ")
				.trim();

			if (!key || (sub === "set" && !value)) {
				error(sub === "set" ? USAGE : "Usage: /metadata unset <key>");
				return;
			}

			if (!isValidKey(key)) {
				error(BAD_KEY);
				return;
			}

			// As offered now: a bouncer's limits change with the server behind it
			const cap = enabledMetadataCap(network.irc);
			const maxBytes = parseMetadataCap(
				cap && network.irc?.network.cap.available.get(cap)
			).maxValueBytes;

			if (sub === "set" && maxBytes !== null && Buffer.byteLength(value) > maxBytes) {
				error(`That value is too long for this network (${maxBytes} bytes at most).`);
				return;
			}

			if (sub === "set") {
				send("*", "SET", key, value);
			} else {
				send("*", "SET", key);
			}

			return;
		}

		default:
			error(USAGE);
	}
};

export default {
	commands,
	input,
};

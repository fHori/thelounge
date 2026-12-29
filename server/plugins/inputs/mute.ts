import Chan from "../../models/chan.js";
import Network from "../../models/network.js";
import {PluginInputHandler} from "./index.js";

import Msg from "../../models/msg.js";

import Client from "../../client.js";
import {MessageType} from "../../../shared/types/msg.js";
import {ChanType} from "../../../shared/types/chan.js";

const commands = ["mute", "unmute"];
const allowDisconnected = true;

// Match with the server's CASEMAPPING (rfc1459 folds []\\ to {}|), plain lowercase before connect
function args_to_channels(network: Network, args: string[]) {
	const fold = (s: string) => (network.irc ? network.irc.caseLower(s) : s.toLowerCase());
	const targets: Chan[] = [];
	const missing: string[] = [];

	for (const arg of args) {
		const argFolded = fold(arg);
		const target = network.channels.find((c) => fold(c.name) === argFolded);

		if (target) {
			targets.push(target);
		} else {
			missing.push(arg);
		}
	}

	return {targets, missing};
}

function change_mute_state(client: Client, network: Network, target: Chan, valueToSet: boolean) {
	if (target.type === ChanType.SPECIAL) {
		return;
	}

	network.setMuteStatus(target, valueToSet);
	client.emit("mute:changed", {
		target: target.id,
		status: valueToSet,
	});
}

const input: PluginInputHandler = function (network, chan, cmd, args) {
	const valueToSet = cmd === "mute" ? true : false;

	if (args.length === 0) {
		change_mute_state(this, network, chan, valueToSet);
		this.save();
		return;
	}

	const {targets, missing} = args_to_channels(network, args);

	if (missing.length) {
		chan.pushMessage(
			this,
			new Msg({
				type: MessageType.ERROR,
				text: `No open ${
					missing.length === 1 ? "channel or user" : "channels or users"
				} found for ${missing.join(",")}`,
			})
		);
		return;
	}

	for (const target of targets) {
		change_mute_state(this, network, target, valueToSet);
	}

	this.save();
};

export default {
	commands,
	input,
	allowDisconnected,
};

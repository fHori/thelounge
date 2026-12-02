import {PluginInputHandler} from "./index.js";

const commands = ["quit"];
const allowDisconnected = true;

const input: PluginInputHandler = function (network, chan, cmd, args) {
	const quitMessage = args[0] ? args.join(" ") : undefined;
	this.removeNetwork(network, quitMessage);

	return true;
};

export default {
	commands,
	input,
	allowDisconnected,
};

import {IrcEventHandler} from "../../client.js";
import log from "../../log.js";
import {forgetRequests, onHistoryBatch, onTargetsBatch} from "../chathistory.js";

type BatchCommand = {
	command: string;
	params: string[];
	getServerTime?: () => number | undefined;
};

type BatchEndEvent = {
	params?: string[];
	commands?: BatchCommand[];
};

// The lines of a chathistory batch go through the usual message handlers
// before "batch end", this only pages on and reads TARGETS replies.
// https://ircv3.net/specs/extensions/chathistory
export default <IrcEventHandler>function (irc, network) {
	irc.on("batch end chathistory", (batch: BatchEndEvent) => {
		const target = batch.params?.[0];

		if (!target) {
			return;
		}

		// A multiline message counts once, by the end of its nested batch,
		// which has no time: the next page starts from the last line that has
		const commands = batch.commands ?? [];
		let lastTime: number | undefined;

		for (let i = commands.length - 1; i >= 0 && !lastTime; i--) {
			lastTime = commands[i].getServerTime?.();
		}

		onHistoryBatch(network, target, lastTime, commands.length);
	});

	irc.on("batch end draft/chathistory-targets", (batch: BatchEndEvent) => {
		const targets = (batch.commands ?? [])
			.filter((cmd) => cmd.command === "CHATHISTORY" && cmd.params[0] === "TARGETS")
			.map((cmd) => cmd.params[1]);

		onTargetsBatch(network, targets);
	});

	// Asked for in the background, so the failure isn't shown in a buffer
	irc.on("standard reply", (data: {type: string; command: string; description: string}) => {
		if (data.type === "FAIL" && data.command === "CHATHISTORY") {
			log.debug(`CHATHISTORY failed on ${network.name}: ${data.description}`);
		}
	});

	irc.on("socket close", () => forgetRequests(network));
};

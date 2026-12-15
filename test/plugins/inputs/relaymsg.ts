import {expect} from "chai";
import Chan from "../../../server/models/chan.js";
import Msg from "../../../server/models/msg.js";
import relaymsg from "../../../server/plugins/inputs/relaymsg.js";
import {ChanType} from "../../../shared/types/chan.js";

function setup(capEnabled = true, type = ChanType.CHANNEL) {
	const raw: string[][] = [];
	const errors: string[] = [];
	const network = {
		irc: {
			network: {
				cap: {
					isEnabled: (cap: string) => capEnabled && cap === "draft/relaymsg",
					available: new Map([["draft/relaymsg", "/"]]),
				},
			},
			raw: (...args: string[]) => raw.push(args),
		},
	};
	const chan = new Chan({name: "#bridge", type});

	chan.pushMessage = (_client: unknown, msg: Msg) => {
		errors.push(msg.text);
	};

	const run = (args: string[]) =>
		relaymsg.input.call({} as never, network as never, chan, "relaymsg", args);

	return {raw, errors, run};
}

describe("/relaymsg", function () {
	it("sends RELAYMSG to the channel as the given nick", function () {
		const {raw, run} = setup();
		run(["alice/d", "hello", "there"]);
		expect(raw).to.deep.equal([["RELAYMSG", "#bridge", "alice/d", "hello there"]]);
	});

	it("explains itself without the capability, outside channels and without text", function () {
		for (const [cap, type, args] of [
			[false, ChanType.CHANNEL, ["alice/d", "hi"]],
			[true, ChanType.QUERY, ["alice/d", "hi"]],
			[true, ChanType.CHANNEL, ["alice/d"]],
		] as const) {
			const {raw, errors, run} = setup(cap, type);
			run([...args]);
			expect(raw).to.have.lengthOf(0);
			expect(errors).to.have.lengthOf(1);
		}
	});
});

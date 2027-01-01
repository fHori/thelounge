import {expect} from "chai";
import {
	cancelAllHistoryRequests,
	setMentionedUsers,
	startPendingJump,
} from "../../../client/js/chan.js";
import type {ClientChan, ClientNetwork} from "../../../client/js/types.js";

const chan = (id: number) => ({id, historyLoading: false}) as ClientChan;
const network = (channels: ClientChan[]) => ({channels}) as ClientNetwork;

describe("cancelAllHistoryRequests", function () {
	it("stops every channel from waiting for older messages", function () {
		const first = chan(1);
		const second = chan(2);
		first.historyLoading = true;
		second.historyLoading = true;

		cancelAllHistoryRequests([network([first]), network([second, chan(3)])]);

		expect(first.historyLoading).to.equal(false);
		expect(second.historyLoading).to.equal(false);
	});

	it("lets a history slice ask for newer messages again", function () {
		const reading = chan(5);
		reading.historySlice = {hasNewer: true, loadingNewer: true, live: [], liveDropped: true};

		cancelAllHistoryRequests([network([reading])]);

		expect(reading.historySlice.loadingNewer).to.equal(false);
	});

	it("gives up jumps that are waiting for their answer", function () {
		const jumping = chan(4);
		let cancelled = false;
		startPendingJump(jumping, 1000, () => (cancelled = true));

		cancelAllHistoryRequests([network([jumping])]);

		expect(jumping.historyLoading).to.equal(false);
		expect(cancelled).to.equal(true);
	});
});

describe("setMentionedUsers", function () {
	it("replaces only the message with that id and time", function () {
		const time = new Date(1000);
		const older = {id: 1, time: new Date(5), text: "bob", users: [], previews: []};
		const named = {id: 1, time, text: "bob, hi", users: [], previews: []};
		const channel = {id: 9, messages: [older, named]} as unknown as ClientChan;

		setMentionedUsers(channel, [{id: 1, time: 1000, users: ["bob"]}]);

		expect(channel.messages[0]).to.equal(older);
		expect(channel.messages[1]).to.not.equal(named);
		expect(channel.messages[1].users).to.deep.equal(["bob"]);
	});
});

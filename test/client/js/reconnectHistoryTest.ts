import {expect} from "chai";
import {applyReconnectHistory, newestMessageId} from "../../../client/js/chan.js";
import type {ClientChan, ClientNetwork} from "../../../client/js/types.js";
import type {SharedMsg} from "../../../shared/types/msg.js";
import type {SharedNetworkChan} from "../../../shared/types/network.js";

// A message whose time is its id in seconds, unless given
const msg = (id: number, time = id * 1000) => ({id, time: new Date(time)}) as SharedMsg;
const ids = (messages: SharedMsg[]) => messages.map((m) => m.id);

const chan = (messages: SharedMsg[], extra: Partial<ClientChan> = {}) =>
	({messages, moreHistoryAvailable: false, ...extra}) as ClientChan;

const sent = (
	historySync: SharedNetworkChan["historySync"],
	messages: SharedMsg[],
	extra: Partial<SharedNetworkChan> = {}
) => ({historySync, messages, historyLoaded: true, totalMessages: messages.length, ...extra});

describe("applyReconnectHistory", function () {
	describe("delta", function () {
		it("adds missed messages after the ones held", function () {
			const channel = chan([msg(1), msg(2)]);

			applyReconnectHistory(channel, sent("delta", [msg(3), msg(4)]));

			expect(ids(channel.messages)).to.deep.equal([1, 2, 3, 4]);
		});

		it("puts a missed message played back by a bouncer where its time belongs", function () {
			const channel = chan([msg(1), msg(3)]);

			applyReconnectHistory(channel, sent("delta", [msg(10, 2000)]));

			expect(ids(channel.messages)).to.deep.equal([1, 10, 3]);
		});

		it("doesn't add a message twice", function () {
			const channel = chan([msg(1), msg(2)]);

			applyReconnectHistory(channel, sent("delta", [msg(2), msg(3)]));

			expect(ids(channel.messages)).to.deep.equal([1, 2, 3]);
		});

		it("keeps the storage cursor, older history still follows on", function () {
			const cursor = {time: 500, rowId: 1};
			const channel = chan([msg(1)], {
				storageHistoryCursor: cursor,
				moreHistoryAvailable: true,
			});

			applyReconnectHistory(channel, sent("delta", [msg(2)], {totalMessages: 1}));

			expect(channel.storageHistoryCursor).to.equal(cursor);
			expect(channel.moreHistoryAvailable).to.equal(true);
		});

		it("keeps missed messages aside while a history slice is shown", function () {
			const live = [msg(50)];
			const channel = chan([msg(1), msg(2)], {
				historySlice: {hasNewer: true, loadingNewer: false, live, liveDropped: false},
			});

			applyReconnectHistory(channel, sent("delta", [msg(50), msg(51)]));

			expect(ids(channel.messages)).to.deep.equal([1, 2]);
			expect(ids(channel.historySlice!.live)).to.deep.equal([50, 51]);
		});
	});

	describe("reset", function () {
		it("replaces what is held with the newest page", function () {
			const channel = chan([msg(1), msg(2)]);

			applyReconnectHistory(channel, sent("reset", [msg(200), msg(201)]));

			expect(ids(channel.messages)).to.deep.equal([200, 201]);
		});

		it("drops the storage cursor, it points below messages no longer held", function () {
			const channel = chan([msg(1)], {storageHistoryCursor: {time: 500, rowId: 1}});

			applyReconnectHistory(channel, sent("reset", [msg(200)]));

			expect(channel.storageHistoryCursor).to.equal(undefined);
		});

		it("works out again whether older history is there", function () {
			const channel = chan([msg(1)]);

			applyReconnectHistory(channel, sent("reset", [msg(200)], {totalMessages: 300}));
			expect(channel.moreHistoryAvailable).to.equal(true);

			applyReconnectHistory(channel, sent("reset", [msg(200)], {historyLoaded: false}));
			expect(channel.moreHistoryAvailable).to.equal(true);

			applyReconnectHistory(channel, sent("reset", [msg(200)]));
			expect(channel.moreHistoryAvailable).to.equal(false);
		});

		it("leaves a history slice on screen and gets the present from storage later", function () {
			const channel = chan([msg(1), msg(2)], {
				historySlice: {
					hasNewer: false,
					loadingNewer: false,
					live: [msg(50)],
					liveDropped: false,
				},
			});

			applyReconnectHistory(channel, sent("reset", [msg(200)]));

			expect(ids(channel.messages)).to.deep.equal([1, 2]);
			expect(channel.historySlice).to.deep.include({
				hasNewer: true,
				live: [],
				liveDropped: true,
			});
		});
	});
});

describe("newestMessageId", function () {
	const network = (channels: ClientChan[]) => ({channels}) as ClientNetwork;

	it("is -1 when no messages are held", function () {
		expect(newestMessageId([])).to.equal(-1);
		expect(newestMessageId([network([chan([])])])).to.equal(-1);
	});

	it("is the highest id held, not that of the last message", function () {
		// 30 was played back by a bouncer and sits before 12 by time
		const channel = chan([msg(10), msg(30, 11000), msg(12)]);

		expect(newestMessageId([network([channel]), network([chan([msg(20)])])])).to.equal(30);
	});

	it("counts messages kept aside by a history slice", function () {
		const channel = chan([msg(1)], {
			historySlice: {
				hasNewer: true,
				loadingNewer: false,
				live: [msg(40)],
				liveDropped: false,
			},
		});

		expect(newestMessageId([network([channel])])).to.equal(40);
	});
});

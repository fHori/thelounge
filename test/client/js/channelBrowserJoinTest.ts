import {expect} from "chai";
import sinon from "sinon";
import {effectScope} from "vue";
import socket from "../../../client/js/socket";
import {store} from "../../../client/js/store";
import {router} from "../../../client/js/router";
import {pendingJoinMs, usePendingJoins} from "../../../client/js/pendingJoins";
import {MessageType, type SharedMsg} from "../../../shared/types/msg";
import type {ClientNetwork} from "../../../client/js/types";
import {useFakeTimers} from "../../fixtures/fakeTimers";

describe("channel browser pending joins", function () {
	let clock: sinon.SinonFakeTimers;

	beforeEach(function () {
		clock = useFakeTimers();
	});

	afterEach(function () {
		clock.restore();
		store.commit("networks", []);
	});

	it("drops a join that gets no reply after a while", function () {
		const pending = usePendingJoins();
		pending.add("net", "#Chan");
		expect(pending.has("net", "#chan")).to.equal(true);

		clock.tick(pendingJoinMs - 1);
		expect(pending.has("net", "#chan")).to.equal(true);

		clock.tick(1);
		expect(pending.has("net", "#chan")).to.equal(false);
	});

	it("starts the wait over when the same channel is joined again", function () {
		const pending = usePendingJoins();
		pending.add("net", "#chan");
		clock.tick(pendingJoinMs - 1000);
		pending.add("net", "#chan");
		clock.tick(1000);
		expect(pending.has("net", "#chan")).to.equal(true);
	});

	it("keeps networks apart and clears everything at once", function () {
		const pending = usePendingJoins();
		pending.add("a", "#chan");
		pending.add("b", "#chan");
		pending.done("a", "#CHAN");
		expect(pending.has("a", "#chan")).to.equal(false);
		expect(pending.has("b", "#chan")).to.equal(true);

		pending.clear();
		expect(pending.has("b", "#chan")).to.equal(false);
	});

	it("drops a join the server refuses", function () {
		store.commit("networks", [
			{uuid: "net", channels: [{id: 1, name: "Lobby"}]} as unknown as ClientNetwork,
		]);
		const pending = usePendingJoins();
		pending.add("net", "#secret");
		pending.add("net", "#other");

		const error = (channel: string) =>
			({type: MessageType.ERROR, error: "invite_only_channel", channel}) as SharedMsg;

		// Some other message naming the channel changes nothing
		pending.onMsg({chan: 1, msg: {type: MessageType.MESSAGE, channel: "#secret"} as SharedMsg});
		expect(pending.has("net", "#secret")).to.equal(true);

		pending.onMsg({chan: 1, msg: error("#Secret")});
		expect(pending.has("net", "#secret")).to.equal(false);
		expect(pending.has("net", "#other")).to.equal(true);
	});

	it("stops listening when the window closes", function () {
		const testSocket = socket as unknown as {on: unknown; off: unknown};
		const {on, off} = testSocket;
		const onSpy = sinon.spy();
		const offSpy = sinon.spy();
		testSocket.on = onSpy;
		testSocket.off = offSpy;

		try {
			const scope = effectScope();
			const pending = scope.run(() => usePendingJoins())!;
			pending.add("net", "#chan");
			expect(onSpy.calledWith("msg")).to.equal(true);

			scope.stop();
			expect(offSpy.calledWith("msg", onSpy.firstCall.args[1])).to.equal(true);
			expect(pending.has("net", "#chan")).to.equal(false);
		} finally {
			testSocket.on = on;
			testSocket.off = off;
		}
	});
});

describe("Discover route", function () {
	beforeAll(async function () {
		store.commit("appLoaded");
		await router.push({name: "Connect"});
	});

	afterEach(async function () {
		store.state.settings.discoverChannels = false;
		await router.push({name: "Connect"});
	});

	it("is refused with Discover turned off", async function () {
		store.state.settings.discoverChannels = false;
		await router.push("/discover");
		expect(router.currentRoute.value.name).to.equal("Connect");
	});

	it("opens with Discover turned on", async function () {
		store.state.settings.discoverChannels = true;
		await router.push("/discover");
		expect(router.currentRoute.value.name).to.equal("Discover");
	});
});

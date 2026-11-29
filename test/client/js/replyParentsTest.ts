import {expect} from "chai";
import sinon from "sinon";
import {reactive} from "vue";
import socket from "../../../client/js/socket";
import {askForParent, forgetParents, msgidsOf} from "../../../client/js/replyParents";
import type {ClientChan} from "../../../client/js/types";

describe("reply parents", function () {
	const testSocket = socket as unknown as {emit: unknown};
	const stubEmit = testSocket.emit;

	afterEach(function () {
		testSocket.emit = stubEmit;
		forgetParents();
	});

	it("keeps one set of a channel's msgids, up to date", function () {
		const channel = reactive({id: 1, messages: [{msgid: "a"}, {}]}) as unknown as ClientChan;

		const first = msgidsOf(channel);
		expect([...first]).to.deep.equal(["a"]);
		// Shared by every reply of the channel until a message comes
		expect(msgidsOf(channel)).to.equal(first);

		channel.messages.push({msgid: "b"} as ClientChan["messages"][number]);
		expect([...msgidsOf(channel)]).to.deep.equal(["a", "b"]);
	});

	it("asks the server for a parent once", function () {
		const emit = sinon.spy();
		testSocket.emit = emit;

		askForParent(1, "parent");
		askForParent(1, "parent");
		askForParent(2, "parent");

		expect(emit.args).to.deep.equal([
			["msg:parent", {target: 1, msgid: "parent"}],
			["msg:parent", {target: 2, msgid: "parent"}],
		]);

		// After a reconnect it asks again
		forgetParents();
		askForParent(1, "parent");
		expect(emit.callCount).to.equal(3);
	});
});

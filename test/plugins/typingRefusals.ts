import {expect} from "chai";

import TypingRefusals from "../../server/plugins/typingRefusals.js";

function setup() {
	let now = 1000000;
	const refusals = new TypingRefusals(() => now);

	function advance(ms: number) {
		now += ms;
	}

	return {refusals, advance};
}

describe("TypingRefusals", function () {
	it("shows a No such nick that no typing notice was sent for", function () {
		const {refusals} = setup();

		expect(refusals.takeNoSuchNick("SeedServ")).to.equal(false);
		expect(refusals.canSend("SeedServ")).to.equal(true);
	});

	it("hides the reply to a typing notice and stops typing to that nick", function () {
		const {refusals} = setup();

		refusals.noteSent("SeedServ");

		expect(refusals.takeNoSuchNick("seedserv")).to.equal(true);
		expect(refusals.canSend("SEEDSERV")).to.equal(false);
		expect(refusals.canSend("Alice")).to.equal(true);
	});

	it("hides one error per typing notice, so a message's own error still shows", function () {
		const {refusals} = setup();

		refusals.noteSent("Gone");
		refusals.noteSent("Gone");

		expect(refusals.takeNoSuchNick("Gone")).to.equal(true);
		expect(refusals.takeNoSuchNick("Gone")).to.equal(true);
		expect(refusals.takeNoSuchNick("Gone")).to.equal(false);
	});

	it("does not take an error long after the typing notice as its reply", function () {
		const {refusals, advance} = setup();

		refusals.noteSent("Alice");
		advance(6000);

		expect(refusals.takeNoSuchNick("Alice")).to.equal(false);
		expect(refusals.canSend("Alice")).to.equal(true);
	});

	it("forgets everything on reset", function () {
		const {refusals} = setup();

		refusals.noteSent("SeedServ");
		refusals.takeNoSuchNick("SeedServ");
		refusals.noteSent("Other");
		refusals.reset();

		expect(refusals.canSend("SeedServ")).to.equal(true);
		expect(refusals.takeNoSuchNick("Other")).to.equal(false);
	});
});

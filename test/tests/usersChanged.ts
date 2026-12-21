import {expect} from "chai";
import type sinon from "sinon";
import Client from "../../server/client.js";
import Chan from "../../server/models/chan.js";
import type Network from "../../server/models/network.js";
import {useFakeTimers} from "../fixtures/fakeTimers.js";

// usersChanged() needs only emit() and its own bookkeeping, so it runs on a
// stand-in instead of a full Client
function fakeClient() {
	const emitted: unknown[] = [];
	const proto = Client.prototype as unknown as Record<string, unknown>;
	const fake = {
		emit: (_event: string, data: unknown) => emitted.push(data),
		usersNotices: new Map(),
		holdUsersNotices: proto.holdUsersNotices,
		usersChanged: proto.usersChanged,
		names: proto.names,
	} as unknown as Client;
	return {client: fake, emitted};
}

describe("User list change notices", function () {
	let clock: sinon.SinonFakeTimers;

	beforeEach(function () {
		clock = useFakeTimers();
	});

	afterEach(function () {
		clock.restore();
	});

	it("announces the first change straight away", function () {
		const {client, emitted} = fakeClient();
		client.usersChanged(new Chan({id: 1}));

		expect(emitted).to.deep.equal([{chan: 1}]);
	});

	it("sends a burst of changes as one more notice after the interval", function () {
		const {client, emitted} = fakeClient();
		const chan = new Chan({id: 1});

		for (let i = 0; i < 1000; i++) {
			client.usersChanged(chan);
		}

		expect(emitted).to.have.length(1);
		clock.tick(500);
		expect(emitted).to.have.length(2);

		// Nothing changed since: no further notice
		clock.tick(5000);
		expect(emitted).to.have.length(2);
	});

	it("announces again straight away once a quiet interval has passed", function () {
		const {client, emitted} = fakeClient();
		const chan = new Chan({id: 1});

		client.usersChanged(chan);
		clock.tick(500);
		client.usersChanged(chan);

		expect(emitted).to.have.length(2);
	});

	it("drops a held notice once the list was sent after the change", function () {
		const {client, emitted} = fakeClient();
		const groups = [{name: "User", position: 1, users: ["bob"]}];
		const chan = new Chan({id: 1, groups});
		client.find = () => ({network: {} as Network, chan});

		client.usersChanged(chan);
		client.usersChanged(chan);
		client.names({target: 1});
		expect(emitted).to.deep.equal([{chan: 1}, {id: 1, users: [], groups}]);

		clock.tick(500);
		expect(emitted).to.have.length(2);
	});

	it("still announces a change made after the list was sent", function () {
		const {client, emitted} = fakeClient();
		const chan = new Chan({id: 1});
		client.find = () => ({network: {} as Network, chan});

		client.usersChanged(chan);
		client.names({target: 1});
		client.usersChanged(chan);

		clock.tick(500);
		expect(emitted[2]).to.deep.equal({chan: 1});
	});

	it("keeps channels apart", function () {
		const {client, emitted} = fakeClient();

		client.usersChanged(new Chan({id: 1}));
		client.usersChanged(new Chan({id: 2}));

		expect(emitted).to.deep.equal([{chan: 1}, {chan: 2}]);
	});
});

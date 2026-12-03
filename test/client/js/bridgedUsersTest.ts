import {expect} from "chai";
import {addBridgedUser} from "../../../client/js/helpers/bridgedUsers.js";
import type {ClientChan, ClientUser} from "../../../client/js/types.js";

const user = (nick: string) =>
	({nick, modes: [], away: "", lastMessage: 0}) as unknown as ClientUser;

function chan(nicks: string[], extra: Partial<ClientChan> = {}) {
	return {
		id: 1,
		name: "#bridge",
		type: "channel",
		state: 1,
		users: nicks.map(user),
		...extra,
	} as ClientChan;
}

describe("addBridgedUser", function () {
	it("adds a bridged nick once, whatever its case", function () {
		const channel = chan(["alice", "bot"]);
		addBridgedUser(channel, "Carol");
		addBridgedUser(channel, "carol");
		addBridgedUser(channel, "ALICE");

		expect(channel.users.map((u) => u.nick)).to.deep.equal(["alice", "bot", "Carol"]);
	});

	it("follows the user list when it is replaced or someone leaves", function () {
		const channel = chan(["alice"]);
		addBridgedUser(channel, "dave");

		// A names update brings a new list without the bridged nick
		channel.users = [user("alice"), user("erin")];
		addBridgedUser(channel, "dave");
		addBridgedUser(channel, "erin");
		expect(channel.users.map((u) => u.nick)).to.deep.equal(["alice", "erin", "dave"]);

		// dave parts
		channel.users.splice(2, 1);
		addBridgedUser(channel, "dave");
		expect(channel.users.map((u) => u.nick)).to.deep.equal(["alice", "erin", "dave"]);
	});

	it("leaves channels it wasn't said in, parted channels and DMs alone", function () {
		const parted = chan([], {state: 0});
		const query = chan([], {type: "query"} as Partial<ClientChan>);
		addBridgedUser(parted, "carol");
		addBridgedUser(query, "carol");
		addBridgedUser(undefined, "carol");

		expect(parted.users).to.deep.equal([]);
		expect(query.users).to.deep.equal([]);
	});
});

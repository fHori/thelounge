import {expect} from "chai";
import groupUsers, {NO_GROUP} from "../../../../client/js/helpers/groupUsers.js";

const self = (nick: string) => nick;

describe("groupUsers helper", function () {
	const groups = [
		{name: "Sysop", position: 5, users: ["Alice"]},
		{name: "User", position: 1, users: ["bob", "gone"]},
	];

	it("sorts users into their groups, whatever the case of the nick", function () {
		expect({...groupUsers(groups, ["alice", "Bob"], self)}).to.deep.equal({
			Sysop: ["alice"],
			User: ["Bob"],
		});
	});

	it("lists users without a group last", function () {
		const result = groupUsers(groups, ["guest", "alice", "bob"], self);

		expect(Object.keys(result)).to.deep.equal(["Sysop", "User", NO_GROUP]);
		expect(result[NO_GROUP]).to.deep.equal(["guest"]);
	});

	it("shares the heading with a group of that name from the server", function () {
		const named = [{name: NO_GROUP, position: 1, users: ["bob"]}];

		expect({...groupUsers(named, ["bob", "guest"], self)}).to.deep.equal({
			[NO_GROUP]: ["bob", "guest"],
		});
	});
});

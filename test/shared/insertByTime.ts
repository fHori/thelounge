import {expect} from "chai";
import {insertByTime} from "../../shared/insertByTime.js";

type M = {name: string; time: number; localTime?: boolean};

const names = (list: M[]) => list.map((m) => m.name);

describe("insertByTime", function () {
	it("appends messages that are not older than the newest", function () {
		const list: M[] = [{name: "a", time: 1}];
		expect(insertByTime(list, {name: "b", time: 2})).to.equal(1);
		expect(insertByTime(list, {name: "c", time: 2})).to.equal(2);
		expect(names(list)).to.deep.equal(["a", "b", "c"]);
	});

	it("places an older tagged message by its time, after equal times", function () {
		const list: M[] = [
			{name: "a", time: 1},
			{name: "b", time: 3},
			{name: "join", time: 5},
		];
		expect(insertByTime(list, {name: "replay1", time: 3})).to.equal(2);
		expect(insertByTime(list, {name: "replay2", time: 4})).to.equal(3);
		expect(insertByTime(list, {name: "first", time: 0})).to.equal(0);
		expect(names(list)).to.deep.equal(["first", "a", "b", "replay1", "replay2", "join"]);
	});

	it("always appends messages stamped with this server's clock", function () {
		const list: M[] = [{name: "tagged", time: 10}];
		expect(insertByTime(list, {name: "local", time: 9, localTime: true})).to.equal(1);
		expect(names(list)).to.deep.equal(["tagged", "local"]);
	});

	it("accepts Date and string times", function () {
		const list = [{time: new Date(2000)}, {time: "1970-01-01T00:00:03.000Z"}];
		expect(insertByTime(list, {time: new Date(2500)})).to.equal(1);
	});
});

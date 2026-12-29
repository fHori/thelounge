import {expect} from "chai";
import {
	isPackageStorageKey,
	packageStorageLimits,
	setPackageStorage,
} from "../../shared/packageStorage.js";

describe("package storage", function () {
	it("accepts short keys of letters, digits and . : _ -", function () {
		expect(isPackageStorageKey("icon:b1a2-c3")).to.equal(true);
		expect(isPackageStorageKey("")).to.equal(false);
		expect(isPackageStorageKey("a b")).to.equal(false);
		expect(isPackageStorageKey("x".repeat(packageStorageLimits.keyLength + 1))).to.equal(false);
		expect(isPackageStorageKey(5)).to.equal(false);
	});

	it("sets and removes values without changing the old store", function () {
		const store = {a: 1};
		expect(setPackageStorage(store, "b", {c: [1, "2"]})).to.deep.equal({
			a: 1,
			b: {c: [1, "2"]},
		});
		expect(setPackageStorage(store, "a", null)).to.deep.equal({});
		expect(store).to.deep.equal({a: 1});
		expect(setPackageStorage(undefined, "a", false)).to.deep.equal({a: false});
	});

	it("keeps only plain data", function () {
		expect(setPackageStorage({}, "d", {when: new Date(0), fn() {}})).to.deep.equal({
			d: {when: "1970-01-01T00:00:00.000Z"},
		});

		const loop: Record<string, unknown> = {};
		loop.self = loop;
		expect(setPackageStorage({}, "loop", loop)).to.equal(null);
	});

	it("refuses values and stores over the limits", function () {
		expect(setPackageStorage({}, "big", "x".repeat(packageStorageLimits.value))).to.equal(null);

		const full = Object.fromEntries(
			Array.from({length: packageStorageLimits.keys}, (_, i) => [`k${i}`, i])
		);
		expect(setPackageStorage(full, "one-more", 1)).to.equal(null);
		expect(setPackageStorage(full, "k0", 2)).to.not.equal(null);

		const half = "x".repeat(packageStorageLimits.value - 10);
		const three = {v0: half, v1: half, v2: half};
		expect(setPackageStorage(three, "v3", half)).to.not.equal(null);
		expect(setPackageStorage({...three, v3: half}, "v4", half)).to.equal(null);
	});
});

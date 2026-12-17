import {expect} from "chai";
import {
	applyReaction,
	hasReacted,
	isValidReaction,
	MAX_REACTION_LENGTH,
	MAX_REACTIONS_PER_MESSAGE,
	MAX_REACTORS,
	parseReactionTags,
} from "../../shared/reactions.js";

describe("reactions", function () {
	describe("isValidReaction", function () {
		it("takes emoji, joined sequences and short text", function () {
			for (const reaction of ["👍", "👍🏽", "👨‍👩‍👧", "🇯🇵", "1️⃣", "+1", "lol"]) {
				expect(isValidReaction(reaction), reaction).to.equal(true);
			}
		});

		it("refuses empty, blank, control characters and long text", function () {
			for (const reaction of [
				"",
				" ",
				"a b",
				"\t",
				"👍\n",
				"\x02bold",
				"\x00",
				"x".repeat(MAX_REACTION_LENGTH + 1),
			]) {
				expect(isValidReaction(reaction), JSON.stringify(reaction)).to.equal(false);
			}

			expect(isValidReaction(undefined)).to.equal(false);
			expect(isValidReaction(5)).to.equal(false);
		});
	});

	describe("parseReactionTags", function () {
		it("reads a reaction and the msgid it is for", function () {
			expect(parseReactionTags({"+reply": "abc", "+draft/react": "👍"})).to.deep.equal({
				msgid: "abc",
				reaction: "👍",
				remove: false,
			});
		});

		it("reads a removed reaction", function () {
			expect(parseReactionTags({"+reply": "abc", "+draft/unreact": "👍"})).to.deep.equal({
				msgid: "abc",
				reaction: "👍",
				remove: true,
			});
		});

		it("takes the reply tag's draft name", function () {
			expect(
				parseReactionTags({"+draft/reply": "abc", "+draft/react": "🎉"})?.msgid
			).to.equal("abc");
		});

		it("needs both a msgid and a valid reaction", function () {
			expect(parseReactionTags(undefined)).to.equal(null);
			expect(parseReactionTags({"+draft/react": "👍"})).to.equal(null);
			expect(parseReactionTags({"+reply": "abc"})).to.equal(null);
			expect(parseReactionTags({"+reply": "abc", "+draft/react": ""})).to.equal(null);
			expect(parseReactionTags({"+reply": "abc", "+draft/react": "a\x01"})).to.equal(null);
			expect(parseReactionTags({"+reply": "", "+draft/react": "👍"})).to.equal(null);
		});
	});

	describe("applyReaction", function () {
		it("adds and removes a nick, without changing what it is given", function () {
			const start = {"👍": ["alice"]};
			const added = applyReaction(start, "👍", "bob", false);
			expect(added).to.deep.equal({"👍": ["alice", "bob"]});
			expect(start).to.deep.equal({"👍": ["alice"]});

			const removed = applyReaction(added!, "👍", "alice", true);
			expect(removed).to.deep.equal({"👍": ["bob"]});

			// The last one takes the reaction with it
			expect(applyReaction(removed!, "👍", "bob", true)).to.deep.equal({});
		});

		it("changes nothing for a repeat or a reaction that isn't there", function () {
			expect(applyReaction({"👍": ["alice"]}, "👍", "Alice", false)).to.equal(null);
			expect(applyReaction({"👍": ["alice"]}, "👍", "bob", true)).to.equal(null);
			expect(applyReaction(undefined, "👍", "bob", true)).to.equal(null);
		});

		it("removes a reaction whatever the nick's case", function () {
			expect(applyReaction({"👍": ["Alice"]}, "👍", "alice", true)).to.deep.equal({});
		});

		it("caps different reactions per message", function () {
			const full = Object.fromEntries(
				Array.from({length: MAX_REACTIONS_PER_MESSAGE}, (_, i) => [`r${i}`, ["alice"]])
			);

			expect(applyReaction(full, "new", "bob", false)).to.equal(null);
			// One already there still takes more people
			expect(applyReaction(full, "r0", "bob", false)?.r0).to.deep.equal(["alice", "bob"]);
		});

		it("caps the people per reaction", function () {
			const nicks = Array.from({length: MAX_REACTORS}, (_, i) => `n${i}`);
			expect(applyReaction({"👍": nicks}, "👍", "one-more", false)).to.equal(null);
		});
	});

	it("hasReacted matches nicks without case", function () {
		expect(hasReacted({"👍": ["Alice"]}, "👍", "alice")).to.equal(true);
		expect(hasReacted({"👍": ["Alice"]}, "🎉", "alice")).to.equal(false);
		expect(hasReacted(undefined, "👍", "alice")).to.equal(false);
	});
});

// IRCv3 reactions: a TAGMSG with +draft/react (or +draft/unreact) and the
// msgid of the message reacted to in +reply.
// https://ircv3.net/specs/client-tags/react

// Who reacted with what, by reaction: {"👍": ["alice", "bob"]}
export type Reactions = Record<string, string[]>;

// A reaction is usually one emoji, which can take a dozen UTF-16 units
// (flags, skin tones, joined sequences). Text reactions are allowed too.
export const MAX_REACTION_LENGTH = 32;
// Different reactions on one message
export const MAX_REACTIONS_PER_MESSAGE = 20;
// People shown per reaction
export const MAX_REACTORS = 100;

// Control characters (Cc), and any whitespace: a reaction is one token
const disallowed = /[\p{Cc}\s]/u;

export function isValidReaction(value: unknown): value is string {
	return (
		typeof value === "string" &&
		value.length > 0 &&
		value.length <= MAX_REACTION_LENGTH &&
		!disallowed.test(value)
	);
}

export type ReactionTag = {
	msgid: string;
	reaction: string;
	remove: boolean;
};

/**
 * The reaction a TAGMSG carries, or null when it carries none or an invalid one.
 * +draft/reply is the reply tag's name from before it was ratified.
 */
export function parseReactionTags(tags: Record<string, string | undefined> | undefined) {
	if (!tags) {
		return null;
	}

	const msgid = tags["+reply"] || tags["+draft/reply"];
	const react = tags["+draft/react"];
	const unreact = tags["+draft/unreact"];
	const reaction = react ?? unreact;

	if (!msgid || reaction === undefined || !isValidReaction(reaction)) {
		return null;
	}

	return {msgid, reaction, remove: react === undefined} satisfies ReactionTag;
}

const sameNick = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function hasReacted(reactions: Reactions | undefined, reaction: string, nick: string) {
	return !!reactions?.[reaction]?.some((n) => sameNick(n, nick));
}

/**
 * The reactions with `nick`'s reaction added or removed, or null when that
 * changes nothing (already there, not there, or over a limit). Never changes
 * the object it is given.
 */
export function applyReaction(
	reactions: Reactions | undefined,
	reaction: string,
	nick: string,
	remove: boolean
): Reactions | null {
	const current = reactions ?? {};
	const nicks = current[reaction] ?? [];
	const reacted = nicks.some((n) => sameNick(n, nick));

	if (remove) {
		if (!reacted) {
			return null;
		}

		const left = nicks.filter((n) => !sameNick(n, nick));
		const next = {...current};

		if (left.length) {
			next[reaction] = left;
		} else {
			delete next[reaction];
		}

		return next;
	}

	if (reacted || nicks.length >= MAX_REACTORS) {
		return null;
	}

	if (!(reaction in current) && Object.keys(current).length >= MAX_REACTIONS_PER_MESSAGE) {
		return null;
	}

	return {...current, [reaction]: [...nicks, nick]};
}

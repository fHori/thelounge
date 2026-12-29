import type {UserGroup} from "../../../shared/types/chan";

// Heading of the users the server put in no group
export const NO_GROUP = "No group";

/**
 * Sorts users into the groups the server sent (SPGROUPS / SPJOIN). Those in
 * none of them go last, under NO_GROUP, so nobody in the channel is left out.
 * Nicks compare case-insensitively, as on IRC.
 */
export default function groupUsers<T>(
	groups: UserGroup[],
	users: T[],
	nickOf: (user: T) => string
): Record<string, T[]> {
	// No prototype, so a group called e.g. "__proto__" is just a key
	const result = Object.create(null) as Record<string, T[]>;
	const withNick = users.map((user) => ({user, nick: nickOf(user).toLowerCase()}));
	const grouped = new Set<string>();

	for (const group of groups) {
		// Members as a set: with thousands of users, searching each group's
		// array for every user took millions of comparisons
		const members = new Set(group.users.map((nick) => nick.toLowerCase()));
		const list = (result[group.name] ??= []);

		for (const {user, nick} of withNick) {
			if (members.has(nick)) {
				list.push(user);
				grouped.add(nick);
			}
		}
	}

	const rest = withNick.filter(({nick}) => !grouped.has(nick)).map(({user}) => user);

	if (rest.length > 0) {
		(result[NO_GROUP] ??= []).push(...rest);
	}

	return result;
}

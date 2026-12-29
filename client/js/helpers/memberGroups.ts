const rankLabels: Record<string, string> = {
	"~": "Owners",
	"&": "Admins",
	"@": "Operators",
	"%": "Half-operators",
	"+": "Voiced",
};

const order = [...Object.values(rankLabels), "Members"];

/** A channel's users by their highest rank, highest first, each group by name. */
export function groupByRank<T extends {nick: string; modes: string[]}>(users: readonly T[]) {
	const groups = new Map<string, T[]>();

	for (const user of users) {
		const label = rankLabels[user.modes[0] || ""] || "Members";
		const group = groups.get(label);

		if (group) {
			group.push(user);
		} else {
			groups.set(label, [user]);
		}
	}

	// Much faster than localeCompare with options on channels with thousands
	const collator = new Intl.Collator(undefined, {sensitivity: "base"});

	return order
		.filter((label) => groups.has(label))
		.map((label) => ({
			label,
			users: groups.get(label)!.sort((a, b) => collator.compare(a.nick, b.nick)),
		}));
}

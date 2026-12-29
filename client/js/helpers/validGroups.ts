import type {UserGroup} from "../../../shared/types/chan";

// The server already validates groups; skip anything malformed regardless so
// the user list and context menu never trip over it
export default function validGroups(groups: UserGroup[]): UserGroup[] {
	return groups.filter(
		(g) =>
			g &&
			typeof g.name === "string" &&
			typeof g.position === "number" &&
			Array.isArray(g.users) &&
			g.users.every((u) => typeof u === "string")
	);
}

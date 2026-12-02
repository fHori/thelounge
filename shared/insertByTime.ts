type Timed = {time: Date | string | number; localTime?: boolean};

/**
 * Adds a live message to a channel's list, which is in time order.
 *
 * A message with a `time` tag from the IRC server that is older than the
 * newest one, such as what a bouncer replays after a reconnect, goes where
 * its time puts it rather than at the end. Messages stamped with this
 * server's clock always go at the end: next to tagged ones, a small clock
 * difference would reorder them for no reason.
 *
 * Returns the index the message was put at.
 */
export function insertByTime<T extends Timed>(list: T[], msg: T): number {
	const time = new Date(msg.time).getTime();
	let i = list.length;

	if (!msg.localTime) {
		// Equal times keep arrival order
		while (i > 0 && new Date(list[i - 1].time).getTime() > time) {
			i--;
		}
	}

	if (i === list.length) {
		list.push(msg);
	} else {
		list.splice(i, 0, msg);
	}

	return i;
}

// How long after a typing notice a "No such nick" is taken as its reply
const replyWindowMs = 5000;

/**
 * Some servers refuse typing notices (TAGMSG) to a nick that still takes
 * messages, such as a service bot, and answer each one with "No such nick".
 * That error does not say which command it answers, so the ones that come
 * soon after a typing notice to the same nick are taken as its replies: they
 * are hidden, and no more typing notices go to that nick on this connection.
 *
 * One error is hidden per typing notice sent, so a message to a nick that
 * really is gone still gets its own error shown.
 */
export default class TypingRefusals {
	// When typing notices went to each nick, oldest first
	private sent = new Map<string, number[]>();
	private refused = new Set<string>();

	constructor(private now = () => Date.now()) {}

	canSend(nick: string) {
		return !this.refused.has(nick.toLowerCase());
	}

	noteSent(nick: string) {
		const key = nick.toLowerCase();
		const times = this.recent(key);
		times.push(this.now());
		this.sent.set(key, times);
	}

	/**
	 * Takes a "No such nick" error for a nick. Returns true if it answered a
	 * typing notice, in which case it must not be shown.
	 */
	takeNoSuchNick(nick: string) {
		const key = nick.toLowerCase();
		const times = this.recent(key);

		if (times.length === 0) {
			this.sent.delete(key);
			return false;
		}

		times.shift();

		if (times.length === 0) {
			this.sent.delete(key);
		} else {
			this.sent.set(key, times);
		}

		this.refused.add(key);
		return true;
	}

	reset() {
		this.sent.clear();
		this.refused.clear();
	}

	private recent(key: string) {
		const cutoff = this.now() - replyWindowMs;
		return (this.sent.get(key) ?? []).filter((time) => time >= cutoff);
	}
}

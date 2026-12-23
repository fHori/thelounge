import type {Client as IRCClient} from "irc-framework";
import log from "../log.js";

// Errors logged per connection attempt: a server can cause one with every line
const maxLogged = 5;

type Connection = {
	emit: (...args: unknown[]) => unknown;
	addReadBuffer: (line: string) => void;
	connect: (...args: unknown[]) => void;
};

/**
 * Keeps an error on one IRC connection from ending the process for every user.
 * Everything a server sends is handled inside these three methods, as is a
 * connection attempt with settings Node refuses. A line that can't be handled
 * is logged and skipped.
 */
export function containIrcErrors(
	irc: IRCClient,
	name: string,
	onConnectError?: (error: Error) => void
) {
	const connection = (irc as unknown as {connection?: Connection}).connection;

	if (!connection) {
		return;
	}

	let logged = 0;

	const report = (what: string, error: unknown) => {
		if (logged >= maxLogged) {
			return;
		}

		logged++;
		const detail = error instanceof Error ? error.stack || error.message : String(error);
		log.error(`${what} on ${name} failed: ${detail}`);

		if (logged === maxLogged) {
			log.error(`Not logging further errors on ${name} until it connects again`);
		}
	};

	const {emit, addReadBuffer, connect} = connection;

	connection.emit = function (...args) {
		try {
			return emit.apply(this, args);
		} catch (error) {
			report(`IRC event "${String(args[0])}"`, error);
			return true;
		}
	};

	connection.addReadBuffer = function (line) {
		try {
			addReadBuffer.call(this, line);
		} catch (error) {
			report("Reading a line", error);
		}
	};

	connection.connect = function (...args) {
		logged = 0;

		try {
			connect.apply(this, args);
		} catch (error) {
			report("Connecting", error);
			onConnectError?.(error instanceof Error ? error : new Error(String(error)));
		}
	};
}

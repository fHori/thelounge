"use strict";

const Helpers = require("../../helpers");
const ScramSha256 = require("../../sasl/scram");

const _ = {
	intersection: require("lodash/intersection"),
	difference: require("lodash/difference"),
	each: require("lodash/each"),
	uniq: require("lodash/uniq"),
};

const handlers = {
	RPL_WELCOME(command, handler) {
		const nick = command.params[0];

		// Get the server name so we know which messages are by the server in future
		handler.network.server = command.prefix;

		handler.network.cap.negotiating = false;

		// We can't use the time given here as ZNC actually replays the time when it first connects
		// to an IRC server, not now(). Send a PING so that we can get a reliable time from PONG
		if (handler.network.cap.isEnabled("server-time")) {
			// Ping to try get a server-time in its response as soon as possible
			handler.connection.write("PING " + Date.now());
		}

		handler.emit("registered", {
			nick: nick,
			tags: command.tags,
		});
	},

	RPL_YOURHOST(command, handler) {
		// Your host is ircd.network.org, running version InspIRCd-2.0
		const param = command.params[1] || "";
		const m = param.match(/running version (.*)$/);

		if (!m) {
			handler.network.ircd = "";
		} else {
			handler.network.ircd = m[1];
		}
	},

	RPL_ISUPPORT(command, handler) {
		const options = command.params;
		let i;
		let option;
		let matches;
		let j;

		for (i = 1; i < options.length; i++) {
			option = Helpers.splitOnce(options[i], "=");
			option[0] = option[0].toUpperCase();

			// https://datatracker.ietf.org/doc/html/draft-brocklesby-irc-isupport-03
			// 2. Protocol outline [page 4]
			if (option[1]) {
				option[1] = option[1].replace(/\\x([0-9A-Fa-f]{2})/g, (match, hex) => {
					return String.fromCharCode(parseInt(hex, 16));
				});
			}

			handler.network.options[option[0]] =
				typeof option[1] !== "undefined" ? option[1] : true;

			if (option[0] === "PREFIX") {
				matches = /\(([^)]*)\)(.*)/.exec(option[1]);

				if (matches && matches.length === 3) {
					handler.network.options.PREFIX = [];

					for (j = 0; j < matches[2].length; j++) {
						handler.network.options.PREFIX.push({
							symbol: matches[2].charAt(j),
							mode: matches[1].charAt(j),
						});
					}
				} else if (option[1] === "") {
					handler.network.options.PREFIX = [];
				}
			} else if (option[0] === "CHANTYPES") {
				handler.network.options.CHANTYPES = handler.network.options.CHANTYPES.split("");
			} else if (option[0] === "STATUSMSG") {
				handler.network.options.STATUSMSG = handler.network.options.STATUSMSG.split("");
			} else if (option[0] === "CHANMODES") {
				handler.network.options.CHANMODES = option[1].split(",");
			} else if (option[0] === "CASEMAPPING") {
				handler.network.options.CASEMAPPING = option[1];
			} else if (option[0] === "CLIENTTAGDENY") {
				// https://ircv3.net/specs/extensions/message-tags#rpl_isupport-tokens
				handler.network.options.CLIENTTAGDENY = option[1].split(",").filter((f) => !!f);
			} else if (option[0] === "EXTBAN") {
				// https://ircv3.net/specs/extensions/account-extban
				const parts = option[1].split(",");
				handler.network.options.EXTBAN = {
					prefix: parts[0] || "",
					types: parts.slice(1).join("").split(""),
				};
			} else if (option[0] === "ACCOUNTEXTBAN") {
				// https://ircv3.net/specs/extensions/account-extban
				handler.network.options.ACCOUNTEXTBAN = option[1].split(",").filter((f) => !!f);
			} else if (option[0] === "NETWORK") {
				handler.network.name = option[1];
			} else if (option[0] === "NAMESX" && !handler.network.cap.isEnabled("multi-prefix")) {
				// Tell the server to send us all user modes in NAMES reply, not just
				// the highest one
				handler.connection.write("PROTOCTL NAMESX");
			}
		}

		handler.emit("server options", {
			options: handler.network.options,
			cap: handler.network.cap.enabled,
			tags: command.tags,
		});
	},

	CAP(command, handler) {
		let request_caps = [];
		const capability_values = Object.create(null);

		// TODO: capability modifiers
		// i.e. - for disable, ~ for requires ACK, = for sticky
		const capabilities = command.params[command.params.length - 1]
			.replace(/(?:^| )[-~=]/, "")
			.split(" ")
			.filter((cap) => !!cap)
			.map((cap) => {
				// CAPs in 3.2 may be in the form of CAP=VAL. So seperate those out
				const sep = cap.indexOf("=");

				if (sep === -1) {
					capability_values[cap] = "";

					if (command.params[1] === "LS" || command.params[1] === "NEW") {
						handler.network.cap.available.set(cap, "");
					}

					return cap;
				}

				const cap_name = cap.substr(0, sep);
				const cap_value = cap.substr(sep + 1);

				capability_values[cap_name] = cap_value;

				if (command.params[1] === "LS" || command.params[1] === "NEW") {
					handler.network.cap.available.set(cap_name, cap_value);
				}

				return cap_name;
			});

		// Which capabilities we want to enable
		let want = [
			"cap-notify",
			"batch",
			"multi-prefix",
			"message-tags",
			"draft/message-tags-0.2",
			"away-notify",
			"invite-notify",
			"account-notify",
			"account-tag",
			"server-time",
			"userhost-in-names",
			"extended-join",
			"znc.in/server-time-iso",
			"znc.in/server-time",
		];

		// Optional CAPs depending on settings
		const saslAuth = getSaslAuth(handler);

		if (saslAuth || handler.connection.options.sasl_mechanism === "EXTERNAL") {
			want.push("sasl");
		}

		if (handler.connection.options.enable_chghost) {
			want.push("chghost");
		}

		if (handler.connection.options.enable_setname) {
			want.push("setname");
		}

		if (handler.connection.options.enable_echomessage) {
			want.push("echo-message");
		}

		if (handler.connection.options.enable_standardreplies) {
			want.push("standard-replies");
		}

		if (handler.connection.options.enable_echomessage) {
			// labeled-response requires batch and is most
			// useful alongside echo-message for correlating sent messages
			want.push("labeled-response");
		}

		if (handler.connection.options.enable_multiline) {
			want.push("draft/multiline");
		}

		if (handler.connection.options.enable_extended_isupport) {
			want.push("draft/extended-isupport");
		}

		if (handler.connection.options.enable_pre_away) {
			want.push("draft/pre-away");
		}

		want = _.uniq(want.concat(handler.request_extra_caps));

		switch (command.params[1]) {
			case "LS":
				// Compute which of the available capabilities we want and request them
				request_caps = _.intersection(capabilities, want);

				if (request_caps.length > 0) {
					handler.network.cap.requested =
						handler.network.cap.requested.concat(request_caps);
				}

				// CAP 3.2 multline support. Only send our CAP requests on the last CAP LS
				// line which will not have * set for params[2]
				if (command.params[2] !== "*") {
					// The application may drop requests once the whole list is known
					const filter = handler.connection.options.cap_request_filter;

					if (typeof filter === "function") {
						const filtered = filter(
							handler.network.cap.requested.slice(),
							handler.network.cap.available
						);

						if (Array.isArray(filtered)) {
							handler.network.cap.requested = filtered;
						}
					}

					if (handler.network.cap.requested.length > 0) {
						handler.network.cap.negotiating = true;
						handler.connection.write(
							"CAP REQ :" + handler.network.cap.requested.join(" ")
						);
					} else {
						handler.network.cap.negotiating = true;
						endCapNegotiation(handler);
					}
				}

				break;
			case "ACK":
				if (capabilities.length > 0) {
					// Update list of enabled capabilities
					handler.network.cap.enabled = _.uniq(
						handler.network.cap.enabled.concat(capabilities)
					);

					// Update list of capabilities we would like to have but that aren't enabled
					handler.network.cap.requested = _.difference(
						handler.network.cap.requested,
						capabilities
					);
				}

				// Once ending (ISUPPORT, AWAY, ...) a late ACK must not restart SASL
				if (handler.network.cap.negotiating && !handler.network.cap.ending) {
					let authenticating = false;

					if (handler.network.cap.isEnabled("sasl")) {
						const options_mechanism = handler.connection.options.sasl_mechanism;
						const wanted_mechanism =
							typeof options_mechanism === "string"
								? options_mechanism.toUpperCase()
								: "PLAIN";

						const mechanisms = handler.network.cap.available.get("sasl");
						const valid_mechanisms = mechanisms.toUpperCase().split(",");

						if (
							!mechanisms || // SASL v3.1
							valid_mechanisms.includes(wanted_mechanism) // SASL v3.2
						) {
							handler.network.cap.sasl = {
								mechanism: wanted_mechanism,
								buffer: "",
								scram: null,
								clientFinalSent: false,
								verified: false,
							};
							handler.connection.write("AUTHENTICATE " + wanted_mechanism);
							authenticating = true;
						} else {
							// The client requested an SASL mechanism that is not supported by SASL v3.2
							// emit 'sasl failed' with reason 'unsupported_mechanism' and disconnect if requested
							handleSaslFail(handler, "unsupported_mechanism");
						}
					} else if (
						saslAuth ||
						handler.connection.options.sasl_mechanism === "EXTERNAL"
					) {
						// The client provided an account for SASL auth but the server did not offer the SASL cap
						// emit 'sasl failed' with reason 'capability_missing' and disconnect if requested
						handleSaslFail(handler, "capability_missing");
					}

					if (!authenticating && handler.network.cap.requested.length === 0) {
						// If all of our requested CAPs have been handled, end CAP negotiation
						endCapNegotiation(handler);
					}
				}

				break;
			case "NAK":
				if (capabilities.length > 0) {
					handler.network.cap.requested = _.difference(
						handler.network.cap.requested,
						capabilities
					);
				}

				// If all of our requested CAPs have been handled, end CAP negotiation
				if (handler.network.cap.negotiating && handler.network.cap.requested.length === 0) {
					endCapNegotiation(handler);
				}

				break;
			case "LIST":
				// should we do anything here?
				break;
			case "NEW":
				// Request any new CAPs that we want but haven't already enabled
				request_caps = [];

				for (let i = 0; i < capabilities.length; i++) {
					const cap = capabilities[i];

					if (
						want.indexOf(cap) > -1 &&
						request_caps.indexOf(cap) === -1 &&
						!handler.network.cap.isEnabled(cap)
					) {
						handler.network.cap.requested.push(cap);
						request_caps.push(cap);
					}
				}

				// Nothing we want among them: an empty CAP REQ is an error
				if (request_caps.length > 0) {
					handler.connection.write("CAP REQ :" + request_caps.join(" "));
				}

				break;
			case "DEL":
				// Update list of enabled capabilities
				handler.network.cap.enabled = _.difference(
					handler.network.cap.enabled,
					capabilities
				);

				for (const cap_name of capabilities) {
					handler.network.cap.available.delete(cap_name);
				}

				break;
		}

		handler.emit("cap " + command.params[1].toLowerCase(), {
			command: command.params[1],
			capabilities: capability_values, // for backward-compatibility
		});
	},

	AUTHENTICATE(command, handler) {
		const state = handler.network.cap.sasl;

		if (state && state.mechanism === "SCRAM-SHA-256") {
			handleScram(command, handler, state);
			return;
		}

		if (command.params[0] !== "+") {
			if (handler.network.cap.negotiating) {
				endCapNegotiation(handler);
			}

			return;
		}

		// Send blank authenticate for EXTERNAL mechanism
		if (handler.connection.options.sasl_mechanism === "EXTERNAL") {
			handler.connection.write("AUTHENTICATE +");
			return;
		}

		const saslAuth = getSaslAuth(handler);
		const auth_str = saslAuth.account + "\0" + saslAuth.account + "\0" + saslAuth.password;

		sendAuthenticate(handler, Buffer.from(auth_str, "utf8").toString("base64"));
	},

	RPL_LOGGEDIN(command, handler) {
		const mask = Helpers.parseMask(command.params[1]);

		// Check if we have a server-time
		const time = command.getServerTime();

		handler.emit("loggedin", {
			nick: command.params[0],
			ident: mask.user,
			hostname: mask.host,
			account: command.params[2],
			time: time,
			tags: command.tags,
		});

		handler.emit("account", {
			nick: command.params[0],
			ident: mask.user,
			hostname: mask.host,
			account: command.params[2],
			time: time,
			tags: command.tags,
		});
	},

	RPL_LOGGEDOUT(command, handler) {
		const mask = Helpers.parseMask(command.params[1]);

		// Check if we have a server-time
		const time = command.getServerTime();

		handler.emit("loggedout", {
			nick: command.params[0],
			ident: mask.user,
			hostname: mask.host,
			account: false,
			time: time,
			tags: command.tags,
		});

		handler.emit("account", {
			nick: command.params[0],
			ident: mask.user,
			hostname: mask.host,
			account: false,
			time: time,
			tags: command.tags,
		});
	},

	RPL_SASLLOGGEDIN(command, handler) {
		const state = handler.network.cap.sasl;

		// SCRAM authenticates the server too: success without its proof is a failure
		if (state && state.mechanism === "SCRAM-SHA-256" && !state.verified) {
			handleSaslFail(handler, "server_signature_missing", command);
		}

		if (handler.network.cap.negotiating) {
			endCapNegotiation(handler);
		}
	},

	ERR_NICKLOCKED(command, handler) {
		// SASL Authentication responded that the nick is locked
		// emit 'sasl failed' with reason 'nick_locked' and disconnect if requested
		handleSaslFail(handler, "nick_locked", command);

		if (handler.network.cap.negotiating) {
			endCapNegotiation(handler);
		}
	},

	ERR_SASLFAIL(command, handler) {
		// SASL Authentication responded with failure
		// emit 'sasl failed' with reason 'fail' and disconnect if requested
		handleSaslFail(handler, "fail", command);

		if (handler.network.cap.negotiating) {
			endCapNegotiation(handler);
		}
	},

	ERR_SASLTOOLONG(command, handler) {
		// SASL Authentication responded that the AUTHENTICATE command was too long
		// this should never happen as the library handles splitting
		// emit 'sasl failed' with reason 'too_long' and disconnect if requested
		handleSaslFail(handler, "too_long", command);

		if (handler.network.cap.negotiating) {
			endCapNegotiation(handler);
		}
	},

	ERR_SASLABORTED(command, handler) {
		if (handler.network.cap.negotiating) {
			endCapNegotiation(handler);
		}
	},

	ERR_SASLALREADYAUTHED(command, handler) {
		// noop
	},
};

// https://ircv3.net/specs/extensions/sasl-3.1#the-authenticate-command
const AUTHENTICATE_CHUNK = 400;

/**
 * Sends a base64 SASL payload in 400-byte AUTHENTICATE lines, ending with
 * "AUTHENTICATE +" when the last line was a full 400 bytes (or it was empty).
 */
function sendAuthenticate(handler, b64) {
	let offset = 0;

	while (b64.length > offset) {
		handler.connection.write("AUTHENTICATE " + b64.substr(offset, AUTHENTICATE_CHUNK));
		offset += AUTHENTICATE_CHUNK;
	}

	if (b64.length === offset) {
		handler.connection.write("AUTHENTICATE +");
	}
}

function abortSasl(handler, state, reason) {
	state.aborted = true;
	handler.connection.write("AUTHENTICATE *");
	// The server answers 906 (ERR_SASLABORTED), which ends CAP negotiation
	handleSaslFail(handler, reason);
}

function handleScram(command, handler, state) {
	if (state.aborted) {
		return;
	}

	const param = command.params[0] || "";

	if (!state.scram) {
		if (param !== "+") {
			abortSasl(handler, state, "fail");
			return;
		}

		const saslAuth = getSaslAuth(handler);

		if (!saslAuth) {
			abortSasl(handler, state, "fail");
			return;
		}

		state.scram = new ScramSha256(saslAuth.account, saslAuth.password);
		sendAuthenticate(handler, Buffer.from(state.scram.start(), "utf8").toString("base64"));
		return;
	}

	// Server messages arrive in 400-byte pieces too
	if (param !== "+") {
		state.buffer += param;
	}

	if (param.length === AUTHENTICATE_CHUNK) {
		return;
	}

	const message = Buffer.from(state.buffer, "base64").toString("utf8");
	state.buffer = "";

	if (!state.clientFinalSent) {
		let clientFinal;

		try {
			clientFinal = state.scram.respond(message);
		} catch (err) {
			abortSasl(handler, state, "fail");
			return;
		}

		state.clientFinalSent = true;
		sendAuthenticate(handler, Buffer.from(clientFinal, "utf8").toString("base64"));
		return;
	}

	if (!state.scram.verify(message)) {
		abortSasl(handler, state, "server_signature_mismatch");
		return;
	}

	state.verified = true;
	handler.connection.write("AUTHENTICATE +");
}

/**
 * Ends CAP negotiation, running the steps that belong right before CAP END
 * first: the application's own (client.addCapEndStep, such as BOUNCER BIND,
 * which picks the network the rest applies to), then the ISUPPORT query of
 * draft/extended-isupport, then the AWAY of draft/pre-away. Later calls
 * during the same connection do nothing.
 */
function endCapNegotiation(handler) {
	const cap = handler.network.cap;

	if (cap.ending) {
		return;
	}

	const run = {};
	cap.ending = run;

	const steps = (handler.client.cap_end_steps || [])
		.map((step) => (done) => step(handler.client, done))
		.concat([
			(done) => extendedIsupportStep(handler, done),
			(done) => preAwayStep(handler, done),
		]);
	let index = 0;

	const next = () => {
		// A new connection started meanwhile
		if (cap.ending !== run) {
			return;
		}

		if (index < steps.length) {
			let called = false;
			steps[index++](() => {
				if (!called) {
					called = true;
					next();
				}
			});
			return;
		}

		handler.connection.write("CAP END");
		cap.negotiating = false;
	};

	next();
}

// How long to wait for the ISUPPORT reply, and, without a batch to mark its
// end, for the next 005 line
const ISUPPORT_TIMEOUT = 5000;
const ISUPPORT_QUIET = 500;

function extendedIsupportStep(handler, done) {
	if (
		!handler.connection.options.enable_extended_isupport ||
		!handler.network.cap.isEnabled("draft/extended-isupport")
	) {
		done();
		return;
	}

	const batched = handler.network.cap.isEnabled("batch");
	let timer = null;

	function finish() {
		clearTimeout(timer);
		handler.removeListener("batch end draft/isupport", finish);
		handler.removeListener("server options", onOptions);
		done();
	}

	function onOptions() {
		if (!batched) {
			clearTimeout(timer);
			timer = setTimeout(finish, ISUPPORT_QUIET);
		}
	}

	handler.on("batch end draft/isupport", finish);
	handler.on("server options", onOptions);
	timer = setTimeout(finish, ISUPPORT_TIMEOUT);
	handler.connection.write("ISUPPORT");
}

/**
 * The away reason as it may go on the wire: one line, within AWAYLEN bytes
 * when the server told us its limit.
 */
function cleanAwayMessage(message, awaylen) {
	let text = String(message)
		.replace(/[\r\n]+/g, " ")
		.trim();
	const limit = parseInt(awaylen, 10);

	if (limit > 0 && Buffer.byteLength(text, "utf8") > limit) {
		let bytes = 0;
		let cut = "";

		for (const char of text) {
			bytes += Buffer.byteLength(char, "utf8");

			if (bytes > limit) {
				break;
			}

			cut += char;
		}

		text = cut.trimEnd();
	}

	return text;
}

function preAwayStep(handler, done) {
	let message = handler.connection.options.away_message;

	if (typeof message === "function") {
		message = message();
	}

	if (
		handler.connection.options.enable_pre_away &&
		handler.network.cap.isEnabled("draft/pre-away") &&
		message
	) {
		const text = cleanAwayMessage(message, handler.network.options.AWAYLEN);

		if (text) {
			handler.connection.write("AWAY :" + text);
			handler.network.pre_away = text;
			handler.client.user.away = true;
		}
	}

	done();
}

/**
 * Only use the nick+password combo if an account has not been specifically given.
 * If an account:{account,password} has been given, use it for SASL auth.
 */
function getSaslAuth(handler) {
	const options = handler.connection.options;

	if (options.account && options.account.account) {
		// An account username has been given, use it for SASL auth
		return {
			account: options.account.account,
			password: options.account.password || "",
		};
	} else if (options.account) {
		// An account object existed but without auth credentials
		return null;
	} else if (options.password) {
		// No account credentials found but we have a server password. Also use it for SASL
		// for ease of use
		return {
			account: options.nick,
			password: options.password,
		};
	}

	return null;
}

function handleSaslFail(handler, reason, command) {
	const event = {
		reason,
	};

	if (command) {
		const time = command.getServerTime();

		event.message = command.params[command.params.length - 1];
		event.nick = command.params[0];
		event.time = time;
		event.tags = command.tags;
	}

	handler.emit("sasl failed", event);

	const sasl_disconnect_on_fail = handler.connection.options.sasl_disconnect_on_fail;

	if (sasl_disconnect_on_fail && handler.network.cap.negotiating) {
		handler.connection.end();
	}
}

module.exports = function AddCommandHandlers(command_controller) {
	_.each(handlers, function (handler, handler_command) {
		command_controller.addHandler(handler_command, handler);
	});
};

module.exports.cleanAwayMessage = cleanAwayMessage;

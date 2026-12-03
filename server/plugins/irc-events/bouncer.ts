import type {Client as IRCClient} from "irc-framework";
import {IrcEventHandler} from "../../client.js";
import Config from "../../config.js";
import log from "../../log.js";
import Msg from "../../models/msg.js";
import {MessageType} from "../../../shared/types/msg.js";
import {BOUNCER_NETWORKS_CAP} from "../bouncerAttrs.js";

/**
 * Ensures `BOUNCER BIND <netid>` is sent immediately before `CAP END` on a
 * child network connection once `soju.im/bouncer-networks` has been ACKed and
 * authentication (SASL or PASS) has completed without failing.
 */
export function installBouncerBindHook(irc: IRCClient, getNetId: () => string | undefined): void {
	let bindSent = false;
	let saslFailed = false;

	irc.on("connecting", () => {
		bindSent = false;
		saslFailed = false;
	});

	irc.on("sasl failed", () => {
		saslFailed = true;
	});

	if (typeof irc.use === "function") {
		irc.use(
			(
				_client: unknown,
				rawEvents: {
					use: (
						fn: (
							command: string,
							event: unknown,
							rawLine: string,
							irc: unknown,
							next: () => void
						) => void
					) => void;
				}
			) => {
				rawEvents.use((command, _event, _rawLine, _irc, next) => {
					// 906 = ERR_SASLABORTED; irc-framework doesn't emit "sasl failed" for it
					if (command === "906") {
						saslFailed = true;
					}

					next();
				});
			}
		);
	}

	const originalWrite = irc.connection.write.bind(irc.connection);

	irc.connection.write = function (data: string, callback?: () => void) {
		if (
			!bindSent &&
			!saslFailed &&
			data === "CAP END" &&
			irc.network.cap.isEnabled(BOUNCER_NETWORKS_CAP)
		) {
			const netId = getNetId();

			if (netId) {
				bindSent = true;
				originalWrite(`BOUNCER BIND ${netId}`);
			}
		}

		return originalWrite(data, callback);
	};
}

export default <IrcEventHandler>function (irc, network) {
	if (!network.bouncerNetId) {
		irc.on("socket close", () => {
			if (network.bouncerDetected) {
				network.bouncerDetected = false;
				this.emit("network:bouncer-detected", {
					network: network.uuid,
					detected: false,
				});
			}
		});

		irc.on("registered", () => {
			if (Config.values.public) {
				return;
			}

			const hasCap = irc.network.cap.available?.has(BOUNCER_NETWORKS_CAP);
			const alreadyConfigured = (this.bouncers ?? []).some(
				(b) => b.host === network.host && b.port === network.port
			);
			const detected = Boolean(hasCap && !alreadyConfigured);

			if (network.bouncerDetected !== detected) {
				network.bouncerDetected = detected;
				this.emit("network:bouncer-detected", {
					network: network.uuid,
					detected,
				});
			}
		});

		return;
	}

	let verifiedNetId: string | null = null;

	irc.on("connecting", () => {
		verifiedNetId = null;
	});

	irc.on("registered", () => {
		if (!irc.network.cap.isEnabled(BOUNCER_NETWORKS_CAP)) {
			network.getLobby().pushMessage(
				this,
				new Msg({
					type: MessageType.ERROR,
					text: `Bouncer did not enable ${BOUNCER_NETWORKS_CAP}; network binding could not be verified.`,
				}),
				true
			);
		}
	});

	irc.on("server options", (data) => {
		const boundId = data.options?.BOUNCER_NETID;

		if (boundId === undefined || boundId === null || boundId === true) {
			return;
		}

		const actual = String(boundId);

		if (actual !== network.bouncerNetId && verifiedNetId !== actual) {
			log.warn(
				`Network ${network.name} (${network.uuid}) expected BOUNCER_NETID=${network.bouncerNetId}, got ${actual}`
			);
			network.getLobby().pushMessage(
				this,
				new Msg({
					type: MessageType.ERROR,
					text: `Bouncer bound to unexpected network ID "${actual}" (expected "${network.bouncerNetId}").`,
				}),
				true
			);
		}

		verifiedNetId = actual;
	});
};

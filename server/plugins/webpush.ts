import _ from "lodash";
import log from "../log.js";
import fs from "fs";
import net from "node:net";
import path from "path";
import Config from "../config.js";
import type Client from "../client.js";
import * as os from "os";
import {setTrackerKeySecret} from "./trackerNetworks.js";
import outgoingFetch from "./outgoingFetch.js";
import {isPublicAddress} from "./publicAddress.js";

import type {PushSubscription, VapidDetails} from "web-push-neo";

type WebPushNeo = typeof import("web-push-neo");

export interface WebPushPayload {
	type: "notification";
	chanId?: number;
	timestamp: number;
	title: string;
	body: string;
}

const pushTimeout = 10 * 1000;

/** Push services are public https servers, never local or private hosts */
export function isAllowedPushEndpoint(endpoint: string): boolean {
	let url: URL;

	try {
		url = new URL(endpoint);
	} catch {
		return false;
	}

	if (url.protocol !== "https:") {
		return false;
	}

	const host = url.hostname.replace(/^\[(.*)\]$/, "$1").toLowerCase();

	if (host === "localhost" || host.endsWith(".localhost")) {
		return false;
	}

	return net.isIP(host) ? isPublicAddress(host) : true;
}

class WebPush {
	vapidKeys?: {
		publicKey: string;
		privateKey: string;
	};
	private vapidDetails?: VapidDetails;
	private webPushModule?: WebPushNeo;

	private async loadWebPush(): Promise<WebPushNeo> {
		if (!this.webPushModule) {
			// Loaded on first use only
			this.webPushModule = await import("web-push-neo");
		}

		return this.webPushModule;
	}

	async init() {
		const vapidPath = path.join(Config.getHomePath(), "vapid.json");

		let vapidStat: fs.Stats | undefined = undefined;

		try {
			vapidStat = fs.statSync(vapidPath);
		} catch {
			// ignored on purpose, node v14.17.0 will give us {throwIfNoEntry: false}
		}

		if (vapidStat) {
			const isWorldReadable = (vapidStat.mode & 0o004) !== 0;

			if (isWorldReadable) {
				log.warn(
					vapidPath,
					"is world readable.",
					"The file contains secrets. Please fix the permissions."
				);

				if (os.platform() !== "win32") {
					log.warn(`run \`chmod o= "${vapidPath}"\` to correct it.`);
				}
			}

			const data = fs.readFileSync(vapidPath, "utf-8");
			const parsedData = JSON.parse(data);

			if (
				typeof parsedData.publicKey === "string" &&
				typeof parsedData.privateKey === "string"
			) {
				this.vapidKeys = {
					publicKey: parsedData.publicKey,
					privateKey: parsedData.privateKey,
				};
			}
		}

		if (!this.vapidKeys) {
			const webPush = await this.loadWebPush();
			this.vapidKeys = await webPush.generateVAPIDKeys();

			fs.writeFileSync(vapidPath, JSON.stringify(this.vapidKeys, null, "\t"), {
				mode: 0o600,
			});

			log.info("New VAPID key pair has been generated for use with push subscription.");
		}

		// Also the persisted secret tracker network keys are derived from
		setTrackerKeySecret(this.vapidKeys.privateKey);

		this.vapidDetails = {
			subject: "https://github.com/fHori/thelounge",
			publicKey: this.vapidKeys.publicKey,
			privateKey: this.vapidKeys.privateKey,
		};
	}

	push(client: Client, payload: WebPushPayload, onlyToOffline: boolean) {
		_.forOwn(client.config.sessions, ({pushSubscription}, token) => {
			if (pushSubscription) {
				if (onlyToOffline && _.find(client.attachedClients, {token}) !== undefined) {
					return;
				}

				void this.pushSingle(client, pushSubscription, payload);
			}
		});
	}

	async pushSingle(client: Client, subscription: PushSubscription, payload: WebPushPayload) {
		try {
			const webPush = await this.loadWebPush();
			const request = await webPush.generateRequestDetails(
				subscription,
				JSON.stringify(payload),
				{vapidDetails: this.vapidDetails}
			);
			// Only to public addresses, without following redirects, and not for long
			const response = await outgoingFetch(
				request.endpoint,
				{
					method: request.method,
					headers: request.headers,
					body: request.body ? new Uint8Array(request.body) : null,
					redirect: "manual",
					signal: AbortSignal.timeout(pushTimeout),
				},
				{publicOnly: true}
			);

			void response.body?.cancel().catch(() => undefined);

			if (!response.ok) {
				throw Object.assign(
					new Error(`Received unexpected response code ${response.status}`),
					{statusCode: response.status}
				);
			}
		} catch (error: any) {
			// A redirect is as wrong as a missing subscription. 408 and 429 mean
			// "try later", so the subscription is kept.
			if (
				error.statusCode >= 300 &&
				error.statusCode < 500 &&
				error.statusCode !== 408 &&
				error.statusCode !== 429
			) {
				log.warn(
					`WebPush subscription for ${client.name} returned an error (${String(
						error.statusCode
					)}), removing subscription`
				);

				_.forOwn(client.config.sessions, ({pushSubscription}, token) => {
					if (pushSubscription && pushSubscription.endpoint === subscription.endpoint) {
						client.unregisterPushSubscription(token);
					}
				});

				return;
			}

			log.error(`WebPush Error (${String(error)})`);
		}
	}
}

export default WebPush;

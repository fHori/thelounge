import crypto from "node:crypto";
import colors from "../../colors.js";
import log from "../../log.js";
import Helper from "../../helper.js";
import type {AuthHandler} from "../auth.js";

// A hash to compare against when the user does not exist
let unknownUserHash: Promise<string> | undefined;

const localAuth: AuthHandler = (_manager, client, user, password, callback) => {
	// If the client has not provided a password, fail the authentication straight away
	if (!password) {
		return callback(false);
	}

	// If no user is found, still spend the time a real comparison would take,
	// so the response time does not reveal which user names exist
	if (!client) {
		unknownUserHash ??= Helper.password.hash(crypto.randomBytes(16).toString("hex"));

		void unknownUserHash
			.then((hash) => Helper.password.compare(String(password), hash))
			.catch(() => false)
			.then(() => callback(false));
		return;
	}

	// If this user has no password set, fail the authentication
	if (!client.config.password) {
		log.error(
			`User ${colors.bold(
				user
			)} with no local password set tried to sign in. (Probably a LDAP user)`
		);
		return callback(false);
	}

	Helper.password
		.compare(password, client.config.password)
		.then((matching) => {
			if (matching && Helper.password.requiresUpdate(client.config.password)) {
				Helper.password
					.hash(password)
					.then((hash) => {
						client.setPassword(hash, (success) => {
							if (success) {
								log.info(
									`User ${colors.bold(
										client.name
									)} logged in and their hashed password has been updated to match new security requirements`
								);
							}
						});
					})
					.catch((error) => {
						log.error(`Error while updating users password hash. Error: ${error}`);
					});
			}

			callback(matching);
		})
		.catch((error) => {
			log.error(`Error while checking users password. Error: ${error}`);
			callback(false);
		});
};

export default {
	moduleName: "local",
	auth: localAuth,
	isEnabled: () => true,
};

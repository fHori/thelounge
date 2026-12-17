"use strict";

/*
 * draft/metadata-2 (https://ircv3.net/specs/extensions/metadata)
 *
 * Events:
 *   "metadata"            {target, key, visibility, value, push, batch, tags}
 *                         value is null when the key was removed or is not set
 *   "metadata subs"       {action: "sub" | "unsub" | "list", keys}
 *   "metadata sync later" {target, retryAfter}  retryAfter in seconds, or null
 *
 * Ergo sends updates for subscribed keys as 761/766 numerics whose first
 * parameter is "*" rather than as METADATA messages, so both forms count as
 * pushes. 760 (RPL_WHOISKEYVALUE) goes into the whois reply as `metadata`.
 */

function keysFrom(params) {
	// Keys are separate parameters; older servers put them in one trailing one
	return params
		.join(" ")
		.split(" ")
		.filter((key) => key !== "");
}

const handlers = {
	METADATA(command, handler) {
		// METADATA <Target> <Key> <Visibility> [:<Value>]
		const [target, key, visibility] = command.params;

		if (!target || !key) {
			return;
		}

		handler.emit("metadata", {
			target,
			key,
			visibility: visibility || "*",
			value: command.params.length > 3 ? command.params[3] : null,
			push: true,
			batch: command.batch,
			tags: command.tags,
		});
	},

	RPL_WHOISKEYVALUE(command, handler) {
		// 760 <client> <Target> <Key> <Visibility> :<Value>
		const target = command.params[1];
		const key = command.params[2];

		if (!target || !key) {
			return;
		}

		const cacheKey = "whois." + target.toLowerCase();

		if (handler.hasCache(cacheKey)) {
			const cache = handler.cache(cacheKey);
			cache.metadata = cache.metadata || {};
			cache.metadata[key] = command.params[4] ?? "";
		}

		handler.emit("metadata", {
			target,
			key,
			visibility: command.params[3] || "*",
			value: command.params[4] ?? "",
			push: false,
			batch: command.batch,
			tags: command.tags,
		});
	},

	RPL_KEYVALUE(command, handler) {
		// 761 <client> <Target> <Key> <Visibility> :<Value>
		const [client, target, key, visibility] = command.params;

		if (!target || !key) {
			return;
		}

		handler.emit("metadata", {
			target,
			key,
			visibility: visibility || "*",
			value: command.params[4] ?? "",
			push: client === "*" && !command.batch,
			batch: command.batch,
			tags: command.tags,
		});
	},

	RPL_KEYNOTSET(command, handler) {
		// 766 <client> <Target> <Key> :key not set
		const [client, target, key] = command.params;

		if (!target || !key) {
			return;
		}

		handler.emit("metadata", {
			target,
			key,
			visibility: "*",
			value: null,
			push: client === "*" && !command.batch,
			batch: command.batch,
			tags: command.tags,
		});
	},

	RPL_METADATASUBOK(command, handler) {
		handler.emit("metadata subs", {action: "sub", keys: keysFrom(command.params.slice(1))});
	},

	RPL_METADATAUNSUBOK(command, handler) {
		handler.emit("metadata subs", {action: "unsub", keys: keysFrom(command.params.slice(1))});
	},

	RPL_METADATASUBS(command, handler) {
		handler.emit("metadata subs", {action: "list", keys: keysFrom(command.params.slice(1))});
	},

	RPL_METADATASYNCLATER(command, handler) {
		// 774 <client> <Target> [<RetryAfter>]
		const target = command.params[1];

		if (!target) {
			return;
		}

		const retryAfter = parseInt(command.params[2], 10);

		handler.emit("metadata sync later", {
			target,
			retryAfter: Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter : null,
		});
	},
};

module.exports = function AddCommandHandlers(command_controller) {
	Object.keys(handlers).forEach(function (handler) {
		command_controller.addHandler(handler, handlers[handler]);
	});
};

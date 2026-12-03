import {randomBytes} from "node:crypto";
import {fileTypeFromBuffer} from "file-type";
import type Client from "../../client.js";
import type {Request, Response} from "express";

type AssetHandler = (
	caller: {name: string},
	path: string
) => Buffer | null | Promise<Buffer | null>;
const handlers = new Map<string, AssetHandler>();
const tickets = new Map<
	string,
	{pkg: string; path: string; client: Client; socketId: string; expires: number}
>();
const imageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);
let inFlight = 0;

export function registerPrivateAssets(pkg: string, handler: AssetHandler) {
	handlers.set(pkg, handler);
}

export function forgetPrivateAssets(pkg: string) {
	handlers.delete(pkg);

	for (const [token, ticket] of tickets) {
		if (ticket.pkg === pkg) {
			tickets.delete(token);
		}
	}
}

export function dropAssetTickets(socketId: string) {
	for (const [token, ticket] of tickets) {
		if (ticket.socketId === socketId) {
			tickets.delete(token);
		}
	}
}

export function issueAssetTicket(client: Client, socketId: string, pkg: string, path: string) {
	if (!handlers.has(pkg) || !/^[\w-]+(?:\/[\w-]+)*\.[\w-]+$/.test(path) || path.length > 200) {
		return null;
	}

	const now = Date.now();
	let outstanding = 0;

	for (const [token, ticket] of tickets) {
		if (ticket.expires <= now) {
			tickets.delete(token);
		} else if (ticket.socketId === socketId) {
			outstanding++;
		}
	}

	if (outstanding >= 8 || tickets.size >= 512) {
		return null;
	}

	const token = randomBytes(24).toString("base64url");
	tickets.set(token, {pkg, path, client, socketId, expires: now + 30_000});
	return token;
}

export async function servePrivateAsset(req: Request, res: Response, pkg: string, path: string) {
	res.set({
		"Cache-Control": "private, no-store",
		Vary: "Authorization",
		"Content-Security-Policy": "default-src 'none'; sandbox",
		"X-Content-Type-Options": "nosniff",
		"Cross-Origin-Resource-Policy": "same-origin",
	});

	const token = /^Bearer ([\w-]{32})$/.exec(req.get("authorization") ?? "")?.[1];
	const ticket = token ? tickets.get(token) : undefined;
	const handler = handlers.get(pkg);

	if (
		!token ||
		!ticket ||
		ticket.pkg !== pkg ||
		ticket.path !== path ||
		ticket.expires <= Date.now() ||
		!handler
	) {
		return res.sendStatus(404);
	}

	tickets.delete(token);

	if (inFlight >= 8) {
		return res.sendStatus(503);
	}

	inFlight++;

	try {
		const image = await handler(Object.freeze({name: ticket.client.name}), path);

		if (!Buffer.isBuffer(image) || image.length > 512 * 1024) {
			return res.sendStatus(404);
		}

		const type = await fileTypeFromBuffer(image);

		if (!type || !imageTypes.has(type.mime)) {
			return res.sendStatus(404);
		}

		return res.type(type.mime).send(image);
	} catch {
		return res.sendStatus(404);
	} finally {
		inFlight--;
	}
}

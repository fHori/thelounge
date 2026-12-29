import {expect, vi} from "vitest";
import type {Request, Response} from "express";
import type Client from "../../server/client.js";
import {
	dropAssetTickets,
	forgetPrivateAssets,
	issueAssetTicket,
	registerPrivateAssets,
	servePrivateAsset,
} from "../../server/plugins/packages/privateAssets.js";

describe("private package images", function () {
	const pkg = "test-private-assets";
	const client = {name: "alice"} as Client;
	const path = "icons/network.png";
	const png = Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP2sAAAAASUVORK5CYII=",
		"base64"
	);

	afterEach(function () {
		forgetPrivateAssets(pkg);
	});

	function response() {
		return {set: vi.fn(), sendStatus: vi.fn(), type: vi.fn().mockReturnThis(), send: vi.fn()};
	}

	function request(token: string | null) {
		return {get: () => (token ? `Bearer ${token}` : undefined)} as unknown as Request;
	}

	it("scopes tickets to the package and path, passes the user and rejects reuse", async function () {
		const handler = vi.fn(() => png);
		registerPrivateAssets(pkg, handler);
		const token = issueAssetTicket(client, "s1", pkg, path);
		const res = response();

		expect(token).toBeTruthy();
		await servePrivateAsset(request(token), res as unknown as Response, pkg, "icons/other.png");
		expect(res.sendStatus).toHaveBeenLastCalledWith(404);
		expect(handler).not.toHaveBeenCalled();
		await servePrivateAsset(request(token), res as unknown as Response, pkg, path);
		expect(res.type).toHaveBeenCalledWith("image/png");
		expect(res.send).toHaveBeenCalledWith(png);
		expect(handler).toHaveBeenCalledWith({name: "alice"}, path);
		await servePrivateAsset(request(token), res as unknown as Response, pkg, path);
		expect(res.sendStatus).toHaveBeenCalledTimes(2);
		expect(handler).toHaveBeenCalledOnce();
	});

	it("rejects unsafe paths, active content and tickets from disconnected sockets", async function () {
		registerPrivateAssets(pkg, () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
		expect(issueAssetTicket(client, "s1", pkg, "../escape.png")).toBeNull();
		const token = issueAssetTicket(client, "s1", pkg, path);
		const res = response();

		await servePrivateAsset(request(token), res as unknown as Response, pkg, path);
		expect(res.sendStatus).toHaveBeenLastCalledWith(404);
		expect(res.send).not.toHaveBeenCalled();
		const disconnected = issueAssetTicket(client, "s1", pkg, path);
		dropAssetTickets("s1");
		await servePrivateAsset(request(disconnected), res as unknown as Response, pkg, path);
		expect(res.sendStatus).toHaveBeenCalledTimes(2);
	});
});

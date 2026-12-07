export type BouncerAuthMethod = "sasl" | "pass";

export type BouncerSyncMode = "auto" | "manual";

export type BouncerStatus = "connecting" | "connected" | "disconnected" | "error";

export type BouncerDiscoveredNetwork = {
	netId: string;
	name: string;
	host?: string;
	port?: number;
	tls?: boolean;
	nick?: string;
	username?: string;
	realname?: string;
	state?: string;
	added: boolean;
};

export type SharedBouncer = {
	uuid: string;
	name: string;
	host: string;
	port: number;
	tls: boolean;
	rejectUnauthorized: boolean;
	username: string;
	authMethod: BouncerAuthMethod;
	clientId: string;
	syncMode: BouncerSyncMode;
	status: BouncerStatus;
	error: string | null;
	networkCount: number;
	discoveredNetworks: BouncerDiscoveredNetwork[];
};

export type BouncerFormData = {
	uuid?: string;
	name?: string;
	host?: string;
	port?: string | number;
	tls?: boolean;
	rejectUnauthorized?: boolean;
	username?: string;
	password?: string;
	authMethod?: BouncerAuthMethod;
	clientId?: string;
	syncMode?: BouncerSyncMode;
};

export type BouncerAddNetworkData = {
	bouncerUuid: string;
	name?: string;
	host: string;
	port?: string | number;
	tls?: boolean;
	nick?: string;
	username?: string;
	realname?: string;
	password?: string;
};

/** Fields left out stay as they are; an empty nick, username or realname clears it */
export type BouncerChangeNetworkData = {
	bouncerUuid: string;
	netId: string;
	name?: string;
	host?: string;
	port?: string | number;
	tls?: boolean;
	nick?: string;
	username?: string;
	realname?: string;
	password?: string;
};

export type BouncerTestStep = {
	id: "connect" | "signin" | "networks";
	status: "pending" | "running" | "ok" | "fail" | "skipped";
	detail?: string;
};

export type BouncerTestNetwork = {
	name: string;
	host?: string;
	state?: string;
};

/** Sent as the test runs (done: false) and once more when it ends */
export type BouncerTestResult = {
	done: boolean;
	ok: boolean;
	message: string;
	steps: BouncerTestStep[];
	networks?: BouncerTestNetwork[];
	ms?: number;
};

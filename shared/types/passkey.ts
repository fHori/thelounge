import type {
	PublicKeyCredentialCreationOptionsJSON,
	PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

export type PasskeyCreationOptions = PublicKeyCredentialCreationOptionsJSON;
export type PasskeyRequestOptions = PublicKeyCredentialRequestOptionsJSON;

export type PasskeyInfo = {
	id: string;
	name: string;
	created: number;
	lastUsed?: number;
};

// Sent with auth:start, before anyone is signed in
export type SignInOptions = {
	passkeys: boolean;
	// false hides the name and password form
	password: boolean;
	// Set when "Sign in with <name>" (OIDC) is on
	oidc?: {name: string};
};

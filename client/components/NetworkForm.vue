<template>
	<div id="connect" class="window" role="tabpanel" aria-label="Connect">
		<div class="header settings-header">
			<SidebarToggle />
			<span class="title">{{ defaults.uuid ? "Edit network" : "Connect" }}</span>
		</div>
		<ThemeSlot name="connect.top" :props="{network: extensionNetwork}" />
		<div class="settings-shell">
			<nav v-if="sectioned" class="settings-nav network-menu" aria-label="Network sections">
				<ul>
					<template v-for="(section, i) in sections" :key="section.id">
						<li
							v-if="i === 0 || sections[i - 1].group !== section.group"
							class="settings-nav-group"
							aria-hidden="true"
						>
							{{ section.group }}
						</li>
						<li>
							<button
								type="button"
								:class="[
									'network-section-' + section.id,
									{active: activeSection === section.id},
								]"
								:aria-current="activeSection === section.id ? 'true' : undefined"
								@click="jumpTo(section.id)"
							>
								{{ section.name }}
							</button>
						</li>
					</template>
				</ul>
			</nav>
			<div ref="windowEl" class="settings-page">
				<form
					class="settings-page-inner network-form"
					method="post"
					action=""
					@submit.prevent="onSubmit"
					@invalid.capture="onInvalid"
				>
					<h1 class="title settings-page-title">
						<template v-if="defaults.uuid">
							<input v-model="defaults.uuid" type="hidden" name="uuid" />
							Edit {{ defaults.name }}
						</template>
						<template v-else>
							Connect
							<template v-if="config?.lockNetwork"> to {{ defaults.name }} </template>
						</template>
					</h1>
					<section v-bind="sectionAttrs('connection')">
						<template v-if="defaults.bouncerManaged">
							<h2>{{ heading("connection") }}</h2>
							<div class="connect-row connect-toggle">
								<span class="connect-row-label">Bouncer</span>
								<span class="connect-row-value">{{ parentBouncerName }}</span>
								<div class="connect-row-actions">
									<template v-if="defaults.bouncerNetId">
										<router-link
											v-if="bouncerEditLink"
											class="btn btn-small btn-go"
											:to="bouncerEditLink"
										>
											Edit network
										</router-link>
										<button
											v-else
											type="button"
											class="btn btn-small btn-go"
											disabled
											title="Bouncer offline"
										>
											Edit network
										</button>
									</template>
									<router-link
										v-if="defaults.bouncerUuid"
										class="btn btn-small btn-go"
										:to="{
											name: 'BouncerEdit',
											params: {uuid: defaults.bouncerUuid},
										}"
									>
										Manage
									</router-link>
								</div>
							</div>
						</template>
						<template v-else-if="!config?.lockNetwork || viaBouncer">
							<h2>{{ heading("connection") }}</h2>
							<slot name="server-top" />
							<div v-if="showDetectedRow" class="connect-row connect-toggle">
								<span class="connect-row-label">
									Bouncer sync<button
										type="button"
										class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
										aria-label="This server can list its networks for you. Set it up as a bouncer to add and sync them."
									>
										?
									</button>
								</span>
								<router-link
									class="btn btn-small btn-go"
									:to="{name: 'BouncerAdd', query: bouncerPrefillQuery}"
								>
									Set up
								</router-link>
								<button
									type="button"
									class="connect-dismiss"
									aria-label="Dismiss"
									@click="dismissDetectedBouncer(defaults.uuid)"
								>
									×
								</button>
							</div>
							<div class="connect-row">
								<label for="connect:name">Name</label>
								<input
									id="connect:name"
									v-model.trim="defaults.name"
									class="input"
									name="name"
									maxlength="100"
								/>
							</div>
							<div class="connect-row">
								<label for="connect:host">Server</label>
								<div class="input-wrap">
									<input
										id="connect:host"
										v-model.trim="defaults.host"
										class="input"
										name="host"
										aria-label="Server address"
										maxlength="255"
										required
									/>
									<span id="connect:portseparator">:</span>
									<input
										id="connect:port"
										v-model="defaults.port"
										class="input"
										type="number"
										min="1"
										max="65535"
										name="port"
										aria-label="Server port"
									/>
								</div>
							</div>
							<div class="connect-row">
								<label for="connect:password">Password</label>
								<RevealPassword
									v-slot:default="slotProps"
									class="input-wrap password-container"
								>
									<input
										id="connect:password"
										v-model="defaults.password"
										class="input"
										:type="slotProps.isVisible ? 'text' : 'password'"
										placeholder="Server password (optional)"
										name="password"
										maxlength="300"
									/>
								</RevealPassword>
							</div>
							<div class="connect-row connect-toggle">
								<label for="connect:tls">
									Use secure connection (TLS)
									<span
										v-if="defaults.hasSTSPolicy"
										class="tooltipped tooltipped-n tooltipped-no-delay"
										aria-label="This network has a strict transport security policy, you will be unable to disable TLS"
										>🔒 STS</span
									>
								</label>
								<div class="setting-toggle">
									<input
										id="connect:tls"
										v-model="defaults.tls"
										name="tls"
										:disabled="defaults.hasSTSPolicy"
										type="checkbox"
									/>
									<div class="toggle-track"><div class="toggle-thumb" /></div>
								</div>
							</div>
							<div v-if="!viaBouncer" class="connect-row connect-toggle">
								<label for="connect:rejectUnauthorized"
									>Only allow trusted certificates</label
								>
								<div class="setting-toggle">
									<input
										id="connect:rejectUnauthorized"
										v-model="defaults.rejectUnauthorized"
										name="rejectUnauthorized"
										type="checkbox"
									/>
									<div class="toggle-track"><div class="toggle-thumb" /></div>
								</div>
							</div>

							<template v-if="!viaBouncer">
								<h3 v-if="sectioned">Proxy</h3>
								<h2 v-else>Proxy Settings</h2>
								<div class="connect-row connect-toggle">
									<label for="connect:proxyEnabled">Use a SOCKS proxy</label>
									<div class="setting-toggle">
										<input
											id="connect:proxyEnabled"
											v-model="defaults.proxyEnabled"
											name="proxyEnabled"
											type="checkbox"
										/>
										<div class="toggle-track">
											<div class="toggle-thumb" />
										</div>
									</div>
								</div>
								<template v-if="defaults.proxyEnabled">
									<div class="connect-row">
										<label for="connect:proxyHost">SOCKS Address</label>
										<div class="input-wrap">
											<input
												id="connect:proxyHost"
												v-model.trim="defaults.proxyHost"
												class="input"
												name="proxyHost"
												aria-label="Proxy host"
												maxlength="255"
											/>
											<span id="connect:proxyPortSeparator">:</span>
											<input
												id="connect:proxyPort"
												v-model="defaults.proxyPort"
												class="input"
												type="number"
												min="1"
												max="65535"
												name="proxyPort"
												aria-label="SOCKS port"
											/>
										</div>
									</div>

									<div class="connect-row">
										<label for="connect:proxyUsername">Proxy username</label>
										<input
											id="connect:proxyUsername"
											ref="proxyUsernameInput"
											v-model.trim="defaults.proxyUsername"
											class="input username"
											name="proxyUsername"
											maxlength="100"
											placeholder="Proxy username"
										/>
									</div>

									<div class="connect-row">
										<label for="connect:proxyPassword">Proxy password</label>
										<RevealPassword
											v-slot:default="slotProps"
											class="input-wrap password-container"
										>
											<input
												id="connect:proxyPassword"
												ref="proxyPassword"
												v-model="defaults.proxyPassword"
												class="input"
												:type="slotProps.isVisible ? 'text' : 'password'"
												placeholder="Proxy password"
												name="proxyPassword"
												maxlength="300"
											/>
										</RevealPassword>
									</div>
								</template>
							</template>
						</template>
						<template
							v-else-if="
								config.lockNetwork && !store.state.serverConfiguration?.public
							"
						>
							<h2>{{ heading("connection") }}</h2>
							<slot name="server-top" />
							<div class="connect-row">
								<label for="connect:name">Name</label>
								<input
									id="connect:name"
									v-model.trim="defaults.name"
									class="input"
									name="name"
									maxlength="100"
								/>
							</div>
							<div class="connect-row">
								<label for="connect:password">Password</label>
								<RevealPassword
									v-slot:default="slotProps"
									class="input-wrap password-container"
								>
									<input
										id="connect:password"
										v-model="defaults.password"
										class="input"
										:type="slotProps.isVisible ? 'text' : 'password'"
										placeholder="Server password (optional)"
										name="password"
										maxlength="300"
									/>
								</RevealPassword>
							</div>
						</template>
					</section>

					<section v-bind="sectionAttrs('identity')">
						<h2>{{ heading("identity") }}</h2>
						<div class="connect-row">
							<label for="connect:nick">Nick</label>
							<input
								id="connect:nick"
								v-model="nick"
								class="input nick"
								name="nick"
								pattern="[^\s:!@]+"
								maxlength="100"
								required
							/>
						</div>
						<template v-if="!config?.useHexIp && !defaults.bouncerManaged">
							<div class="connect-row">
								<label for="connect:username">Username</label>
								<input
									id="connect:username"
									v-model.trim="defaults.username"
									class="input username"
									name="username"
									maxlength="100"
								/>
							</div>
						</template>
						<div class="connect-row">
							<label for="connect:realname">Real name</label>
							<input
								id="connect:realname"
								v-model.trim="defaults.realname"
								class="input"
								name="realname"
								maxlength="300"
							/>
						</div>
						<div v-if="!viaBouncer" class="connect-row">
							<label for="connect:leaveMessage">Leave message</label>
							<input
								id="connect:leaveMessage"
								v-model.trim="defaults.leaveMessage"
								autocomplete="off"
								class="input"
								name="leaveMessage"
								placeholder="Horizon Lounge"
							/>
						</div>
						<template v-if="defaults.uuid && !store.state.serverConfiguration?.public">
							<div class="connect-row">
								<label for="connect:commands">
									Commands
									<button
										type="button"
										class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
										aria-label="One /command per line. Each command will be executed in the server tab on new connection"
									>
										?
									</button>
								</label>
								<textarea
									id="connect:commands"
									ref="commandsInput"
									v-model="commandsText"
									autocomplete="off"
									class="input"
									name="commands"
									@input="resizeCommandsInput"
								/>
							</div>
						</template>
						<template v-else-if="!defaults.uuid && !viaBouncer">
							<div class="connect-row">
								<label for="connect:channels">Channels</label>
								<input
									id="connect:channels"
									v-model.trim="defaults.join"
									class="input"
									name="join"
								/>
							</div>
						</template>

						<template v-if="store.state.serverConfiguration?.public">
							<template v-if="config?.lockNetwork">
								<div class="connect-row connect-toggle">
									<label for="connect:hasPassword">I have a password</label>
									<div class="setting-toggle">
										<input
											id="connect:hasPassword"
											v-model="displayPasswordField"
											type="checkbox"
										/>
										<div class="toggle-track">
											<div class="toggle-thumb" />
										</div>
									</div>
								</div>
								<div v-if="displayPasswordField" class="connect-row">
									<label for="connect:password">Password</label>
									<RevealPassword
										v-slot:default="slotProps"
										class="input-wrap password-container"
									>
										<input
											id="connect:password"
											ref="publicPassword"
											v-model="defaults.password"
											class="input"
											:type="slotProps.isVisible ? 'text' : 'password'"
											placeholder="Server password (optional)"
											name="password"
											maxlength="300"
										/>
									</RevealPassword>
								</div>
							</template>
						</template>
					</section>
					<section v-if="hasSection('auth')" v-bind="sectionAttrs('auth')">
						<h2 id="label-auth">{{ heading("auth") }}</h2>
						<div class="connect-row connect-toggle">
							<span class="connect-row-label">
								Sign in with<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Password signs in to your services account with SASL PLAIN. Certificate uses SASL EXTERNAL, and needs TLS."
								>
									?
								</button>
							</span>
							<div
								class="setting-choice"
								role="radiogroup"
								aria-labelledby="label-auth"
							>
								<label>
									<input
										:checked="!defaults.sasl"
										type="radio"
										name="sasl"
										value=""
										@change="setSaslAuth('')"
									/>
									<span>None</span>
								</label>
								<label>
									<input
										:checked="defaults.sasl === 'plain'"
										type="radio"
										name="sasl"
										value="plain"
										@change="setSaslAuth('plain')"
									/>
									<span>Password</span>
								</label>
								<label
									v-if="!store.state.serverConfiguration?.public && defaults.tls"
								>
									<input
										:checked="defaults.sasl === 'external'"
										type="radio"
										name="sasl"
										value="external"
										@change="setSaslAuth('external')"
									/>
									<span>Certificate</span>
								</label>
							</div>
						</div>

						<template v-if="defaults.sasl === 'plain'">
							<div class="connect-row">
								<label for="connect:username">Account</label>
								<input
									id="connect:saslAccount"
									v-model.trim="defaults.saslAccount"
									class="input"
									name="saslAccount"
									maxlength="100"
									required
								/>
							</div>
							<div class="connect-row">
								<label for="connect:password">Password</label>
								<RevealPassword
									v-slot:default="slotProps"
									class="input-wrap password-container"
								>
									<input
										id="connect:saslPassword"
										v-model="defaults.saslPassword"
										class="input"
										:type="slotProps.isVisible ? 'text' : 'password'"
										name="saslPassword"
										maxlength="300"
										required
									/>
								</RevealPassword>
							</div>
						</template>
						<div
							v-else-if="defaults.sasl === 'external'"
							class="connect-row connect-sasl-external"
						>
							<p>
								The Lounge automatically generates and manages the client
								certificate.
							</p>
							<p>
								On the IRC server, you will need to tell the services to attach the
								certificate fingerprint (certfp) to your account, for example:
							</p>
							<pre><code>/msg NickServ CERT ADD</code></pre>
						</div>
					</section>

					<section v-if="hasSection('highlights')" v-bind="sectionAttrs('highlights')">
						<h2>{{ heading("highlights") }}</h2>
						<div class="connect-row">
							<label for="connect:highlights">
								Words
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Comma-separated. Messages on this network containing any of these are highlighted."
								>
									?
								</button>
							</label>
							<input
								id="connect:highlights"
								v-model="defaults.highlights"
								autocomplete="off"
								class="input"
								name="highlights"
								maxlength="2000"
								placeholder="e.g. deploy, on call"
							/>
						</div>
						<div class="connect-row">
							<label for="connect:highlightExceptions">
								Exceptions
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Comma-separated. Messages containing any of these are never highlighted, even if they mention your nick."
								>
									?
								</button>
							</label>
							<input
								id="connect:highlightExceptions"
								v-model="defaults.highlightExceptions"
								autocomplete="off"
								class="input"
								name="highlightExceptions"
								maxlength="2000"
							/>
						</div>
						<div class="connect-row">
							<label for="connect:highlightIgnoreNicks">
								Ignore users
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Nicks, comma-separated. * and ? are wildcards. Their messages never highlight on this network, on top of the global list."
								>
									?
								</button>
							</label>
							<input
								id="connect:highlightIgnoreNicks"
								v-model="defaults.highlightIgnoreNicks"
								autocomplete="off"
								class="input"
								name="highlightIgnoreNicks"
								maxlength="2000"
								placeholder="somebot, spam*"
							/>
						</div>
						<div class="connect-row connect-toggle">
							<label for="connect:ignoreGlobalHighlights"
								>Ignore global highlights</label
							>
							<div class="setting-toggle">
								<input
									id="connect:ignoreGlobalHighlights"
									v-model="defaults.ignoreGlobalHighlights"
									name="ignoreGlobalHighlights"
									value="true"
									type="checkbox"
								/>
								<div class="toggle-track"><div class="toggle-thumb" /></div>
							</div>
						</div>
						<div class="connect-row connect-active">
							<span class="connect-row-label">
								Active
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Filled: this network. Outlined: global."
								>
									?
								</button>
							</span>
							<ActiveRules :groups="activeHighlights" />
						</div>
					</section>

					<section v-if="hasSection('previews')" v-bind="sectionAttrs('previews')">
						<h2>{{ heading("previews") }}</h2>
						<p class="network-section-subtitle">
							Turned off for these channels, sites and users
						</p>
						<div class="connect-row">
							<label for="connect:previewBlockChannels">
								Channels
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Comma-separated. * and ? are wildcards."
								>
									?
								</button>
							</label>
							<input
								id="connect:previewBlockChannels"
								v-model="defaults.previewBlockChannels"
								autocomplete="off"
								class="input"
								name="previewBlockChannels"
								maxlength="4096"
								placeholder="#offtopic, #bots*"
							/>
						</div>
						<div class="connect-row">
							<label for="connect:previewBlockDomains">
								Sites
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Comma-separated. Includes subdomains."
								>
									?
								</button>
							</label>
							<input
								id="connect:previewBlockDomains"
								v-model="defaults.previewBlockDomains"
								autocomplete="off"
								class="input"
								name="previewBlockDomains"
								maxlength="4096"
								placeholder="example.com"
							/>
						</div>
						<div class="connect-row">
							<label for="connect:previewBlockNicks">
								Users
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Nicks, comma-separated. * and ? are wildcards."
								>
									?
								</button>
							</label>
							<input
								id="connect:previewBlockNicks"
								v-model="defaults.previewBlockNicks"
								autocomplete="off"
								class="input"
								name="previewBlockNicks"
								maxlength="4096"
								placeholder="somebot, spam*"
							/>
						</div>
						<div class="connect-row connect-active">
							<span class="connect-row-label">
								Active
								<button
									type="button"
									class="setting-help tooltipped tooltipped-ne tooltipped-multiline"
									aria-label="Filled: this network. Outlined: global. Dashed: server."
								>
									?
								</button>
							</span>
							<ActiveRules :groups="activePreviewBlocks" />
						</div>
					</section>

					<section v-if="hasSection('stylesheet')" v-bind="sectionAttrs('stylesheet')">
						<h2>{{ heading("stylesheet") }}</h2>
						<NetworkStyles :network="defaults.uuid" />
					</section>

					<p v-if="errorMessage" class="error network-form-error" role="alert">
						{{ errorMessage }}
					</p>

					<div v-if="activeGroup !== 'Extensions'" class="network-form-actions">
						<button type="submit" class="btn" :disabled="disabled ? true : false">
							<template v-if="defaults.uuid">Save</template>
							<template v-else-if="viaBouncer">Add to {{ viaBouncerName }}</template>
							<template v-else>Connect</template>
						</button>
					</div>
				</form>

				<!-- Pages themes and packages add (api.networkPages); they save as you
				     change them. Outside the form: their buttons must not submit it. -->
				<div v-if="extensionPages.length > 0" class="settings-page-inner network-form">
					<section
						v-for="page in extensionPages"
						:key="page.id"
						v-bind="sectionAttrs('ext-' + page.id)"
						class="network-extension"
					>
						<h2>{{ heading("ext-" + page.id) }}</h2>
						<component :is="page.component" :network="extensionView" />
					</section>
				</div>
			</div>
		</div>
	</div>
</template>

<style>
#connect .network-menu button::before {
	font: normal normal 900 13px/1 "Font Awesome 7 Pro";
}

#connect .network-section-connection::before {
	content: "\f233"; /* server */
}

#connect .network-section-identity::before {
	content: "\f007"; /* user */
}

#connect .network-section-auth::before {
	content: "\f084"; /* key */
}

#connect .network-section-highlights::before {
	content: "\f1fa"; /* at */
}

#connect .network-section-previews::before {
	content: "\f03e"; /* image */
}

#connect .network-section-stylesheet::before {
	content: "\f1fc"; /* paint brush, as on Settings → Stylesheets */
}

#connect .network-menu [class*="network-section-ext-"]::before {
	content: "\f12e"; /* puzzle-piece */
}

@media screen and (width > 768px) {
	#connect .network-section-inactive {
		display: none;
	}
}

/* A label and a switch or segmented choice, like the settings rows */
#connect .network-form .connect-toggle {
	justify-content: space-between;
}

#connect .network-form .connect-toggle > label,
#connect .network-form .connect-toggle > .connect-row-label {
	width: auto;
	flex: 1;
}

#connect .network-form .connect-row .setting-help {
	vertical-align: 0;
}

/* The old form's label and checkbox rules don't apply to these controls */
#connect .network-form .setting-choice label {
	width: auto;
	margin: 0;
}

#connect .network-form .setting-toggle input {
	margin: 0;
}

/* Themes color their own headings; match the settings pages */
#connect .settings-header .title,
#connect .network-form .settings-page-title {
	color: var(--body-color);
}

#connect .network-form .connect-row .input {
	margin: 0;
}

#connect .network-form .connect-row .tls {
	margin: var(--space-1) 0;
}

#connect .network-form-actions {
	display: flex;
	justify-content: flex-end;
}

#connect .network-form-actions .btn {
	width: auto;
	min-width: 120px;
	margin: 0;
}

@media screen and (width <= 768px) {
	#connect .network-form .connect-row.connect-toggle {
		flex-direction: row;
		align-items: center;
	}

	#connect .network-form-actions .btn {
		width: 100%;
	}
}

#section-highlights label {
	white-space: nowrap;
}

#connect .network-form .connect-active {
	align-items: flex-start;
}

#connect .network-form .connect-active > .active-rules {
	flex: 1;
	padding: var(--space-1) 0;
}

#connect .network-form .connect-sasl-external {
	display: block;
	color: var(--ui-text-muted);
	font-size: 13px;
}

#connect .network-form .connect-sasl-external p {
	margin: 0 0 6px;
}

#connect .connect-sasl-external pre {
	margin: 0;
	user-select: text;
}

#connect .network-form .connect-row .btn-small {
	width: auto;
	flex: none;
	margin: 0;
}

#connect .connect-dismiss {
	appearance: none;
	border: 0;
	background: transparent;
	color: var(--ui-text-muted);
	cursor: pointer;
	font-size: 18px;
	line-height: 1;
	padding: 2px var(--space-1);
	flex: none;
}

#connect .connect-dismiss:hover {
	color: var(--body-color);
}

#connect .network-form-error {
	margin: 0 0 var(--space-3);
	font-size: 13px;
	color: var(--ui-danger);
}
</style>

<script lang="ts">
import {reducedMotion} from "../js/accessibility";
import NetworkStyles from "./Settings/NetworkStyles.vue";
import RevealPassword from "./RevealPassword.vue";
import SidebarToggle from "./SidebarToggle.vue";
import ThemeSlot from "./ThemeSlot.vue";
import {
	computed,
	defineComponent,
	nextTick,
	onBeforeUnmount,
	onMounted,
	PropType,
	ref,
	watch,
} from "vue";
import {useStore} from "../js/store";
import {networkPages} from "../js/themeModules";
import {networkView} from "../js/themeView";
import {ClientNetwork} from "../js/types";
import {dismissDetectedBouncer, isDetectedBouncerDismissed} from "../js/helpers/bouncerDismiss";
import ActiveRules, {ActiveRule, ActiveRuleGroup, ActiveRuleSource} from "./ActiveRules.vue";
import {parseBlockEntries} from "../../shared/previewBlocklist";
import {globalPreviewBlockEntries} from "../js/previewBlocklist";
import {bouncerNetworkEditLink} from "../js/helpers/bouncerNetworkLink";

export type NetworkFormDefaults = Partial<ClientNetwork> & {
	join?: string;
	username?: string;
	host?: string;
	commands?: string[];
	tls?: boolean;
	port?: number;
	sasl?: string;
	password?: string;
	hasSTSPolicy?: boolean;
	saslAccount?: string;
	saslPassword?: string;
	leaveMessage?: string;
	highlights?: string;
	highlightExceptions?: string;
	highlightIgnoreNicks?: string;
	ignoreGlobalHighlights?: boolean;
	previewBlockChannels?: string;
	previewBlockDomains?: string;
	previewBlockNicks?: string;
	realname?: string;
	proxyEnabled?: boolean;
	proxyHost?: string;
	proxyPort?: number;
	proxyUsername?: string;
	proxyPassword?: string;
	rejectUnauthorized?: boolean;
	bouncerUuid?: string;
	bouncerNetId?: string;
	bouncerManaged?: boolean;
	bouncerDetected?: boolean;
};

export default defineComponent({
	name: "NetworkForm",
	components: {
		ActiveRules,
		NetworkStyles,
		RevealPassword,
		SidebarToggle,
		ThemeSlot,
	},
	props: {
		handleSubmit: {
			type: Function as PropType<(network: ClientNetwork) => void>,
			required: true,
		},
		defaults: {
			type: Object as PropType<NetworkFormDefaults>,
			required: true,
		},
		disabled: Boolean,
		viaBouncer: Boolean,
		viaBouncerName: {
			type: String,
			default: "bouncer",
		},
		errorMessage: {
			type: String,
			default: "",
		},
	},
	setup(props) {
		const store = useStore();
		const config = ref(store.state.serverConfiguration);
		const initialUsername = props.defaults?.username;
		const displayPasswordField = ref(false);

		const publicPassword = ref<HTMLInputElement | null>(null);

		// The edit and connect pages get a menu that jumps between sections
		const sectioned = computed(() => !store.state.serverConfiguration?.public);

		const coreSections = [
			{
				id: "connection",
				name: "Server",
				connectName: "Network settings",
				group: "Connection",
			},
			{
				id: "identity",
				name: "Identity",
				connectName: "User preferences",
				group: "Connection",
			},
			{id: "auth", name: "Login", connectName: "Authentication", group: "Connection"},
			{
				id: "highlights",
				name: "Highlights",
				connectName: "Highlights",
				group: "Customisation",
			},
			{
				id: "previews",
				name: "Previews",
				connectName: "Previews",
				group: "Customisation",
			},
			{
				id: "stylesheet",
				name: "Stylesheet",
				connectName: "Stylesheet",
				group: "Customisation",
			},
		];

		// Extension pages: only when editing a network, on the sectioned pages
		const extensionPages = computed(() =>
			sectioned.value && props.defaults?.uuid ? networkPages : []
		);
		const extensionNetwork = computed(() =>
			props.defaults?.uuid ? store.getters.findNetwork(props.defaults.uuid) : null
		);

		// Pages get the read-only view
		const extensionView = computed(() =>
			extensionNetwork.value ? networkView(extensionNetwork.value) : null
		);

		type Section = {id: string; name: string; connectName: string; group: string};
		const allSectionsList = computed<Section[]>(() => [
			...coreSections,
			...extensionPages.value.map((page) => ({
				id: "ext-" + page.id,
				name: page.label,
				connectName: page.label,
				group: "Extensions",
			})),
		]);

		const hasSection = (id: string) => {
			switch (id) {
				case "auth":
					return (
						!store.state.serverConfiguration?.public &&
						!props.viaBouncer &&
						!props.defaults?.bouncerManaged
					);
				case "highlights":
				case "stylesheet":
					return sectioned.value && !!props.defaults?.uuid;
				case "previews":
					return (
						sectioned.value &&
						!!props.defaults?.uuid &&
						!!store.state.serverConfiguration?.prefetch
					);
				default:
					return true;
			}
		};

		const sections = computed(() => allSectionsList.value.filter((s) => hasSection(s.id)));

		const showDetectedRow = computed(
			() =>
				!!props.defaults?.bouncerDetected &&
				!props.defaults?.bouncerManaged &&
				!store.state.serverConfiguration?.public &&
				!isDetectedBouncerDismissed(props.defaults?.uuid)
		);

		const heading = (id: string) => {
			const section = allSectionsList.value.find((s) => s.id === id)!;
			return sectioned.value ? section.name : section.connectName;
		};

		// Each menu group is a page you click to, and the sections in a group
		// scroll, like the settings pages. Sections of the other groups stay
		// in the form (hidden by CSS), so saving still sends every field.
		// Phones have no menu and show everything on one page.
		const groupOf = (id: string) => allSectionsList.value.find((s) => s.id === id)?.group;
		const activeGroup = ref(coreSections[0].group);

		const sectionAttrs = (id: string) => ({
			id: "section-" + id,
			class: {
				"network-section-inactive": sectioned.value && groupOf(id) !== activeGroup.value,
			},
		});

		const words = (value: unknown) =>
			(typeof value === "string" ? value : "")
				.split(",")
				.map((word) => word.trim())
				.filter(Boolean);
		const rules = (list: string[], source: ActiveRuleSource, off = false): ActiveRule[] =>
			list.map((text) => ({text, source, off}));

		// What highlights on this network with the form as it is now
		const activeHighlights = computed((): ActiveRuleGroup[] => {
			const ignoreGlobal = !!props.defaults?.ignoreGlobalHighlights;

			return [
				{
					label: "Highlight",
					entries: [
						...rules(props.defaults?.nick ? [props.defaults.nick] : [], "nick"),
						...rules(words(props.defaults?.highlights), "network"),
						...rules(words(store.state.settings.highlights), "global", ignoreGlobal),
					],
				},
				{
					label: "Never",
					entries: [
						...rules(words(props.defaults?.highlightExceptions), "network"),
						// Global exceptions apply even when global highlights are ignored
						...rules(words(store.state.settings.highlightExceptions), "global"),
					],
				},
				{
					label: "Ignored",
					entries: [
						...rules(
							parseBlockEntries(props.defaults?.highlightIgnoreNicks),
							"network"
						),
						...rules(
							parseBlockEntries(store.state.settings.highlightIgnoreNicks),
							"global"
						),
					],
				},
			];
		});

		// What gets no link preview on this network with the form as it is now
		const activePreviewBlocks = computed((): ActiveRuleGroup[] => {
			const {admin, user} = globalPreviewBlockEntries();

			return [
				{
					label: "Channels",
					entries: rules(
						parseBlockEntries(props.defaults?.previewBlockChannels),
						"network"
					),
				},
				{
					label: "Sites",
					entries: [
						...rules(parseBlockEntries(props.defaults?.previewBlockDomains), "network"),
						...rules(user.domains, "global"),
						...rules(admin.domains, "server"),
					],
				},
				{
					label: "Users",
					entries: [
						...rules(parseBlockEntries(props.defaults?.previewBlockNicks), "network"),
						...rules(user.nicks, "global"),
						...rules(admin.nicks, "server"),
					],
				},
			];
		});

		const bouncerEditLink = computed(() =>
			props.defaults?.bouncerManaged
				? bouncerNetworkEditLink(props.defaults.bouncerUuid, props.defaults.bouncerNetId)
				: null
		);

		const parentBouncerName = computed(() => {
			if (!props.defaults?.bouncerUuid) {
				return "bouncer";
			}

			return store.getters.findBouncer(props.defaults.bouncerUuid)?.name || "bouncer";
		});

		const bouncerPrefillQuery = computed(() => {
			const rawUser =
				props.defaults?.sasl === "plain"
					? props.defaults?.saslAccount
					: props.defaults?.username;
			const cleanUser = String(rawUser ?? "")
				.split("/")[0]
				.split("@")[0];

			return {
				name: props.defaults?.name || props.defaults?.host || "",
				host: props.defaults?.host || "",
				port: String(props.defaults?.port ?? (props.defaults?.tls ? 6697 : 6667)),
				tls: props.defaults?.tls ? "1" : "0",
				rejectUnauthorized: props.defaults?.rejectUnauthorized ? "1" : "0",
				username: cleanUser,
				authMethod: props.defaults?.sasl === "plain" ? "sasl" : "pass",
			};
		});

		const windowEl = ref<HTMLElement | null>(null);
		const activeSection = ref(coreSections[0].id);
		let jumpingUntil = 0;

		// Mark the section whose heading was scrolled past last, or the last
		// one once the page is scrolled to the bottom
		const updateActiveSection = () => {
			const root = windowEl.value;

			if (!root || Date.now() < jumpingUntil) {
				return;
			}

			// Only the sections on screen: the active group's, or all on a phone
			const present = sections.value.filter(
				(s) => document.getElementById("section-" + s.id)?.offsetParent
			);

			if (present.length === 0) {
				return;
			}

			if (root.scrollTop + root.clientHeight >= root.scrollHeight - 2) {
				activeSection.value = present[present.length - 1].id;
				return;
			}

			const rootTop = root.getBoundingClientRect().top;
			let current = present[0].id;

			for (const s of present) {
				const top = document.getElementById("section-" + s.id)!.getBoundingClientRect().top;

				if (top - rootTop <= 80) {
					current = s.id;
				}
			}

			activeSection.value = current;
		};

		const jumpTo = async (id: string) => {
			const group = groupOf(id);

			if (group && group !== activeGroup.value) {
				activeGroup.value = group;
				activeSection.value = id;
				await nextTick();

				// A new page starts at the top
				if (sections.value.find((s) => s.group === group)?.id === id) {
					windowEl.value?.scrollTo(0, 0);
					return;
				}
			}

			const root = windowEl.value;
			const el = document.getElementById("section-" + id);

			if (!root || !el) {
				return;
			}

			activeSection.value = id;
			// Smooth scrolling fires scroll events; don't let them move the mark
			jumpingUntil = Date.now() + 800;
			root.scrollTo({
				top:
					root.scrollTop +
					el.getBoundingClientRect().top -
					root.getBoundingClientRect().top -
					10,
				behavior: reducedMotion() ? "instant" : "smooth",
			});
		};

		// A required field left empty on the other page would stop the save
		// without saying why: bring up its page and point at it
		const onInvalid = (event: Event) => {
			const field = event.target as HTMLInputElement;
			const id = field.closest("section")?.id.replace("section-", "");
			const group = id && groupOf(id);

			if (!sectioned.value || !group || group === activeGroup.value) {
				return;
			}

			activeGroup.value = group;
			activeSection.value = id;
			void nextTick(() => field.reportValidity());
		};

		onMounted(() => {
			windowEl.value?.addEventListener("scroll", updateActiveSection, {passive: true});
		});

		onBeforeUnmount(() => {
			windowEl.value?.removeEventListener("scroll", updateActiveSection);
		});

		watch(displayPasswordField, (newValue) => {
			if (newValue) {
				void nextTick(() => {
					publicPassword.value?.focus();
				});
			}
		});

		const commandsInput = ref<HTMLInputElement | null>(null);

		const resizeCommandsInput = () => {
			if (!commandsInput.value) {
				return;
			}

			// Reset height first so it can down size
			commandsInput.value.style.height = "";

			// 2 pixels to account for the border
			commandsInput.value.style.height = `${Math.ceil(
				commandsInput.value.scrollHeight + 2
			)}px`;
		};

		// Typed text lives here: the form re-renders while you scroll, and a
		// one-way bound field would go back to the saved commands each time
		const commandsText = ref("");

		watch(
			() => props.defaults?.commands,
			(commands) => {
				commandsText.value = commands?.join("\n") ?? "";
				void nextTick(() => {
					resizeCommandsInput();
				});
			},
			{immediate: true}
		);

		watch(
			() => props.defaults?.tls,
			(isSecureChecked) => {
				const ports = [6667, 6697];
				const newPort = isSecureChecked ? 0 : 1;

				// If you disable TLS and current port is 6697,
				// set it to 6667, and vice versa
				if (props.defaults?.port === ports[newPort]) {
					props.defaults.port = ports[1 - newPort];
				}
			}
		);

		const setSaslAuth = (type: string) => {
			if (props.defaults) {
				props.defaults.sasl = type;
			}
		};

		// The username follows the nick until it is set to something else. A new
		// network starts with a default username, which the nick replaces; a
		// saved one only follows if it was the same as the nick.
		const usernameFollowsNick = () => {
			const network = props.defaults;

			if (!network || network.bouncerManaged || config.value?.useHexIp) {
				return false;
			}

			return (
				network.username === network.nick ||
				(!network.uuid && (!network.username || network.username === initialUsername))
			);
		};

		const nick = computed({
			get: () => props.defaults?.nick,
			set(value) {
				if (!props.defaults) {
					return;
				}

				if (usernameFollowsNick()) {
					props.defaults.username = value;
				}

				props.defaults.nick = value;
			},
		});

		const onSubmit = (event: Event) => {
			const formData = new FormData(event.target as HTMLFormElement);
			const data: Partial<ClientNetwork> = {};

			formData.forEach((value, key) => {
				// The stylesheet section saves to settings as you go, not with the network
				if (key !== "networkStylesReplace") {
					data[key] = value;
				}
			});

			props.handleSubmit(data as ClientNetwork);
		};

		return {
			store,
			config,
			sectioned,
			sections,
			hasSection,
			showDetectedRow,
			heading,
			sectionAttrs,
			windowEl,
			activeSection,
			activeGroup,
			jumpTo,
			extensionPages,
			extensionNetwork,
			extensionView,
			onInvalid,
			activeHighlights,
			activePreviewBlocks,
			parentBouncerName,
			bouncerEditLink,
			bouncerPrefillQuery,
			isDetectedBouncerDismissed,
			dismissDetectedBouncer,
			displayPasswordField,
			publicPassword,
			commandsInput,
			commandsText,
			resizeCommandsInput,
			setSaslAuth,
			nick,
			onSubmit,
		};
	},
});
</script>

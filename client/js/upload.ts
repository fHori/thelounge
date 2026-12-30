import {reducedMotion} from "./accessibility";
import {update as updateCursor} from "undate";

import socket from "./socket";
import {store} from "./store";
import {UploadProviders} from "../../shared/upload-providers";

// The upload going on. One at a time: a token is asked for, then the first file
// of the queue is prepared (its metadata stripped) and sent with it.
type Upload =
	| {stage: "token"}
	| {
			stage: "preparing" | "sending";
			file: File;
			keepAlive: ReturnType<typeof setInterval>;
			xhr?: XMLHttpRequest;
	  };

export class Uploader {
	upload: Upload | null = null;
	// Files still waiting for their turn
	fileQueue: File[] = [];
	// Files whose link goes to a callback (e.g. sent right away) instead of the input
	onUploaded = new WeakMap<File, (url: string) => void>();

	overlay: HTMLDivElement | null = null;
	uploadProgressbar: SVGSVGElement | null = null;
	progressDoneTimer: ReturnType<typeof setTimeout> | null = null;
	progressValue = 0;
	// Comet state: where the loop starts (bottom-left corner, as a % of the outline) and the tail
	// length drawn last frame, eased toward the real progress
	progressStart = 0;
	progressTail = 0;
	// How far the head has gone since the batch started (% of the outline), plus the corner
	// positions and outline length it eases around
	progressTravelled = 0;
	progressCorners: number[] = [];
	progressPerimeter = 0;
	progressCornerEase = 0;
	progressFrame = 0;
	progressLastFrame = 0;
	// Progress covers every file queued until the queue drains, so it doesn't restart per file
	batchActive = false;
	batchTotal = 0;
	batchDone = 0;
	batchFiles = 0;
	batchFilesDone = 0;
	// Keeps the traced outline on the chat box's edge as the input grows
	progressResize: ResizeObserver | null = null;

	onDragEnter = (e: DragEvent) => this.dragEnter(e);
	onDragOver = (e: DragEvent) => this.dragOver(e);
	onDragLeave = (e: DragEvent) => this.dragLeave(e);
	onDrop = (e: DragEvent) => this.drop(e);
	onPaste = (e: ClipboardEvent) => this.paste(e);

	init() {
		socket.on("upload:auth", (token) => this.uploadNextFileInQueue(token));

		// A token asked for won't come any more. A file being sent goes on, it
		// has a request of its own.
		socket.on("disconnect", () => {
			if (this.upload?.stage === "token") {
				this.upload = null;
			}
		});

		store.watch(
			(state) => state.isConnected,
			() => this.startNext()
		);
	}

	mounted() {
		this.overlay = document.getElementById("upload-overlay") as HTMLDivElement;
		this.uploadProgressbar = document.querySelector<SVGSVGElement>("#upload-progressbar");

		if (this.uploadProgressbar?.parentElement) {
			// Created here rather than at import, so environments without it (tests) can load this
			this.progressResize ??=
				typeof ResizeObserver === "undefined"
					? null
					: new ResizeObserver(() => this.layoutProgress());
			this.progressResize?.observe(this.uploadProgressbar.parentElement);
		}

		document.addEventListener("dragenter", this.onDragEnter);
		document.addEventListener("dragover", this.onDragOver);
		document.addEventListener("dragleave", this.onDragLeave);
		document.addEventListener("drop", this.onDrop);
		document.addEventListener("paste", this.onPaste);
	}

	unmounted() {
		this.progressResize?.disconnect();
		document.removeEventListener("dragenter", this.onDragEnter);
		document.removeEventListener("dragover", this.onDragOver);
		document.removeEventListener("dragleave", this.onDragLeave);
		document.removeEventListener("drop", this.onDrop);
		document.removeEventListener("paste", this.onPaste);
	}

	dragOver(event: DragEvent) {
		if (event.dataTransfer?.types.includes("Files")) {
			// Prevent dragover event completely and do nothing with it
			// This stops the browser from trying to guess which cursor to show
			event.preventDefault();
		}
	}

	dragEnter(event: DragEvent) {
		// relatedTarget is the target where we entered the drag from
		// when dragging from another window, the target is null, otherwise its a DOM element
		if (!event.relatedTarget && event.dataTransfer?.types.includes("Files")) {
			event.preventDefault();

			this.overlay?.classList.add("is-dragover");
		}
	}

	dragLeave(event: DragEvent) {
		// If relatedTarget is null, that means we are no longer dragging over the page
		if (!event.relatedTarget) {
			event.preventDefault();
			this.overlay?.classList.remove("is-dragover");
		}
	}

	drop(event: DragEvent) {
		if (!event.dataTransfer?.types.includes("Files")) {
			return;
		}

		event.preventDefault();
		this.overlay?.classList.remove("is-dragover");

		let files: (File | null)[];

		if (event.dataTransfer.items) {
			files = Array.from(event.dataTransfer.items)
				.filter((item) => item.kind === "file")
				.map((item) => item.getAsFile());
		} else {
			files = Array.from(event.dataTransfer.files);
		}

		this.triggerUpload(files);
	}

	paste(event: ClipboardEvent) {
		const items = event.clipboardData?.items;
		const files: (File | null)[] = [];

		if (!items) {
			return;
		}

		for (let i = 0; i < items.length; i++) {
			if (items[i].kind === "file") {
				files.push(items[i].getAsFile());
			}
		}

		if (files.length === 0) {
			return;
		}

		event.preventDefault();
		this.triggerUpload(files);
	}

	triggerUpload(files: (File | null)[]) {
		if (!files.length) {
			return;
		}

		if (!store.state.isConnected) {
			this.handleResponse({
				error: `You are currently disconnected, unable to initiate upload process.`,
			});

			return;
		}

		const maxFileSize = store.state.serverConfiguration?.fileUploadMaxFileSize || 0;

		for (const file of files) {
			if (!file) {
				continue;
			}

			if (maxFileSize > 0 && file.size > maxFileSize) {
				this.handleResponse({
					error: `File ${file.name} is over the maximum allowed size`,
				});

				continue;
			}

			this.fileQueue.push(file);
			this.addToBatch(file);
		}

		this.startNext();
	}

	// Asks for a token for the next file, unless an upload is going on
	startNext() {
		if (this.upload || this.fileQueue.length === 0 || !store.state.isConnected) {
			return;
		}

		this.upload = {stage: "token"};
		socket.emit("upload:auth");
	}

	// Upload progress traces the chat box's border; the outline is sized from the form each time
	addToBatch(file: File) {
		if (!this.batchActive) {
			this.batchActive = true;
			this.batchTotal = 0;
			this.batchDone = 0;
			this.batchFiles = 0;
			this.batchFilesDone = 0;
			this.progressValue = 0;
			this.showProgress();
		}

		this.batchTotal += file.size;
		this.batchFiles++;
		this.updateFileCount();
	}

	// "1/3" on the upload button while more than one file is in the batch
	updateFileCount() {
		const button = document.getElementById("upload");

		if (!button) {
			return;
		}

		// Counts finished files, so 3/3 shows as the batch completes; cleared when the ring fades
		if (this.batchFiles > 1) {
			button.dataset.uploadCount = `${this.batchFilesDone}/${this.batchFiles}`;
		} else {
			delete button.dataset.uploadCount;
		}
	}

	// A faint flash of the whole ring as each file in a batch lands
	pulseProgress() {
		const bar = this.uploadProgressbar;

		if (!bar) {
			return;
		}

		bar.classList.remove("upload-progressbar-pulse");
		// Restart the animation if the last pulse is still running
		void bar.getBoundingClientRect();
		bar.classList.add("upload-progressbar-pulse");
	}

	showProgress() {
		const bar = this.uploadProgressbar;

		if (!bar) {
			return;
		}

		if (this.progressDoneTimer) {
			clearTimeout(this.progressDoneTimer);
			this.progressDoneTimer = null;
		}

		const wasVisible = bar.classList.contains("upload-progressbar-visible");
		bar.classList.remove("upload-progressbar-done");
		bar.classList.add("upload-progressbar-visible");
		this.layoutProgress();

		if (!wasVisible) {
			this.progressTail = 0;
			this.progressTravelled = 0;
		}

		if (!this.progressFrame) {
			this.progressLastFrame = performance.now();
			this.progressFrame = requestAnimationFrame((t) => this.drawProgress(t));
		}
	}

	hideProgress() {
		if (this.progressDoneTimer) {
			clearTimeout(this.progressDoneTimer);
			this.progressDoneTimer = null;
		}

		if (this.progressFrame) {
			cancelAnimationFrame(this.progressFrame);
			this.progressFrame = 0;
		}

		this.uploadProgressbar?.classList.remove(
			"upload-progressbar-visible",
			"upload-progressbar-done",
			"upload-progressbar-pulse"
		);
		this.progressValue = 0;
		this.batchFiles = 0;
		this.updateFileCount();
	}

	setProgress(value: number) {
		this.progressValue = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
	}

	// Sizes the outline to the form and finds the bottom-left corner the comet starts from
	layoutProgress() {
		const bar = this.uploadProgressbar;
		const form = bar?.parentElement;

		if (!bar || !form || !bar.classList.contains("upload-progressbar-visible")) {
			return;
		}

		const style = getComputedStyle(form);
		const inset = 1;
		const width = Math.max(0, form.offsetWidth - inset * 2);
		const height = Math.max(0, form.offsetHeight - inset * 2);
		const radius = Math.min(
			Math.max(0, parseFloat(style.borderTopLeftRadius) - inset),
			width / 2,
			height / 2
		);

		bar.style.left = `-${style.borderLeftWidth}`;
		bar.style.top = `-${style.borderTopWidth}`;
		bar.setAttribute("width", `${form.offsetWidth}`);
		bar.setAttribute("height", `${form.offsetHeight}`);
		bar.querySelectorAll("rect").forEach((r) => {
			r.setAttribute("x", `${inset}`);
			r.setAttribute("y", `${inset}`);
			r.setAttribute("width", `${width}`);
			r.setAttribute("height", `${height}`);
			r.setAttribute("rx", `${radius}`);
		});

		// A rect's stroke starts at its top-left and runs clockwise; the comet starts from the
		// middle of the bottom-left corner instead, going up the left side, then across the top
		const straightW = width - radius * 2;
		const straightH = height - radius * 2;
		const arc = (Math.PI * radius) / 2;
		const perimeter = straightW * 2 + straightH * 2 + arc * 4;
		const pct = (length: number) => (perimeter ? (length / perimeter) * 100 : 0);
		this.progressStart = pct(straightW * 2 + straightH + arc * 2.5);
		this.progressPerimeter = perimeter;
		// Middle of each corner arc: top-right, bottom-right, bottom-left, top-left
		this.progressCorners = [
			pct(straightW + arc / 2),
			pct(straightW + straightH + arc * 1.5),
			this.progressStart,
			pct(perimeter - arc / 2),
		];
		// How far before and after a corner the comet slows, in pixels
		this.progressCornerEase = Math.max(24, radius * 2);
	}

	// Speed along the outline in %/ms: a smooth (Gaussian) dip around each corner, so the comet
	// eases into the turn and picks up again along the straights instead of moving like a metronome
	progressSpeed(position: number) {
		const lapMs = 2000;
		const base = 100 / lapMs;

		if (!this.progressPerimeter) {
			return base;
		}

		let nearest = 100;

		for (const corner of this.progressCorners) {
			const d = Math.abs(((((position - corner) % 100) + 150) % 100) - 50);
			nearest = Math.min(nearest, d);
		}

		const px = (nearest / 100) * this.progressPerimeter;
		const dip = Math.exp(-((px / this.progressCornerEase) ** 2));

		return base * (1 - 0.6 * dip);
	}

	// One comet circles the box while anything uploads. Its tail, light at the head and fading
	// down to the accent, grows with progress until it wraps the whole box at 100%
	drawProgress(now: number) {
		const bar = this.uploadProgressbar;

		if (!bar || !bar.classList.contains("upload-progressbar-visible")) {
			this.progressFrame = 0;
			return;
		}

		const dt = now - this.progressLastFrame;
		this.progressLastFrame = now;

		// Clamped so a backgrounded tab doesn't jump the comet when it comes back
		const step = Math.min(dt, 50);
		this.progressTravelled +=
			this.progressSpeed(this.progressStart + this.progressTravelled) * step;
		const travelled = this.progressTravelled;
		const target = Math.max(6, this.progressValue);
		this.progressTail += (target - this.progressTail) * Math.min(1, dt / 250);

		const reduceMotion = reducedMotion();
		// The tail draws out from the start corner on the first lap
		const tail = reduceMotion ? this.progressTail : Math.min(this.progressTail, travelled);
		const head = this.progressStart + (reduceMotion ? tail : travelled);

		// Every segment runs back from the head, each a step longer, so their faint strokes
		// stack into a fade: brightest at the head, thinning out down the tail
		const segments = bar.querySelectorAll<SVGRectElement>(".upload-progress-tail rect");
		const segment = tail / segments.length;

		segments.forEach((r, i) => {
			const length = Math.min(100, segment * (i + 1));
			r.style.strokeDasharray = `${length} ${100 - length}`;
			r.style.strokeDashoffset = `${-(head - length)}`;
		});

		const headDot = bar.querySelector<SVGRectElement>(".upload-progress-head");

		if (headDot) {
			headDot.style.strokeDashoffset = `${-(head - 0.6)}`;
		}

		this.progressFrame = requestAnimationFrame((t) => this.drawProgress(t));
	}

	// Close the loop, flare, then fade out
	completeProgress() {
		const bar = this.uploadProgressbar;

		if (!bar) {
			return;
		}

		this.setProgress(100);
		bar.classList.add("upload-progressbar-done");
		this.progressDoneTimer = setTimeout(() => this.hideProgress(), 900);
	}

	uploadNextFileInQueue(token: string) {
		if (this.upload?.stage !== "token") {
			return;
		}

		const file = this.fileQueue.shift();

		if (!file) {
			this.upload = null;
			return;
		}

		// Tell the server that we are still upload to this token
		// so it does not become invalidated and fail the upload.
		// This issue only happens if The Lounge is proxied through other software
		// as it may buffer the upload before the upload request will be processed by The Lounge.
		const keepAlive = setInterval(() => socket.emit("upload:ping", token), 40 * 1000);
		const upload: Upload = {stage: "preparing", file, keepAlive};
		this.upload = upload;

		if (
			store.state.settings.uploadCanvas &&
			file.type.startsWith("image/") &&
			!file.type.includes("svg") &&
			file.type !== "image/gif" &&
			// From the GIF picker: the canvas would keep only the first frame
			// of an animated WebP, and there's no metadata of the user's in it
			!this.onUploaded.has(file)
		) {
			this.renderImage(file, (newFile) => {
				// Aborted meanwhile
				if (this.upload !== upload) {
					return;
				}

				if (newFile) {
					this.performUpload(token, newFile);
				} else {
					this.finishUpload({error: `Couldn't strip the metadata from ${file.name}`});
				}
			});
		} else {
			this.performUpload(token, file);
		}
	}

	// Calls back without a file when the browser can't redraw the image
	renderImage(file: File, callback: (file: File | null) => void) {
		const fileReader = new FileReader();

		fileReader.onabort = () => callback(file);
		fileReader.onerror = () => fileReader.abort();

		fileReader.onload = () => {
			const img = new Image();

			img.onerror = () => callback(file);

			img.onload = () => {
				const canvas = document.createElement("canvas");
				canvas.width = img.width;
				canvas.height = img.height;
				const ctx = canvas.getContext("2d");

				if (!ctx) {
					callback(null);
					return;
				}

				ctx.drawImage(img, 0, 0);

				canvas.toBlob((blob) => {
					callback(blob && new File([blob], file.name));
				}, file.type);
			};

			// readAsDataURL always returns a string (data: URL)
			if (typeof fileReader.result === "string") {
				img.src = fileReader.result;
			} else {
				throw new Error("Expected string result from readAsDataURL");
			}
		};

		fileReader.readAsDataURL(file);
	}

	performUpload(token: string, file: File) {
		const upload = this.upload;

		if (!upload || upload.stage === "token") {
			return;
		}

		const uploadEndpoint = store.state.serverConfiguration?.allowFileUploadBackendSelection
			? store.state.settings.uploadTo
			: "new";
		const uploadProvider = UploadProviders.find((b) => b.id === uploadEndpoint)!;

		// The "custom" TTL option has no fixed duration of its own; substitute
		// the user-entered seconds value the server should actually use.
		const ttl =
			store.state.settings.uploadTTL === "custom"
				? (store.state.settings.uploadTTLCustom ?? "")
				: (store.state.settings.uploadTTL ?? "");

		const xhr = new XMLHttpRequest();
		upload.stage = "sending";
		upload.xhr = xhr;

		xhr.upload.addEventListener(
			"progress",
			(e) => {
				if (this.upload !== upload) {
					return;
				}

				const part = e.total ? e.loaded / e.total : 0;
				const sent = this.batchDone + part * upload.file.size;
				this.setProgress(
					this.batchTotal
						? (sent / this.batchTotal) * 100
						: ((this.batchFilesDone + part) / Math.max(1, this.batchFiles)) * 100
				);
			},
			false
		);

		xhr.onreadystatechange = () => {
			if (this.upload === upload && xhr.readyState === XMLHttpRequest.DONE) {
				let response;

				try {
					response = JSON.parse(xhr.responseText);
				} catch {
					// This is just a safe guard and should not happen if server doesn't throw any errors.
					// Browsers break the HTTP spec by aborting the request without reading any response data,
					// if there is still data to be uploaded. Servers will only error in extreme cases like bad
					// authentication or server-side errors.
					response = {
						error: `Upload aborted: ${xhr.statusText} (HTTP ${xhr.status})`,
					};
				}

				this.finishUpload(response);
			}
		};

		const formData = new FormData();

		// External provider credentials are sent as form fields rather than in the
		// URL so they do not end up in access logs. They must be appended before the
		// file, as the server validates them before accepting the file data.
		if (uploadProvider.id !== "new") {
			formData.append("apiKey", store.state.settings.uploadToken ?? "");

			if (uploadProvider.requiresURL) {
				formData.append("uploadURL", store.state.settings.uploadURL ?? "");
			}
		}

		formData.append("file", file);

		xhr.open(
			"POST",
			`uploads/${uploadEndpoint}/${encodeURIComponent(token)}${
				ttl ? `/${encodeURIComponent(ttl)}` : ""
			}`
		);
		xhr.send(formData);
	}

	// Ends the upload going on with what came of it, and goes on with the queue
	finishUpload(response: {error?: string; url?: string}) {
		const upload = this.upload;

		if (!upload || upload.stage === "token") {
			return;
		}

		clearInterval(upload.keepAlive);
		this.upload = null;

		try {
			this.handleResponse(response, upload.file);
		} finally {
			this.startNext();
		}
	}

	// `file` is the one that was uploaded. Errors about a file that was never
	// queued have none, and leave the upload in progress alone.
	handleResponse(response: {error?: string; url?: string}, file?: File) {
		if (file && this.batchActive) {
			this.batchDone += file.size;
			this.batchFilesDone++;

			if (this.fileQueue.length > 0) {
				this.setProgress(
					this.batchTotal
						? (this.batchDone / this.batchTotal) * 100
						: (this.batchFilesDone / this.batchFiles) * 100
				);
				this.updateFileCount();

				if (!response.error) {
					this.pulseProgress();
				}
			} else {
				this.batchActive = false;
				this.updateFileCount();

				if (response.error) {
					this.hideProgress();
				} else {
					this.completeProgress();
				}
			}
		}

		if (response.error) {
			store.commit("currentUserVisibleError", response.error);
			return;
		}

		const then = file && this.onUploaded.get(file);

		if (response.url && then) {
			then(new URL(response.url, location.toString()).toString());
		} else if (response.url) {
			this.insertUploadUrl(response.url);
		}
	}

	// Uploads like any other file, but hands the link to `then` instead of the input
	uploadThen(file: File, then: (url: string) => void) {
		this.onUploaded.set(file, then);
		this.triggerUpload([file]);
	}

	insertUploadUrl(url: string) {
		const fullURL = new URL(url, location.toString()).toString();
		const textbox = document.getElementById("input");

		if (!(textbox instanceof HTMLTextAreaElement)) {
			throw new Error("Could not find textbox in upload");
		}

		const initStart = textbox.selectionStart;

		// Get the text before the cursor, and add a space if it's not in the beginning
		const headToCursor = initStart > 0 ? textbox.value.substring(0, initStart) + " " : "";

		// Get the remaining text after the cursor
		const cursorToTail = textbox.value.substring(initStart);

		// Construct the value until the point where we want the cursor to be
		const textBeforeTail = headToCursor + fullURL + " ";

		updateCursor(textbox, textBeforeTail + cursorToTail);

		// Set the cursor after the link and a space
		textbox.selectionStart = textbox.selectionEnd = textBeforeTail.length;
	}

	// TODO: This is a temporary hack while Vue porting is finalized
	abort() {
		const upload = this.upload;
		this.upload = null;
		this.fileQueue = [];
		this.batchActive = false;
		this.updateFileCount();
		this.hideProgress();

		if (upload && upload.stage !== "token") {
			clearInterval(upload.keepAlive);
			upload.xhr?.abort();
		}
	}
}

const instance = new Uploader();

export default {
	abort: () => instance.abort(),
	initialize: () => instance.init(),
	mounted: () => instance.mounted(),
	unmounted: () => instance.unmounted(),
	triggerUpload: (files) => instance.triggerUpload(files),
	uploadThen: (file: File, then: (url: string) => void) => instance.uploadThen(file, then),
};

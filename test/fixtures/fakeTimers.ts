import sinon from "sinon";

// Vitest's worker gets its messages through process.nextTick. With that faked, a
// message that arrives during the test is dropped when the clock is restored, and
// the worker waits for it forever after its tests have passed.
export function useFakeTimers() {
	return sinon.useFakeTimers({toNotFake: ["nextTick", "queueMicrotask"]});
}

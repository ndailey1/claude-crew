// CREW_TEST=1: the app is being driven by a check or screenshot script. Such a run must never
// take the keyboard from whoever is typing in another window, so windows open without
// activating (showInactive), nothing calls focus(), and on macOS the app hides its dock icon,
// which also stops the system from activating it. Normal launches never set this.
export const testMode = process.env.CREW_TEST === '1'

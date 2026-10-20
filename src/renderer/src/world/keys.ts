// Which key presses are the map's to act on.

// Something open over the app (a dialog, a popover, the tour) has the keys.
export const overlayOpen = (): boolean =>
  !!document.querySelector('.modal-backdrop, .popover, .tour-layer')

// The map's menus (YES/NO, PLAY/LATER, talking to someone), the walk keys, P and a game's
// controls only answer keys meant for the map: the focus has to be on the page itself (the
// body) or inside the map's screen, and nothing may be open over the app. A focused button or
// field elsewhere keeps its own keys, so Enter on "Deny" in Comms or Escape in a popover
// never also says YES or NO on the map.
export function mapHasKeys(): boolean {
  const el = document.activeElement
  const onMap = !el || el === document.body || !!el.closest('.cam-screen')
  return onMap && !overlayOpen()
}

// A text field, dropdown or editable area has the keys typed into it.
export const typingIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLInputElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLElement && target.isContentEditable)

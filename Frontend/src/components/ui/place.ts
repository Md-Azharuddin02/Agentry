/** Puts a fixed popover under its anchor, or above when there is no room, kept inside the viewport. */
export function place(popover: HTMLElement, anchor: HTMLElement) {
  const gap = 4;
  const edge = 8;
  const a = anchor.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = popover;
  const below = a.bottom + gap;
  const top = below + height > window.innerHeight - edge ? a.top - gap - height : below;
  popover.style.top = `${Math.max(edge, top)}px`;
  popover.style.left = `${Math.max(edge, Math.min(a.left, window.innerWidth - width - edge))}px`;
}

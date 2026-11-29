/** WebKit scrolls a focused element into view on a timer after `focus()`, moving the page under a tab that is already in sight. */
export function focusesWithoutScrolling(element: HTMLElement): () => void {
  element.focus = (options?: FocusOptions) => {
    HTMLElement.prototype.focus.call(element, {
      ...options,
      preventScroll: true,
    });
  };
  return () => {
    Reflect.deleteProperty(element, "focus");
  };
}

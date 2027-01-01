const APP_NAVIGATION = "[data-app-navigation]";

function isAcross(element: HTMLElement, tabBar: Element): boolean {
  const box = element.getBoundingClientRect();
  const bar = tabBar.getBoundingClientRect();
  return box.left < bar.right && box.right > bar.left;
}

/** Says whether the app's tab bar reaches over an element's column, again each time the element, its row or the bar changes size. */
export function watchTabBarReach(
  element: HTMLElement,
  onChange: (isUnder: boolean) => void,
): (() => void) | undefined {
  const tabBar = document.querySelector(APP_NAVIGATION);
  if (tabBar === null) {
    return undefined;
  }
  const report = (): void => {
    onChange(isAcross(element, tabBar));
  };
  report();
  const resizes = new ResizeObserver(report);
  for (const sized of [tabBar, element, element.parentElement]) {
    if (sized !== null) {
      resizes.observe(sized);
    }
  }
  return () => {
    resizes.disconnect();
  };
}

interface LinkRouting {
  readonly "data-sveltekit-reset": "false" | undefined;
}

/** The router takes the focus off the page whenever it follows a link, though one to the page already shown leaves in place what was focused meanwhile. */
export function pageShownLink(
  href: string,
  shown: Pick<URL, "pathname">,
): LinkRouting {
  return {
    "data-sveltekit-reset": href === shown.pathname ? "false" : undefined,
  };
}

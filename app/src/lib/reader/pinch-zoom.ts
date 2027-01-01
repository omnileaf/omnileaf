const SCALE_LOCKS = new Set(["maximum-scale", "user-scalable"]);

function withoutScaleLocks(content: string): string {
  return content
    .split(",")
    .filter((setting) => !SCALE_LOCKS.has(setting.split("=")[0]?.trim() ?? ""))
    .join(",");
}

/** Sets how far the page may be zoomed and has the browser lay it out at once, for which something in it must have changed, as Chromium holds to new limits only from its next layout. */
function limitScale(viewport: HTMLMetaElement, content: string): void {
  viewport.content = content;
  const added = document.createElement("div");
  document.body.append(added);
  added.getBoundingClientRect();
  added.remove();
}

/** Lets the page be pinched to zoom while the reader is open, and returns what locks the interface's scale again. */
export function allowPinchZoom(): () => void {
  const root = document.documentElement;
  const viewport = document.querySelector<HTMLMetaElement>(
    'meta[name="viewport"]',
  );
  const locked = viewport?.content;
  root.dataset.pinchZoom = "";
  if (viewport !== null && locked !== undefined) {
    limitScale(viewport, withoutScaleLocks(locked));
  }
  return () => {
    delete root.dataset.pinchZoom;
    if (viewport !== null && locked !== undefined) {
      limitScale(viewport, locked);
    }
  };
}

/** Settles a pinched page back to its fitted size by locking the scale for a frame, as the webview has no call to reset a pinch. */
export function fitPinch(): void {
  const viewport = document.querySelector<HTMLMetaElement>(
    'meta[name="viewport"]',
  );
  if (viewport === null) {
    return;
  }
  const allowed = viewport.content;
  limitScale(viewport, `${allowed}, maximum-scale=1`);
  requestAnimationFrame(() => {
    if (document.documentElement.dataset.pinchZoom !== undefined) {
      limitScale(viewport, allowed);
    }
  });
}

import type { IpcErrorCode } from "#lib/ipc/bindings.ts";

/** Why the page or picture placed can never be the cover, so that another has to be chosen. */
export type CoverRefusal = "pictureGone" | "pageGone" | "pageUnsupported";

export function coverRefusalOf(code: IpcErrorCode): CoverRefusal | undefined {
  switch (code) {
    case "pickedPictureGone":
      return "pictureGone";
    case "coverPageGone":
      return "pageGone";
    case "coverPageUnsupported":
      return "pageUnsupported";
    default:
      return undefined;
  }
}

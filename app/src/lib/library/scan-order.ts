import type { FolderOrderOffer } from "./folder-order-offers.ts";

/** The reading order asked for in place of the progress once the scan has ended. */
export interface ScanOrder {
  readonly isAwaited: () => boolean;
  readonly offer: () => FolderOrderOffer | undefined;
  readonly nameOf: (offer: FolderOrderOffer) => string;
  readonly onOffered: (offer: FolderOrderOffer) => void;
  readonly onChoose: (offer: FolderOrderOffer) => void;
  readonly onSkip: (offer: FolderOrderOffer) => void;
}

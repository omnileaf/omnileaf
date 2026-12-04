import {
  backdropOpacity,
  dragStartFrom,
  isDismissed,
  sheetOffset,
} from "./drag";

interface Press {
  readonly pointerId: number;
  readonly canExpand: boolean;
  readonly x: number;
  readonly y: number;
  readonly atMs: number;
}

const PRIMARY_BUTTON = 0;
const EXPAND_TRAVEL_PX = 32;

export class SheetDrag {
  offset = $state(0);
  isDragging = $state(false);
  #sheetHeight = $state(1);
  #press: Press | undefined;

  constructor(
    private readonly onDismiss: () => void,
    private readonly onExpand: () => void,
  ) {}

  get backdropOpacity(): number {
    return backdropOpacity(this.offset, this.#sheetHeight);
  }

  pressed(event: PointerEvent, sheet: HTMLElement, canExpand: boolean): void {
    if (!event.isPrimary || event.button !== PRIMARY_BUTTON) {
      return;
    }
    this.#press = {
      pointerId: event.pointerId,
      canExpand,
      x: event.clientX,
      y: event.clientY,
      atMs: performance.now(),
    };
    this.#sheetHeight = sheet.getBoundingClientRect().height;
  }

  moved(event: PointerEvent, sheet: HTMLElement): void {
    const press = this.#press;
    if (press?.pointerId !== event.pointerId) {
      return;
    }
    const travel = { x: event.clientX - press.x, y: event.clientY - press.y };
    if (!this.isDragging) {
      const start = dragStartFrom(travel, event.pointerType);
      if (start === "abandoned") {
        this.#press = undefined;
      }
      if (start !== "dragging") {
        return;
      }
      this.isDragging = true;
      sheet.setPointerCapture(event.pointerId);
    }
    this.offset = press.canExpand ? travel.y : sheetOffset(travel.y);
  }

  released(event: PointerEvent): void {
    const press = this.#press;
    if (press?.pointerId !== event.pointerId) {
      return;
    }
    const isExpanding = press.canExpand && this.offset <= -EXPAND_TRAVEL_PX;
    const isClosing = isDismissed({
      offset: this.offset,
      sheetHeight: this.#sheetHeight,
      elapsedMs: performance.now() - press.atMs,
    });
    this.cancelled();
    if (isClosing) {
      this.onDismiss();
    } else if (isExpanding) {
      this.onExpand();
    }
  }

  cancelled(event?: PointerEvent): void {
    if (event !== undefined && event.pointerId !== this.#press?.pointerId) {
      return;
    }
    this.#press = undefined;
    this.isDragging = false;
    this.offset = 0;
  }
}

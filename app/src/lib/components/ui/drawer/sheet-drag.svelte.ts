import {
  backdropOpacity,
  dragStartFrom,
  isDismissed,
  sheetOffset,
} from "./drag";

type SheetGesture = "dismiss" | "captured-dismiss" | "captured-expand";

interface Press {
  readonly pointerId: number;
  readonly gesture: SheetGesture;
  readonly x: number;
  readonly y: number;
  readonly atMs: number;
}

const PRIMARY_BUTTON = 0;
const EXPAND_TRAVEL_PX = 32;

export type DragEnd = "returning" | "closing";

export class SheetDrag {
  offset = $state(0);
  isDragging = $state(false);
  ended = $state<DragEnd>();
  #sheetHeight = $state(1);
  #press: Press | undefined;

  constructor(
    private readonly onDismiss: () => void,
    private readonly onExpand: () => void,
    private readonly closingShare: () => number | undefined = () => undefined,
  ) {}

  get backdropOpacity(): number {
    return backdropOpacity(this.offset, this.#sheetHeight);
  }

  pressed(
    event: PointerEvent,
    sheet: HTMLElement,
    gesture: SheetGesture,
  ): void {
    if (!event.isPrimary || event.button !== PRIMARY_BUTTON) {
      return;
    }
    this.#press = {
      pointerId: event.pointerId,
      gesture,
      x: event.clientX,
      y: event.clientY,
      atMs: performance.now(),
    };
    this.#sheetHeight = sheet.getBoundingClientRect().height;
    if (gesture !== "dismiss" && event.target instanceof Element) {
      event.target.setPointerCapture(event.pointerId);
    }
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
        if (press.gesture !== "dismiss" && event.target instanceof Element) {
          event.target.releasePointerCapture(event.pointerId);
        }
      }
      if (start !== "dragging") {
        return;
      }
      this.isDragging = true;
      sheet.setPointerCapture(event.pointerId);
    }
    this.offset =
      press.gesture === "captured-expand" ? travel.y : sheetOffset(travel.y);
  }

  released(event: PointerEvent): void {
    const press = this.#press;
    if (press?.pointerId !== event.pointerId) {
      return;
    }
    const isExpanding =
      press.gesture === "captured-expand" && this.offset <= -EXPAND_TRAVEL_PX;
    const isClosing = isDismissed(
      {
        offset: this.offset,
        sheetHeight: this.#sheetHeight,
        elapsedMs: performance.now() - press.atMs,
      },
      this.closingShare(),
    );
    const wasMoved = this.isDragging && this.offset !== 0;
    this.cancelled();
    if (isClosing) {
      this.ended = "closing";
      this.onDismiss();
    } else if (isExpanding) {
      this.onExpand();
    } else if (wasMoved) {
      this.ended = "returning";
    }
  }

  settled(): void {
    if (this.ended === "returning") {
      this.ended = undefined;
    }
  }

  cancelled(event?: PointerEvent): void {
    if (event !== undefined && event.pointerId !== this.#press?.pointerId) {
      return;
    }
    this.#press = undefined;
    this.isDragging = false;
    this.offset = 0;
    this.ended = undefined;
  }
}

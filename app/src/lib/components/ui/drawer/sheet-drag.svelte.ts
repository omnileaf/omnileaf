import {
  backdropOpacity,
  dragStartFrom,
  isDismissed,
  sheetOffset,
} from "./drag";

interface Press {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly atMs: number;
}

const PRIMARY_BUTTON = 0;
const NO_BUTTONS = 0;

export type DragEnd = "returning" | "closing";

export class SheetDrag {
  offset = $state(0);
  isDragging = $state(false);
  ended = $state<DragEnd>();
  #sheetHeight = $state(1);
  #press: Press | undefined;

  constructor(
    private readonly onDismiss: () => void,
    private readonly closingShare: () => number | undefined = () => undefined,
  ) {}

  get backdropOpacity(): number {
    return backdropOpacity(this.offset, this.#sheetHeight);
  }

  pressed(event: PointerEvent, sheet: HTMLElement): void {
    if (!event.isPrimary || event.button !== PRIMARY_BUTTON) {
      return;
    }
    if (this.isDragging) {
      this.cancelled();
    }
    this.#press = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      atMs: event.timeStamp,
    };
    this.#sheetHeight = sheet.getBoundingClientRect().height;
  }

  moved(event: PointerEvent, sheet: HTMLElement): void {
    const press = this.#press;
    if (press?.pointerId !== event.pointerId) {
      return;
    }
    if (event.buttons === NO_BUTTONS) {
      this.cancelled();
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
    this.offset = sheetOffset(travel.y);
  }

  released(event: PointerEvent): void {
    const press = this.#press;
    if (press?.pointerId !== event.pointerId) {
      return;
    }
    const isClosing = isDismissed(
      {
        offset: this.offset,
        sheetHeight: this.#sheetHeight,
        elapsedMs: event.timeStamp - press.atMs,
      },
      this.closingShare(),
    );
    const wasMoved = this.isDragging && this.offset !== 0;
    this.cancelled();
    if (isClosing) {
      this.ended = "closing";
      this.onDismiss();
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

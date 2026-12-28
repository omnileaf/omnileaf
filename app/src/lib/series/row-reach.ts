/** WebKit finds a row that has just finished sliding back where its slide began, so whether a row is open, and not where it is drawn, decides whether a press reaches the row or the actions under it. */
export const OUT_OF_REACH = "pointer-events-none";

export function isPressOn(event: Event, part: Element | undefined): boolean {
  return event.target instanceof Node && part?.contains(event.target) === true;
}

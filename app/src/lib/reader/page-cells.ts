import type { Snippet } from "svelte";

import type { Spread } from "./spreads";

export interface PageCell {
  readonly spread: Spread;
  readonly offset: number;
}

export interface SpreadsInView {
  readonly at: number;
  readonly low: number;
  readonly high: number;
  readonly reach: number;
}

function isNearView(index: number, inView: SpreadsInView): boolean {
  return (
    index >= inView.low - inView.reach && index <= inView.high + inView.reach
  );
}

export function cellsAround(
  spreads: readonly Spread[],
  inView: SpreadsInView,
  kept: readonly number[],
): PageCell[] {
  const isKept = (spread: Spread, index: number): boolean =>
    isNearView(index, inView) || spread.some((page) => kept.includes(page));
  return spreads
    .map((spread, index) => ({ spread, index }))
    .filter(({ spread, index }) => isKept(spread, index))
    .map(({ spread, index }) => ({ spread, offset: index - inView.at }));
}

export interface EdgeView {
  readonly isCurrent: boolean;
  readonly isOnScreen: boolean;
}

export interface EdgePage {
  readonly at: number;
  /** Whether what it stands for is about to take its place, so a turn onto it holds for that a moment as it does for a page. */
  readonly isAboutToArrive?: boolean;
  readonly page: Snippet<[EdgeView]>;
}

export interface EdgeCell {
  readonly at: number;
  readonly offset: number;
}

export function edgesAround(
  ats: readonly number[],
  inView: SpreadsInView,
): EdgeCell[] {
  return ats
    .filter((at) => isNearView(at, inView))
    .map((at) => ({ at, offset: at - inView.at }));
}

export interface PagesState {
  readonly isReady: (index: number) => boolean;
  readonly isDrawn: (index: number) => boolean;
}

export interface DrawnSpread {
  readonly drawn: Spread | undefined;
  readonly isAtRest: boolean;
}

export function isSameSpread(one: Spread, other: Spread): boolean {
  return (
    one.length === other.length &&
    one.every((index, place) => other[place] === index)
  );
}

function targetOf(cells: readonly PageCell[]): PageCell | undefined {
  return cells.find(({ offset }) => offset === 0);
}

export function drawnAfter(
  cells: readonly PageCell[],
  drawn: Spread | undefined,
  { isReady, isDrawn }: PagesState,
): Spread | undefined {
  const target = targetOf(cells);
  if (target === undefined || !target.spread.every(isReady)) {
    return drawn;
  }
  return target.spread.every(isDrawn) ? target.spread : undefined;
}

export function isKeepingAPage(
  cells: readonly PageCell[],
  drawn: Spread | undefined,
  { isReady }: PagesState,
): boolean {
  const target = targetOf(cells);
  return (
    drawn !== undefined &&
    target !== undefined &&
    !target.spread.every(isReady) &&
    !isSameSpread(drawn, target.spread)
  );
}

export function spreadToHold(
  cells: readonly PageCell[],
  { drawn, isAtRest }: DrawnSpread,
  pagesState: PagesState,
): Spread | undefined {
  if (
    !isAtRest ||
    drawn === undefined ||
    !isKeepingAPage(cells, drawn, pagesState) ||
    !drawn.every(pagesState.isDrawn)
  ) {
    return undefined;
  }
  return cells.find(({ spread }) => isSameSpread(spread, drawn))?.spread;
}

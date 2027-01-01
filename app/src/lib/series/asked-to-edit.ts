let askedFor: string | undefined;

export function askToEditDetails(seriesId: string): void {
  askedFor = seriesId;
}

/** Answers once, so going back to the series later opens no editor. */
export function takeAskToEditDetails(seriesId: string): boolean {
  const isAsked = askedFor === seriesId;
  askedFor = undefined;
  return isAsked;
}

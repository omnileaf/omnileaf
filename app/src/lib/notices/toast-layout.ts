import { laysOutAgain } from "./lays-out-again";
import { fillsItsRoom } from "./tall-notice";

const ACTION_UNDER_WORDS = "data-action-under-words";

function heightWanted(card: HTMLElement): number {
  return fillsItsRoom(card) ? card.scrollHeight : card.offsetHeight;
}

function layOut(card: HTMLElement): void {
  card.removeAttribute(ACTION_UNDER_WORDS);
  const besideWords = heightWanted(card);
  card.setAttribute(ACTION_UNDER_WORDS, "");
  if (heightWanted(card) >= besideWords) {
    card.removeAttribute(ACTION_UNDER_WORDS);
  }
}

/** Puts a notice's action under its words when that makes the notice shorter, as a long action beside large words leaves them a letter a line. */
export const putsActionUnderCrowdedWords = laysOutAgain(layOut);

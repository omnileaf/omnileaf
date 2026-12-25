export type AnswerStatus = "ok" | "error";

/** Tells whether to take an answer about something a page reads again and again: not once a read begun later has already given one, since answers can come out of order, nor once the page is gone. */
export class NewestRead {
  #begun = 0;
  #answered = 0;
  #isOver = false;

  begin(): (answer: { readonly status: AnswerStatus }) => boolean {
    const read = ++this.#begun;
    return ({ status }) => {
      if (this.#isOver || read < this.#answered) {
        return false;
      }
      if (status === "ok") {
        this.#answered = read;
      }
      return true;
    };
  }

  end(): void {
    this.#isOver = true;
  }
}

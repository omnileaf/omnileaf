import type { AfterNavigate } from "$app/navigation";

interface Entry {
  readonly path: string;
  readonly depth: number;
}

/** The pages in the history up to where the browser stands, each with the depth its entry was stamped with. */
export class HistoryEntries {
  #known: readonly Entry[] = [];
  readonly #arrivals = new Set<() => void>();

  constructor(private readonly depth: () => number) {}

  get paths(): readonly string[] {
    return this.#reached().map(({ path }) => path);
  }

  record(navigation: Pick<AfterNavigate, "type" | "to">): void {
    const path = navigation.to?.url.pathname;
    if (path === undefined) {
      return;
    }
    if (navigation.type === "enter") {
      this.restartFrom(path);
      return;
    }
    const depth = this.depth();
    const beneath = this.#known.filter((entry) => entry.depth < depth);
    const ahead =
      navigation.type === "popstate"
        ? this.#known.filter((entry) => entry.depth > depth)
        : [];
    this.#known = [...beneath, { path, depth }, ...ahead];
  }

  /** Tells of every page a move ends on, the reader among them, where the app's shell is gone and hears of none. */
  onArrival(run: () => void): () => void {
    this.#arrivals.add(run);
    return () => {
      this.#arrivals.delete(run);
    };
  }

  tellOfArrival(): void {
    for (const run of [...this.#arrivals]) {
      run();
    }
  }

  restartFrom(path: string): void {
    this.#known = [{ path, depth: this.depth() }];
  }

  depthBehind(pages: number): number {
    return this.#reached().at(-1 - pages)?.depth ?? this.depth() - pages;
  }

  #reached(): readonly Entry[] {
    const depth = this.depth();
    return this.#known.filter((entry) => entry.depth <= depth);
  }
}

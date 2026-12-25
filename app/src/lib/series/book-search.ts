export function booksMatching<Book>(
  books: readonly Book[],
  namesOf: (book: Book) => readonly string[],
  search: string,
  locale: string,
): readonly Book[] {
  const wanted = search.trim().toLocaleLowerCase(locale);
  if (wanted === "") {
    return books;
  }
  return books.filter((book) =>
    namesOf(book).some((name) =>
      name.toLocaleLowerCase(locale).includes(wanted),
    ),
  );
}

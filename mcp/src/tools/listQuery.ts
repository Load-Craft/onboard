// The text filter of the chat lists (`query` of `scenario_list` and of the lists of
// `process_get_status`): case and accents are ignored, the way a person types a name. It filters
// rows a tool already read; it asks the backend nothing.

/** Letters that have no decomposition into a base letter and an accent. */
const STROKED: Readonly<Record<string, string>> = { ł: 'l', đ: 'd', ø: 'o' };

/** The text lowercased, accents dropped, so that two spellings of one name compare equal. */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[łđø]/gu, (letter) => STROKED[letter] ?? letter);
}

/** Whether any of the texts holds the query (a phrase, the spaces around it dropped). */
export function matchesQuery(query: string, texts: readonly string[]): boolean {
  const needle = foldText(query.trim());
  return texts.some((text) => foldText(text).includes(needle));
}

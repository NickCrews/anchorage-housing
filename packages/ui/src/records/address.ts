const KEEP = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'AK', 'PO', 'US', 'LLC']);

/** '736 E 19TH AVE #4B' as '736 E 19th Ave #4B', and a unit that is a name, '#CABIN', as '#Cabin'. Text that is not all capitals is left alone. */
export function titleCaseAddress(text: string): string {
  if (/[a-z]{2}/.test(text.replace(/Unit:/g, ''))) return text;
  return text.replaceAll('_', ' ').replace(/(#\s*)?[A-Z0-9']+/g, (word, unit: string | undefined, at: number) => {
    if (unit && /^#\s*[A-Z']{4,}$/.test(word)) return word.slice(0, unit.length + 1) + word.slice(unit.length + 1).toLowerCase();
    if (unit || KEEP.has(word)) return word;
    // A state before its ZIP code.
    if (/^[A-Z]{2} \d{5}/.test(text.slice(at))) return word;
    if (/^\d+(ST|ND|RD|TH)$/.test(word)) return word.toLowerCase();
    return /^[A-Z']+$/.test(word) ? word[0]! + word.slice(1).toLowerCase() : word;
  });
}

/** A registered address without its city, state and ZIP, and with its unit as '#B': '1415 P St #B' for '1415 P ST, Unit:APT B, ANCHORAGE, AK 99501'. */
export const shortAddress = (text: string): string =>
  titleCaseAddress(
    text
      .replace(/,?\s*(Anchorage|Girdwood|Eagle River|Chugiak|Indian|Bird Creek)?,?\s*\b(AK|Alaska)\b,?\s*(\d{5}(-\d{4})?)?\s*$/i, '')
      .replace(/,?\s*Unit:\s*(?:[A-Z]+\s+)?([A-Z0-9-]+)\s*$/i, ' #$1'),
  );

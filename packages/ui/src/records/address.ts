const KEEP = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'AK', 'PO', 'US', 'LLC']);

/** '736 E 19TH AVE #4B' as '736 E 19th Ave #4B'. Text that is not all capitals is left alone. */
export function titleCaseAddress(text: string): string {
  if (/[a-z]{2}/.test(text.replace(/Unit:/g, ''))) return text;
  return text.replaceAll('_', ' ').replace(/(#\s*)?[A-Z0-9']+/g, (word, unit: string | undefined, at: number) => {
    if (unit || KEEP.has(word)) return word;
    // A state before its ZIP code.
    if (/^[A-Z]{2} \d{5}/.test(text.slice(at))) return word;
    if (/^\d+(ST|ND|RD|TH)$/.test(word)) return word.toLowerCase();
    return /^[A-Z']+$/.test(word) ? word[0]! + word.slice(1).toLowerCase() : word;
  });
}

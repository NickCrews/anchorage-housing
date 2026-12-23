/**
 * The notes in the entity record (`entities/*.csv`), which say what each link
 * rests on, in words for the site's readers.
 */

/** Notes the review scripts write, many times each, and what each says. */
const SCRIPTED: [note: RegExp, says: string][] = [
  [/(; )?shares a mailing address or a name with the owner of a Girdwood STR parcel/, ''],
  [/^owner group:\s*/, ''],
  [/^the people the owner name lists$/, 'The owner name lists them.'],
  [/^trust names sharing a word$/, 'The names of the trust share a distinctive word.'],
  [/^owner named on the parcel$/, 'It is the owner name on the parcel.'],
  [/^the voter of this name at the owner's mailing address$/, "The voter list has one voter of this name, at the owner's mailing address."],
  [/^voter: (.+)$/, 'The voter list has a voter of this name: $1.'],
  [/^((?:Member|Shareholder|General Partner|Limited Partner|Owner|Manager|Director|President|Vice President|Secretary|Treasurer)[\w ,]*) in state entity (?=\d)/, 'Named as $1 in the State filing '],
  [/\bstate entity (?=\d)/g, 'State filing '],
  [/\bresidence_is_mailing\b/, 'they live where this person gets mail'],
  [/\bmailing_is_mailing\b/, 'they get mail at the same address'],
  [/\bowns_residence\b/, 'they live at a home this person owns'],
  [/^registrant trade name on this owner group's parcels only$/, "The name is only on registrations of this owner's parcels."],
];

const STREET = 'St|Ave|Dr|Rd|Cir|Ln|Ct|Pl|Way|Loop|Blvd|Hwy|Pkwy|Ter';
const ADDRESS = new RegExp(String.raw`\bP\.?\s?O\.? B(?:ox|OX) \w+|\b\d+ (?:[A-Z0-9][\w'.]* ){1,4}(?:${STREET})\b\.?(?: (?:#|Unit |Apt )\w+)?`, 'g');

/** The note without any street address or post office box: the site says where people are only by council or city. */
const withoutAddresses = (note: string) => note.replace(ADDRESS, '[address]');

/** What a note says to a reader, as a sentence; '' when it gives no reason beyond the name. */
export function evidenceText(note: string): string {
  const said = SCRIPTED.reduce((text, [pattern, says]) => text.replace(pattern, says), withoutAddresses(note)).trim();
  return said && `${said[0]!.toUpperCase()}${said.slice(1)}${said.endsWith('.') ? '' : '.'}`;
}

/** A State filing's number in a note, after the words that introduce it. */
const CITED = /(State filing )(\d+[A-Z]?)/gi;

/** A note cut at the State filings it cites, to link them: text, number, text, number, text. */
export function cutAtFilings(text: string): { text: string; filing?: string }[] {
  const parts: { text: string; filing?: string }[] = [];
  let from = 0;
  for (const match of text.matchAll(CITED)) {
    const start = match.index + match[1]!.length;
    parts.push({ text: text.slice(from, start) }, { text: match[2]!, filing: match[2]! });
    from = start + match[2]!.length;
  }
  return [...parts, { text: text.slice(from) }];
}

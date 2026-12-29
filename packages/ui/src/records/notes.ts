/**
 * The notes on people and organizations (`curated/names/*.csv`), which say what each link
 * rests on, in words for the site's readers.
 */

/** What ties a person to a listing, in the words of `docs/research/entities/review_hosts.ts`. */
const TIES: Record<string, string> = {
  owner: 'own the dwelling',
  registrant: 'registered it',
  official: "are named in the State filing of the company that owns or registered it",
  licensee: 'hold the business license under the name it is registered to',
  'shared surname and mail': "share an owner's surname and mailing address",
  resident: "live at an owner's mailing address",
};

/** Notes the review scripts write, many times each, and what each says. */
const SCRIPTED: [note: RegExp, says: string | ((...found: string[]) => string)][] = [
  [
    /^the one person of the host's first name behind its listings\. ([^:;]+): ([a-z, ]+) of (\d+) of (\d+) listings$/,
    (_, name, ties, n, all) => `Of the people tied to this host's listings, only ${name} has its first name. For ${n} of its ${all} listing${all === '1' ? '' : 's'}, they ${ties!.split(', ').map((tie) => TIES[tie] ?? tie).join(' or ')}.`,
  ],
  [/^company name; state entity (\w+)$/, "It is the company's name in State filing $1."],
  [/^company name$/, "It is the company's name."],
  [/(; )?shares a mailing address or a name with the owner of a Girdwood STR parcel/, ''],
  [/^owner group:\s*/, ''],
  [/^the people the owner name lists$/, "The Muni's owner name includes this person."],
  [/^trust names sharing a word$/, 'The names of the trust share a distinctive word.'],
  [/^owner named on the parcel$/, 'It is the owner name on the parcel.'],
  [/^the voter of this name at the owner's mailing address$/, "The voter list has one voter of this name, at the owner's mailing address."],
  [/^voter: (.+)$/, 'The voter list has a voter of this name: $1.'],
  [/^((?:Member|Shareholder|General Partner|Limited Partner|Owner|Manager|Director|President|Vice President|Secretary|Treasurer)[\w ,]*) in state entity (?=\d)/, 'Named as $1 in the State filing '],
  [/\bstate entity (?=\d)/g, 'State filing '],
  [/\bresidence_is_mailing\b/, 'they live where this person gets mail'],
  [/\bmailing_is_mailing\b/, 'they get mail at the same address'],
  [/\bowns_residence\b/, 'they live at a dwelling this person owns'],
  [/\btwo or more owner groups\b/, 'two or more owners'],
  [/^registrant trade name on this owner group's parcels only$/, "The name is only on registrations of this owner's parcels."],
];

const STREET = 'St|Ave|Dr|Rd|Cir|Ln|Ct|Pl|Way|Loop|Blvd|Hwy|Pkwy|Ter';
const ADDRESS = new RegExp(String.raw`\bP\.?\s?O\.? B(?:ox|OX) \w+|\b\d+ (?:[A-Z0-9][\w'.]* ){1,4}(?:${STREET})\b\.?(?: (?:#|Unit |Apt )\w+)?`, 'g');

/** The note without any street address or post office box: the site says where people are only by council or city. */
const withoutAddresses = (note: string) => note.replace(ADDRESS, 'an address we leave out');

/** What a note says to a reader, as a sentence; '' when it gives no reason beyond the name. */
export function evidenceText(note: string): string {
  const said = SCRIPTED.reduce((text, [pattern, says]) => text.replace(pattern, says as string), withoutAddresses(note)).trim();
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

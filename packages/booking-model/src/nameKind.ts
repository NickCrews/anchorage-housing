/**
 * Whether a name is a company's or a trust's, by its words, such as LLC or
 * REVOCABLE. A name with none of them may be a person, a church or an agency.
 * The patterns work in both DuckDB and JavaScript, on names in capitals.
 */
export const COMPANY_WORDS = '\\b(LLC|L L C|INC|CORP|CORPORATION|CO|COMPANY|LP|LLP|LTD|PARTNERS|PARTNERSHIP|HOLDINGS|PROPERTIES|ENTERPRISES|INVESTMENTS|ASSN|ASSOCIATION|GROUP)\\b';
export const TRUST_WORDS = '\\b(TRUST|TRST|TR|TRUSTEE|TRUSTEES|REVOCABLE|LIVING TR)\\b';

const company = new RegExp(COMPANY_WORDS);
const trust = new RegExp(TRUST_WORDS);

/** The kind a name gives away, or null when it has no such word. */
export const nameKind = (name: string): 'company' | 'trust' | null => {
  const words = name.toUpperCase().replaceAll('.', '');
  return company.test(words) ? 'company' : trust.test(words) ? 'trust' : null;
};

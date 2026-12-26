/**
 * The CSV the hand-maintained files use: a header row, comma-separated, fields
 * quoted with '"' when they hold a comma, quote, newline or surrounding
 * space, quotes doubled. Every value is text; an empty field is ''.
 */

export type CsvRow = Record<string, string>;

/** Parse `text` into rows keyed by the header. Throws on a row with the wrong number of fields. */
export function parseCsv(text: string): { header: string[]; rows: CsvRow[] } {
  const records = splitRecords(text);
  const header = records.shift();
  if (header === undefined) return { header: [], rows: [] };
  const rows = records.map((fields, index) => {
    if (fields.length !== header.length) {
      throw new Error(`line ${index + 2}: ${fields.length} fields, header has ${header.length}`);
    }
    return Object.fromEntries(header.map((name, i) => [name, fields[i] ?? '']));
  });
  return { header, rows };
}

/** A field's value, or null when it is empty or only whitespace. */
export const blank = (value: string): string | null => (value.trim() === '' ? null : value);

function splitRecords(text: string): string[][] {
  const records: string[][] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let any = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      quoted = true;
      any = true;
    } else if (c === ',') {
      fields.push(field);
      field = '';
      any = true;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      if (any || field !== '') {
        fields.push(field);
        records.push(fields);
      }
      fields = [];
      field = '';
      any = false;
    } else {
      field += c;
      any = true;
    }
  }
  if (quoted) throw new Error('unterminated quoted field');
  if (any || field !== '') {
    fields.push(field);
    records.push(fields);
  }
  return records;
}

function quote(value: string): string {
  return /[",\n\r]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** One CSV line, without the newline, with `header`'s fields in order. */
export function formatCsvRow(header: readonly string[], row: Readonly<Record<string, string | null | undefined>>): string {
  return header.map((name) => quote(row[name] ?? '')).join(',');
}

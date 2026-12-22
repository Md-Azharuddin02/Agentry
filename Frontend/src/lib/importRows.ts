import type { ImportRow } from '@agentry/shared';

/** Splits pasted spreadsheet cells (tabs) or CSV text (commas or semicolons), honouring quoted cells. */
function parseCells(text: string): string[][] {
  const firstLine = text.split('\n', 1)[0] ?? '';
  const separator = ['\t', ';'].find((s) => firstLine.includes(s)) ?? ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (char === separator) endCell();
    else if (char === '\n') endRow();
    else if (char !== '\r') cell += char;
  }
  endRow();
  return rows;
}

const HEADERS: Record<keyof ImportRow, RegExp> = {
  name: /^(full |streamer |creator )?name$|^streamer$|^creator$/i,
  email: /^e-?mail( address)?$/i,
  discord: /^discord( (id|name|username|handle))?$/i,
  notes: /^notes?$|^comments?$/i,
};
const FIELDS = Object.keys(HEADERS) as (keyof ImportRow)[];

/** Uses the header row when there is one; otherwise reads name, email, Discord, notes in that order. */
export function parseImport(text: string): ImportRow[] {
  const cells = parseCells(text.replace(/^\uFEFF/, ''));
  const header = cells[0] ?? [];
  const hasHeader = header.some((cell) => HEADERS.name.test(cell));
  const column = (field: keyof ImportRow) =>
    hasHeader ? header.findIndex((cell) => HEADERS[field].test(cell)) : FIELDS.indexOf(field);
  const columns = FIELDS.map((field) => [field, column(field)] as const);
  return (hasHeader ? cells.slice(1) : cells).map((row) => ({
    name: '',
    ...Object.fromEntries(columns.flatMap(([field, i]) => (row[i] ? [[field, row[i]]] : []))),
  }));
}

/** Read quoted CSV cells, including embedded newlines and escaped double quotes. */
export function parseImportCsv(text: string, limit = 300): Array<Record<string, string>> {
  if (text.length > 2_000_000) throw new Error("CSV files must be under 2 MB.");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const character = input[i];
    if (character === '"') {
      if (quoted && input[i + 1] === '"') { cell += '"'; i++; }
      else if (quoted || cell === "") quoted = !quoted;
      else throw new Error("Invalid CSV quote. Quote the entire cell.");
    } else if (!quoted && (character === "," || character === "\n" || character === "\r")) {
      row.push(cell); cell = "";
      if (character !== ",") {
        if (row.some(value => value.trim())) rows.push(row);
        row = [];
        if (character === "\r" && input[i + 1] === "\n") i++;
      }
    } else cell += character;
  }
  if (quoted) throw new Error("CSV has an unclosed quoted cell.");
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  const headers = rows.shift()?.map(value => value.trim()) || [];
  if (!headers.length || headers.some(header => !header) || new Set(headers).size !== headers.length) throw new Error("CSV needs unique, non-empty column names.");
  if (!rows.length || rows.length > limit) throw new Error(`Choose a CSV with 1–${limit} rows.`);
  return rows.map((values, index) => {
    if (values.length !== headers.length) throw new Error(`CSV row ${index + 2} has ${values.length} cells; expected ${headers.length}.`);
    return Object.fromEntries(headers.map((header, i) => [header, values[i].trim()]));
  });
}

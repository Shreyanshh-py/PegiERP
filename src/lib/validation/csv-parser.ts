export interface ParsedCsvResult {
  headers: string[];
  rowCount: number;
  sampleRows: Record<string, string>[];
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }

  cells.push(current.trim());
  return cells;
}

export function parseCsvSample(
  rawText: string,
  maxSampleRows = 10
): ParsedCsvResult {
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { headers: [], rowCount: 0, sampleRows: [] };
  }

  const headers = splitCsvLine(lines[0]).filter((h) => h.length > 0);
  if (headers.length === 0) {
    return { headers: [], rowCount: 0, sampleRows: [] };
  }

  const dataLines = lines.slice(1);
  const sampleRows = dataLines.slice(0, maxSampleRows).map((line) => {
    const values = splitCsvLine(line);
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = values[idx] ?? "";
    });
    return record;
  });

  return {
    headers,
    rowCount: dataLines.length,
    sampleRows,
  };
}

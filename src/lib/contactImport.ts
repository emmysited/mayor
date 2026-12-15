import * as XLSX from 'xlsx';

export interface ParsedContactRow {
  sheetName: string;
  rowNumber: number;
  name: string;
  phone: string;
  grp: string;
  hasExplicitGroup: boolean;
}

export interface SkippedImportRow {
  sheetName: string;
  rowNumber: number;
  rawText: string;
  reason: string;
}

export interface ParsedImportResult {
  sourceLabel: string;
  rows: ParsedContactRow[];
  skippedRows: SkippedImportRow[];
}

const GENERIC_SHEET_NAMES = new Set([
  'sheet1',
  'sheet 1',
  'sheet2',
  'sheet 2',
  'sheet3',
  'sheet 3',
  'sheet',
  'worksheet',
  'contacts',
  'data',
]);

const HEADER_KEYWORDS = new Set([
  'name',
  'names',
  'full name',
  'fullname',
  'contact name',
  'resident',
  'resident name',
  'first name',
  'last name',
  'phone',
  'phones',
  'phone number',
  'phonenumber',
  'telephone',
  'tel',
  'mobile',
  'cell',
  'whatsapp',
  'contact',
  'number',
  'group',
  'grp',
  'ward',
  'village',
  'area',
  'zone',
  'category',
  'parish',
  'division',
  'subcounty',
  'sub-county',
  'location',
  'sector',
  'district',
  'community',
  's/n',
  'sn',
  'no',
  '#',
]);

const GROUP_HEADER_PATTERN =
  /\b(group|grp|ward|village|area|zone|category|parish|division|sub[- ]?county|location|sector|community)\b/i;

const TITLE_OR_TOTAL_PATTERN =
  /^(total|grand\s+total|sub\s*-?\s*total|summary|count|number\s+of|contacts?\s+list|list\s+of|page\s+\d+)\b/i;

/**
 * Returns true if text contains Unicode replacement characters (),
 * null bytes, private-use garbage, or binary control characters.
 */
export function hasUnreadableCharacters(value: string): boolean {
  if (!value) return false;
  // eslint-disable-next-line no-control-regex
  return /[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF]/.test(
    value,
  );
}

/**
 * Expands numbers written in scientific notation (e.g. "7.72E+08" -> "772000000").
 */
function expandScientificNotation(raw: string): string {
  const trimmed = raw.trim();
  if (/^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num) && num >= 0) {
      return Math.round(num).toFixed(0);
    }
  }
  return trimmed;
}

/**
 * Normalizes a single phone candidate into +256 (Uganda) or valid E.164 international format.
 * Returns null if not a valid phone number.
 */
function normalizeSinglePhoneCandidate(rawCandidate: string): string | null {
  if (!rawCandidate || hasUnreadableCharacters(rawCandidate)) return null;

  const expanded = expandScientificNotation(rawCandidate);
  const trimmed = expanded.trim();
  if (!trimmed) return null;

  const hadPlus = /\+\s*\d/.test(trimmed);
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (hadPlus) {
    // Fix common +25607... typo -> +2567...
    if (digits.startsWith('2560') && digits.length === 13) {
      digits = `256${digits.slice(4)}`;
    }
    if (digits.length >= 9 && digits.length <= 15) {
      return `+${digits}`;
    }
    return null;
  }

  // International 00 prefix (e.g. 00256772123456, 00447911123456)
  if (digits.startsWith('00')) {
    let rest = digits.slice(2);
    if (rest.startsWith('2560') && rest.length === 13) {
      rest = `256${rest.slice(4)}`;
    }
    if (rest.length >= 9 && rest.length <= 15) {
      return `+${rest}`;
    }
    return null;
  }

  // Uganda with country code without '+' (e.g. 256772123456)
  if (digits.startsWith('256') && digits.length === 12) {
    return `+${digits}`;
  }
  if (digits.startsWith('2560') && digits.length === 13) {
    return `+256${digits.slice(4)}`;
  }

  // Uganda local with leading 0 (e.g. 0772123456 -> +256772123456)
  if (digits.startsWith('0') && digits.length === 10) {
    return `+256${digits.slice(1)}`;
  }

  // Uganda local without leading 0 (e.g. 772123456 -> +256772123456)
  if (!digits.startsWith('0') && digits.length === 9) {
    return `+256${digits}`;
  }

  // Other international numbers without '+' (e.g. 254712345678, 447911123456, 12025550123)
  if (!digits.startsWith('0') && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }

  return null;
}

/**
 * Extracts the first valid phone number from a cell that may contain
 * spaces, dashes, brackets, scientific notation, or multiple numbers
 * separated by /, comma, "or", &, semicolon, or line breaks.
 */
export function extractFirstPhone(rawCell: string): string | null {
  if (!rawCell || hasUnreadableCharacters(rawCell)) return null;

  const parts = rawCell
    .split(/\r?\n|\/|,|;|\||\s+or\s+|\s*&\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const normalized = normalizeSinglePhoneCandidate(part);
    if (normalized) return normalized;
  }

  // Fallback: try whole cell if splitting broke something unexpectedly
  return normalizeSinglePhoneCandidate(rawCell);
}

/**
 * Cleans extra whitespace and applies tidy Title Case to a contact name.
 */
export function formatContactName(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';

  return collapsed
    .split(' ')
    .map((word) => {
      if (!word) return '';
      // Handle hyphenated or apostrophe names like O'Connor or Mary-Ann
      return word
        .split(/([-'])/)
        .map((segment) => {
          if (segment === '-' || segment === "'") return segment;
          if (!/[a-zA-Z]/.test(segment)) return segment;
          return segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase();
        })
        .join('');
    })
    .join(' ');
}

function cellToString(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) return '';
    return Number.isInteger(cell) ? String(cell) : Math.round(cell).toFixed(0);
  }
  return expandScientificNotation(String(cell).trim());
}

/**
 * RFC-4180 style grid parser that preserves quoted fields containing newlines or delimiters.
 */
function parseDelimitedGrid(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows;
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).join('\n');
  const candidates = [
    { d: '\t', count: (sample.match(/\t/g) || []).length },
    { d: ',', count: (sample.match(/,/g) || []).length },
    { d: ';', count: (sample.match(/;/g) || []).length },
  ];
  candidates.sort((a, b) => b.count - a.count);
  return candidates[0].count > 0 ? candidates[0].d : ',';
}

function looksLikeHeaderRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return false;

  // A real header row never contains a valid phone number
  if (nonEmpty.some((c) => extractFirstPhone(c) !== null)) {
    return false;
  }

  let keywordHits = 0;
  for (const cell of nonEmpty) {
    const lower = cell.toLowerCase().replace(/[:*]/g, '').trim();
    if (HEADER_KEYWORDS.has(lower) || GROUP_HEADER_PATTERN.test(lower)) {
      keywordHits++;
    }
  }

  return keywordHits >= 1 && keywordHits >= Math.ceil(nonEmpty.length / 2);
}

function looksLikeTitleOrTotalRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  if (nonEmpty.some((c) => extractFirstPhone(c) !== null)) return false;

  if (nonEmpty.length <= 2) {
    const joined = nonEmpty.join(' ');
    if (TITLE_OR_TOTAL_PATTERN.test(joined)) return true;
    // Purely numeric summary row (e.g. total count)
    if (nonEmpty.every((c) => /^[\d,.\s]+$/.test(c))) return true;
  }
  return false;
}

function defaultGroupForSheet(sheetName: string): {
  grp: string;
  hasExplicitGroup: boolean;
} {
  const trimmed = sheetName.trim();
  if (!trimmed || GENERIC_SHEET_NAMES.has(trimmed.toLowerCase())) {
    return { grp: 'Imported', hasExplicitGroup: false };
  }
  return { grp: trimmed, hasExplicitGroup: true };
}

function parseSheetMatrix(
  matrix: string[][],
  sheetName: string,
): { rows: ParsedContactRow[]; skippedRows: SkippedImportRow[] } {
  const rows: ParsedContactRow[] = [];
  const skippedRows: SkippedImportRow[] = [];

  // Keep 1-based row numbers while filtering completely blank rows
  const indexedRows: Array<{ rowNumber: number; cells: string[] }> = [];
  for (let i = 0; i < matrix.length; i++) {
    const cells = (matrix[i] || []).map((c) => c.trim());
    if (cells.some((c) => c.length > 0)) {
      indexedRows.push({ rowNumber: i + 1, cells });
    }
  }

  if (indexedRows.length === 0) {
    return { rows, skippedRows };
  }

  const maxCols = Math.max(...indexedRows.map((r) => r.cells.length));
  const firstIsHeader = looksLikeHeaderRow(indexedRows[0].cells);
  const headerCells = firstIsHeader ? indexedRows[0].cells : [];
  const dataCandidates = firstIsHeader ? indexedRows.slice(1) : indexedRows;

  // 1. Identify group column from header if available
  let groupCol = -1;
  if (firstIsHeader) {
    groupCol = headerCells.findIndex((h) => GROUP_HEADER_PATTERN.test(h));
  }

  // 2. Score columns across data rows to auto-detect phone & name columns
  const colStats = Array.from({ length: maxCols }, () => ({
    phoneHits: 0,
    textNoDigitHits: 0,
    nonEmpty: 0,
    distinctValues: new Set<string>(),
  }));

  for (const { cells } of dataCandidates) {
    if (looksLikeHeaderRow(cells) || looksLikeTitleOrTotalRow(cells)) continue;
    for (let col = 0; col < maxCols; col++) {
      const val = (cells[col] ?? '').trim();
      if (!val) continue;
      colStats[col].nonEmpty++;
      colStats[col].distinctValues.add(val.toLowerCase());

      if (extractFirstPhone(val)) {
        colStats[col].phoneHits++;
      } else if (
        /[a-zA-Z]/.test(val) &&
        !/^\d+([.,]\d+)?$/.test(val) &&
        !hasUnreadableCharacters(val)
      ) {
        colStats[col].textNoDigitHits++;
      }
    }
  }

  let phoneCol = -1;
  let bestPhoneHits = 0;
  for (let col = 0; col < maxCols; col++) {
    if (col === groupCol) continue;
    if (colStats[col].phoneHits > bestPhoneHits) {
      bestPhoneHits = colStats[col].phoneHits;
      phoneCol = col;
    }
  }
  // Fallback if header labeled group strangely but held phones
  if (phoneCol === -1) {
    for (let col = 0; col < maxCols; col++) {
      if (colStats[col].phoneHits > bestPhoneHits) {
        bestPhoneHits = colStats[col].phoneHits;
        phoneCol = col;
      }
    }
  }

  let nameCol = -1;
  let bestNameScore = 0;
  for (let col = 0; col < maxCols; col++) {
    if (col === phoneCol || col === groupCol) continue;
    const score = colStats[col].textNoDigitHits;
    if (score > bestNameScore) {
      bestNameScore = score;
      nameCol = col;
    }
  }

  // If no header row and there is a 3rd text column with repeated group-like values, detect it as groupCol
  if (groupCol === -1 && !firstIsHeader && maxCols >= 3) {
    let bestGroupScore = 0;
    for (let col = 0; col < maxCols; col++) {
      if (col === phoneCol || col === nameCol) continue;
      const stats = colStats[col];
      if (stats.textNoDigitHits > 0 && stats.nonEmpty > 0) {
        const uniqueness = stats.distinctValues.size / stats.nonEmpty;
        if (uniqueness <= 0.75 && stats.textNoDigitHits > bestGroupScore) {
          bestGroupScore = stats.textNoDigitHits;
          groupCol = col;
        }
      }
    }
  }

  const sheetFallback = defaultGroupForSheet(sheetName);

  for (const { rowNumber, cells } of dataCandidates) {
    if (looksLikeHeaderRow(cells) || looksLikeTitleOrTotalRow(cells)) {
      continue;
    }

    const rawJoined = cells.filter(Boolean).join(' · ');

    if (cells.some((c) => hasUnreadableCharacters(c))) {
      skippedRows.push({
        sheetName,
        rowNumber,
        rawText: rawJoined,
        reason: 'Contains unreadable characters',
      });
      continue;
    }

    // Extract phone from detected phoneCol, or fallback to scanning the row
    let phone: string | null = null;
    if (phoneCol >= 0) {
      phone = extractFirstPhone(cells[phoneCol] ?? '');
    }
    if (!phone) {
      for (let col = 0; col < cells.length; col++) {
        if (col === groupCol) continue;
        const candidate = extractFirstPhone(cells[col] ?? '');
        if (candidate) {
          phone = candidate;
          break;
        }
      }
    }

    if (!phone || hasUnreadableCharacters(phone)) {
      skippedRows.push({
        sheetName,
        rowNumber,
        rawText: rawJoined || '(empty)',
        reason: 'No valid phone number',
      });
      continue;
    }

    // Extract name from nameCol, or fallback to another non-phone/non-group text cell, or use phone
    let rawName = nameCol >= 0 ? (cells[nameCol] ?? '') : '';
    if (!rawName) {
      for (let col = 0; col < cells.length; col++) {
        if (col === phoneCol || col === groupCol) continue;
        const val = (cells[col] ?? '').trim();
        if (val && !extractFirstPhone(val) && /[a-zA-Z]/.test(val)) {
          rawName = val;
          break;
        }
      }
    }

    const formattedName = formatContactName(rawName);
    const finalName = formattedName || phone;

    if (hasUnreadableCharacters(finalName)) {
      skippedRows.push({
        sheetName,
        rowNumber,
        rawText: rawJoined,
        reason: 'Name contains unreadable characters',
      });
      continue;
    }

    const explicitCellGroup =
      groupCol >= 0 ? (cells[groupCol] ?? '').replace(/\s+/g, ' ').trim() : '';

    const grp = explicitCellGroup || sheetFallback.grp;
    const hasExplicitGroup = Boolean(explicitCellGroup) || sheetFallback.hasExplicitGroup;

    rows.push({
      sheetName,
      rowNumber,
      name: finalName,
      phone,
      grp,
      hasExplicitGroup,
    });
  }

  return { rows, skippedRows };
}

function decodeTextWithFallback(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';

  // Reject binary Excel archives mistakenly given a .csv/.txt extension
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new Error(
      'This looks like an Excel (.xlsx/.ods) file saved with a text extension. Rename it to .xlsx or .ods and upload again.',
    );
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      'This looks like a legacy Excel (.xls) file saved with a text extension. Rename it to .xls and upload again.',
    );
  }

  // Check BOM first
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(3));
    if (!hasUnreadableCharacters(decoded)) return decoded;
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const decoded = new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(2));
    if (!hasUnreadableCharacters(decoded)) return decoded;
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const decoded = new TextDecoder('utf-16be', { fatal: false }).decode(bytes.subarray(2));
    if (!hasUnreadableCharacters(decoded)) return decoded;
  }

  // Heuristic check for BOM-less UTF-16
  let evenNulls = 0;
  let oddNulls = 0;
  const sampleLen = Math.min(bytes.length, 200);
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0) {
      if (i % 2 === 0) evenNulls++;
      else oddNulls++;
    }
  }
  const encodings =
    oddNulls > sampleLen * 0.2
      ? ['utf-16le', 'utf-8', 'windows-1252', 'iso-8859-1']
      : evenNulls > sampleLen * 0.2
        ? ['utf-16be', 'utf-8', 'windows-1252', 'iso-8859-1']
        : ['utf-8', 'windows-1252', 'iso-8859-1', 'utf-16le', 'utf-16be'];

  for (const encoding of encodings) {
    try {
      const decoder = new TextDecoder(encoding, { fatal: true });
      const text = decoder.decode(bytes).replace(/^\uFEFF/, '');
      if (!hasUnreadableCharacters(text)) {
        return text;
      }
    } catch {
      // Try next encoding
    }
  }

  throw new Error(
    'This file could not be read cleanly in any supported text encoding. Please save it as UTF-8 CSV or Excel (.xlsx).',
  );
}

export async function parseContactsFromFile(file: File): Promise<ParsedImportResult> {
  const lower = file.name.toLowerCase();
  const isSpreadsheet =
    lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods');
  const isText = lower.endsWith('.csv') || lower.endsWith('.txt');

  if (!isSpreadsheet && !isText) {
    throw new Error(
      'Unsupported file type. Upload a .xlsx, .xls, .ods, .csv, or .txt file.',
    );
  }

  if (file.size > 15 * 1024 * 1024) {
    throw new Error('File is too large. Please upload a file under 15 MB.');
  }

  const buffer = await file.arrayBuffer();

  if (isSpreadsheet) {
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(buffer, {
        type: 'array',
        cellFormula: false,
        cellHTML: false,
        cellNF: false,
        cellStyles: false,
        sheetStubs: false,
      });
    } catch {
      throw new Error(
        'Could not read this spreadsheet. Please check that it is a valid .xlsx, .xls, or .ods file.',
      );
    }

    if (!workbook.SheetNames.length) {
      throw new Error('This spreadsheet has no sheets.');
    }

    const allRows: ParsedContactRow[] = [];
    const allSkipped: SkippedImportRow[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;

      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        raw: true,
      });
      const matrix = rawMatrix.map((row) =>
        Array.isArray(row) ? row.map(cellToString) : [],
      );
      const parsed = parseSheetMatrix(matrix, sheetName);
      allRows.push(...parsed.rows);
      allSkipped.push(...parsed.skippedRows);
    }

    return {
      sourceLabel: file.name,
      rows: allRows,
      skippedRows: allSkipped,
    };
  }

  const text = decodeTextWithFallback(new Uint8Array(buffer));
  const delimiter = detectDelimiter(text);
  const matrix = parseDelimitedGrid(text, delimiter);
  const parsed = parseSheetMatrix(matrix, 'Sheet1');

  return {
    sourceLabel: file.name,
    rows: parsed.rows,
    skippedRows: parsed.skippedRows,
  };
}

export function parseContactsFromPastedText(rawText: string): ParsedImportResult {
  if (hasUnreadableCharacters(rawText)) {
    throw new Error(
      'Pasted text contains unreadable characters. Please copy the cells again and retry.',
    );
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Paste some rows from Excel or a contact list first.');
  }

  const delimiter = detectDelimiter(trimmed);
  const matrix = parseDelimitedGrid(trimmed, delimiter);
  const parsed = parseSheetMatrix(matrix, 'Sheet1');

  return {
    sourceLabel: 'Pasted list',
    rows: parsed.rows,
    skippedRows: parsed.skippedRows,
  };
}

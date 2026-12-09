import zlib from 'node:zlib';
import type {
  SpreadsheetParseResult,
  SpreadsheetWorksheetData,
} from '@/types/buildx';

export * from '@/lib/spreadsheet-helpers';

const MAX_ZIP_ENTRIES = 500;
const MAX_ENTRY_DECOMPRESSED_BYTES = 15 * 1024 * 1024;
const MAX_TOTAL_DECOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_SHEET_ROWS = 15_000;
const MAX_SHEET_COLS = 100;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16) || 32),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10) || 32),
    );
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseZipEntries(buffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65558);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid XLSX archive: missing ZIP end-of-central-directory.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  let cursor = centralDirOffset;
  let totalDecompressed = 0;

  for (let idx = 0; idx < totalEntries && idx < MAX_ZIP_ENTRIES; idx += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const entryName = buffer
      .toString('utf8', cursor + 46, cursor + 46 + nameLen)
      .replace(/\\/g, '/');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Reject VBA macro binaries immediately for security
    if (entryName.toLowerCase().includes('vbaproject')) {
      throw new Error(
        'Spreadsheet contains embedded VBA macros (vbaProject.bin) and was blocked for security.',
      );
    }
    if (entryName.toLowerCase().endsWith('.bin')) {
      continue;
    }
    if (uncompressedSize > MAX_ENTRY_DECOMPRESSED_BYTES) continue;
    if (localHeaderOffset + 30 > buffer.length) continue;
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) continue;

    const slice = buffer.subarray(dataStart, dataEnd);
    let out: Buffer;
    if (compressionMethod === 0) {
      out = Buffer.from(slice);
    } else if (compressionMethod === 8) {
      out = zlib.inflateRawSync(slice, { maxOutputLength: MAX_ENTRY_DECOMPRESSED_BYTES });
    } else {
      continue;
    }
    totalDecompressed += out.length;
    if (totalDecompressed > MAX_TOTAL_DECOMPRESSED_BYTES) break;
    entries.set(entryName, out);
  }

  return entries;
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    const parts: string[] = [];
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(parts.join(''));
  }
  return strings;
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xml)) !== null && rows.length < MAX_SHEET_ROWS) {
    const rowAttrs = rowMatch[0].slice(0, rowMatch[0].indexOf('>') + 1);
    const rNumMatch = /\br=["'](\d+)["']/i.exec(rowAttrs);
    const targetRowIdx = rNumMatch ? Math.max(0, Number(rNumMatch[1]) - 1) : rows.length;
    while (rows.length < targetRowIdx && rows.length < MAX_SHEET_ROWS) {
      rows.push([]);
    }

    const rowCells: string[] = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/gi;
    let cellMatch: RegExpExecArray | null;
    let fallbackColIdx = 0;

    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1] ?? cellMatch[3] ?? '';
      const inner = cellMatch[2] ?? '';
      const refMatch = /\br=["']([A-Z]+\d+)["']/i.exec(attrs);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : fallbackColIdx;
      fallbackColIdx = colIdx + 1;
      if (colIdx >= MAX_SHEET_COLS) continue;

      const typeMatch = /\bt=["']([^"']+)["']/i.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : 'n';

      let cellValue = '';
      if (cellType === 'inlineStr') {
        const tMatches = Array.from(inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi));
        cellValue = tMatches.map((m) => decodeXmlEntities(m[1])).join('');
      } else {
        const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i.exec(inner);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const strIdx = Number(rawVal);
          cellValue = Number.isInteger(strIdx) && sharedStrings[strIdx] !== undefined
            ? sharedStrings[strIdx]
            : '';
        } else if (cellType === 'b') {
          cellValue = rawVal === '1' ? 'TRUE' : 'FALSE';
        } else {
          cellValue = rawVal;
        }
      }

      while (rowCells.length <= colIdx) rowCells.push('');
      rowCells[colIdx] = cellValue.trim();
    }

    rows.push(rowCells);
  }

  // Normalize rectangular column width
  const maxCols = Math.min(
    MAX_SHEET_COLS,
    rows.reduce((acc, r) => Math.max(acc, r.length), 0),
  );
  return rows.map((r) => {
    const padded = [...r];
    while (padded.length < maxCols) padded.push('');
    return padded;
  });
}

export function parseXlsxBuffer(buffer: Buffer, fileName: string): SpreadsheetParseResult {
  const entries = parseZipEntries(buffer);
  for (const key of entries.keys()) {
    if (key.toLowerCase().includes('vbaproject.bin')) {
      throw new Error(
        'Spreadsheet contains embedded VBA macros (vbaProject.bin) and was blocked for security.',
      );
    }
  }
  const sharedStringsXml = entries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const sharedStrings = sharedStringsXml ? parseSharedStringsXml(sharedStringsXml) : [];

  const workbookXml = entries.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const relsXml = entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';

  const relTargetById = new Map<string, string>();
  const relRegex = /<Relationship\b([^>]+)\/?>/gi;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = relMatch[1];
    const idM = /\bId=["']([^"']+)["']/i.exec(attrs);
    const targetM = /\bTarget=["']([^"']+)["']/i.exec(attrs);
    if (idM && targetM) {
      const cleanTarget = targetM[1].replace(/^\/+/, '').startsWith('xl/')
        ? targetM[1].replace(/^\/+/, '')
        : `xl/${targetM[1].replace(/^\/+/, '')}`;
      relTargetById.set(idM[1], cleanTarget);
    }
  }

  const worksheets: SpreadsheetWorksheetData[] = [];
  const sheetRegex = /<sheet\b([^>]+)\/?>/gi;
  let sheetMatch: RegExpExecArray | null;
  while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = sheetMatch[1];
    const nameM = /\bname=["']([^"']+)["']/i.exec(attrs);
    const rIdM = /\br:id=["']([^"']+)["']/i.exec(attrs);
    const sheetName = nameM ? decodeXmlEntities(nameM[1]) : `Sheet${worksheets.length + 1}`;
    const targetPath = rIdM ? relTargetById.get(rIdM[1]) : undefined;
    const sheetXml = targetPath ? entries.get(targetPath)?.toString('utf8') : undefined;
    if (!sheetXml) continue;
    const rows = parseWorksheetXml(sheetXml, sharedStrings);
    worksheets.push({
      name: sheetName,
      rowCount: rows.length,
      rows,
    });
  }

  // Fallback: scan xl/worksheets/sheet*.xml if workbook metadata was non-standard
  if (worksheets.length === 0) {
    const sheetKeys = Array.from(entries.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort();
    for (let i = 0; i < sheetKeys.length; i += 1) {
      const xml = entries.get(sheetKeys[i])?.toString('utf8');
      if (!xml) continue;
      const rows = parseWorksheetXml(xml, sharedStrings);
      worksheets.push({
        name: `Sheet${i + 1}`,
        rowCount: rows.length,
        rows,
      });
    }
  }

  if (worksheets.length === 0) {
    throw new Error('No readable worksheets were found inside the uploaded XLSX file.');
  }

  return {
    fileName,
    fileSize: buffer.byteLength,
    format: 'xlsx',
    worksheets,
  };
}

export function parseCsvBuffer(buffer: Buffer, fileName: string): SpreadsheetParseResult {
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }

  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  const commaCnt = (firstLine.match(/,/g) ?? []).length;
  const semiCnt = (firstLine.match(/;/g) ?? []).length;
  const tabCnt = (firstLine.match(/\t/g) ?? []).length;
  const delimiter =
    tabCnt > commaCnt && tabCnt > semiCnt
      ? '\t'
      : semiCnt > commaCnt
        ? ';'
        : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
  }

  const maxCols = Math.min(
    MAX_SHEET_COLS,
    rows.reduce((acc, r) => Math.max(acc, r.length), 0),
  );
  const normalizedRows = rows.slice(0, MAX_SHEET_ROWS).map((r) => {
    const padded = [...r];
    while (padded.length < maxCols) padded.push('');
    return padded;
  });

  return {
    fileName,
    fileSize: buffer.byteLength,
    format: 'csv',
    worksheets: [
      {
        name: 'CSV Data',
        rowCount: normalizedRows.length,
        rows: normalizedRows,
      },
    ],
  };
}

export function parseSpreadsheetBuffer(
  buffer: Buffer,
  rawFileName: string,
): SpreadsheetParseResult {
  const cleanName = rawFileName.split(/[\\/]/).pop() ?? 'spreadsheet';
  const ext = cleanName.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'xlsm' || ext === 'xlsb') {
    throw new Error('Macro-enabled spreadsheets (.xlsm/.xlsb) are blocked for security. Upload .xlsx or .csv.');
  }

  const isZip = buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50;
  if (ext === 'xlsx' || isZip) {
    return parseXlsxBuffer(buffer, cleanName);
  }

  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    return parseCsvBuffer(buffer, cleanName);
  }

  throw new Error('Unsupported file format. Please upload an .xlsx or .csv file.');
}

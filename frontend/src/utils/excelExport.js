import { getJakartaDateParts } from './formatters';

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;
const LEADING_SPACE_FORMULA_REGEX = /^\s+[=+\-@]/;

const MIN_COLUMN_WIDTH = 8;
const MAX_COLUMN_WIDTH = 36;
const MIN_NOTES_COLUMN_WIDTH = 32;
const MAX_NOTES_COLUMN_WIDTH = 56;
const COLUMN_WIDTH_PADDING = 4;

const TITLE_ROW_HEIGHT = 30;
const HEADER_ROW_HEIGHT = 24;

const TITLE_BG_COLOR = '#157A62';
const TITLE_TEXT_COLOR = '#FFFFFF';
const TITLE_BORDER_COLOR = '#0F5C4A';
const HEADER_BG_COLOR = '#E8F5EF';
const HEADER_TEXT_COLOR = '#0B4638';
const HEADER_BORDER_COLOR = '#B8D8CA';
const CELL_BORDER_COLOR = '#E2E9E6';
const CELL_TEXT_COLOR = '#182A2A';

export function sanitizeSpreadsheetCell(value) {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }

  const text = String(value);

  // Prefix formula-like text with an apostrophe to prevent Spreadsheet Formula Injection in Excel/Sheets
  if (
    text !== '-' &&
    (FORMULA_PREFIX_REGEX.test(text) || LEADING_SPACE_FORMULA_REGEX.test(text))
  ) {
    return `'${text}`;
  }

  return text;
}

export function buildExcelSheetData({ title, headers, rows }) {
  const titleRow = [
    {
      value: title,
      type: String,
      columnSpan: headers.length,
      fontWeight: 'bold',
      fontSize: 13,
      textColor: TITLE_TEXT_COLOR,
      backgroundColor: TITLE_BG_COLOR,
      borderColor: TITLE_BORDER_COLOR,
      borderStyle: 'thin',
      align: 'center',
      alignVertical: 'center',
      height: TITLE_ROW_HEIGHT,
    },
  ];

  const headerRow = headers.map((header) => ({
    value: header,
    type: String,
    fontWeight: 'bold',
    textColor: HEADER_TEXT_COLOR,
    backgroundColor: HEADER_BG_COLOR,
    borderColor: HEADER_BORDER_COLOR,
    borderStyle: 'thin',
    align: 'center',
    alignVertical: 'center',
    height: HEADER_ROW_HEIGHT,
  }));

  const dataRows = rows.map((row) =>
    row.map((rawValue) => {
      const sanitized = sanitizeSpreadsheetCell(rawValue);
      if (typeof sanitized === 'number') {
        return {
          value: sanitized,
          type: Number,
          textColor: CELL_TEXT_COLOR,
          borderColor: CELL_BORDER_COLOR,
          borderStyle: 'thin',
          align: 'center',
          alignVertical: 'center',
        };
      }

      return {
        value: sanitized,
        type: String,
        textColor: CELL_TEXT_COLOR,
        borderColor: CELL_BORDER_COLOR,
        borderStyle: 'thin',
        align: 'left',
        alignVertical: 'center',
        wrap: true,
      };
    }),
  );

  return [titleRow, headerRow, ...dataRows];
}

export function computeColumnWidths(headers, rows) {
  return headers.map((header, columnIndex) => {
    let maxLength = String(header).length;

    for (const row of rows) {
      const cellValue = row[columnIndex];
      const cellLength =
        cellValue === null || cellValue === undefined ? 0 : String(cellValue).length;
      if (cellLength > maxLength) {
        maxLength = cellLength;
      }
    }

    const isNotesColumn = String(header).trim().toLowerCase() === 'catatan';
    const minWidth = isNotesColumn ? MIN_NOTES_COLUMN_WIDTH : MIN_COLUMN_WIDTH;
    const maxWidth = isNotesColumn ? MAX_NOTES_COLUMN_WIDTH : MAX_COLUMN_WIDTH;

    const width = Math.min(
      maxWidth,
      Math.max(minWidth, maxLength + COLUMN_WIDTH_PADDING),
    );
    return { width };
  });
}

export function buildDownloadDateSlug(date = new Date()) {
  const { day, month, year } = getJakartaDateParts(date.toISOString());
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export async function exportExcelReport({
  filename,
  sheetName,
  title,
  headers,
  rows,
}) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const data = buildExcelSheetData({ title, headers, rows });
  const columns = computeColumnWidths(headers, rows);

  await writeXlsxFile(
    data,
    {
      columns,
      sheet: sheetName,
    },
    {
      fontFamily: 'Calibri',
      fontSize: 11,
    },
  ).toFile(filename);
}

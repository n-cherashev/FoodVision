export type XlsxCell = string | number;
export type XlsxSheet = [string, XlsxCell[][]];

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/[&<>"']/g, (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[ch] ?? ch)
    )
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
}

function sanitizeSheetName(raw: string, usedNames: Set<string>, index: number): string {
  const cleaned = raw
    .replace(/[\\/?*\[\]:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 31) || `Лист ${index + 1}`;
  let candidate = cleaned;
  let suffix = 2;
  while (usedNames.has(candidate)) {
    const tag = ` ${suffix++}`;
    candidate = cleaned.slice(0, Math.max(1, 31 - tag.length)) + tag;
  }
  usedNames.add(candidate);
  return candidate;
}

function columnName(index: number): string {
  let s = "";
  let n = index + 1;
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16(n: number): [number, number] {
  return [n & 255, (n >>> 8) & 255];
}

function u32(n: number): [number, number, number, number] {
  return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
}

function dosDateTimeNow(): { time: [number, number]; date: [number, number] } {
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const year = Math.max(1980, now.getFullYear());
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);
  return { time: u16(dosTime), date: u16(dosDate) };
}

/** Build an uncompressed, Excel-compliant Office Open XML (.xlsx) workbook Blob. */
export function buildXlsxWorkbook(rawSheets: XlsxSheet[]): Blob {
  const encoder = new TextEncoder();
  const files: Record<string, string> = {};
  const usedNames = new Set<string>();

  const fallbackSheets: XlsxSheet[] = [["Отчёт", [["Нет данных"]]]];
  const sourceSheets = rawSheets.length > 0 ? rawSheets : fallbackSheets;
  const sheets: XlsxSheet[] = sourceSheets.map(([name, rows], idx): XlsxSheet => [
    sanitizeSheetName(name, usedNames, idx),
    rows.length > 0 ? rows : [[""]],
  ]);

  sheets.forEach(([, rows], i) => {
    const maxCols = Math.max(1, ...rows.map((r) => r.length));
    const lastRef = `${columnName(maxCols - 1)}${Math.max(1, rows.length)}`;

    const sheetRows = rows
      .map((row, rIdx) => {
        const cells = row
          .map((cell, cIdx) => {
            const ref = `${columnName(cIdx)}${rIdx + 1}`;
            const style = rIdx === 0 ? 1 : 0;
            if (typeof cell === "number" && Number.isFinite(cell)) {
              return `<c r="${ref}" s="${style}"><v>${cell}</v></c>`;
            }
            return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell)}</t></is></c>`;
          })
          .join("");
        return `<row r="${rIdx + 1}">${cells}</row>`;
      })
      .join("");

    const tabSelected = i === 0 ? ' tabSelected="1"' : "";
    const paneXml =
      rows.length > 1
        ? `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>`
        : `<selection activeCell="A1" sqref="A1"/>`;

    files[`xl/worksheets/sheet${i + 1}.xml`] =
      `${XML_DECL}` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<dimension ref="A1:${lastRef}"/>` +
      `<sheetViews><sheetView${tabSelected} workbookViewId="0">${paneXml}</sheetView></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="18"/>` +
      `<cols><col min="1" max="${Math.max(20, maxCols)}" width="24" customWidth="1"/></cols>` +
      `<sheetData>${sheetRows}</sheetData></worksheet>`;
  });

  files["[Content_Types].xml"] =
    `${XML_DECL}` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheets
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join("") +
    `</Types>`;

  files["_rels/.rels"] =
    `${XML_DECL}` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  files["xl/workbook.xml"] =
    `${XML_DECL}` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000"/></bookViews>` +
    `<sheets>${sheets
      .map(([name], i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("")}</sheets></workbook>`;

  files["xl/_rels/workbook.xml.rels"] =
    `${XML_DECL}` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join("") +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

  files["xl/styles.xml"] =
    `${XML_DECL}` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFFFD33D"/><bgColor indexed="64"/></patternFill></fill></fills>` +
    `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFD1D5DB"/></left><right style="thin"><color rgb="FFD1D5DB"/></right><top style="thin"><color rgb="FFD1D5DB"/></top><bottom style="thin"><color rgb="FFD1D5DB"/></bottom><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFill="1" applyFont="1" applyBorder="1"/></cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  const { time, date } = dosDateTimeNow();

  for (const [name, body] of Object.entries(files)) {
    const nameBytes = encoder.encode(name) as Uint8Array<ArrayBuffer>;
    const bodyBytes = encoder.encode(body) as Uint8Array<ArrayBuffer>;
    const crc = crc32(bodyBytes);

    const localHeader = new Uint8Array([
      80, 75, 3, 4,
      ...u16(20),
      ...u16(0x800),
      0, 0,
      ...time,
      ...date,
      ...u32(crc),
      ...u32(bodyBytes.length),
      ...u32(bodyBytes.length),
      ...u16(nameBytes.length),
      0, 0,
      ...nameBytes,
    ]) as Uint8Array<ArrayBuffer>;

    chunks.push(localHeader, bodyBytes);

    central.push(
      new Uint8Array([
        80, 75, 1, 2,
        ...u16(20),
        ...u16(20),
        ...u16(0x800),
        0, 0,
        ...time,
        ...date,
        ...u32(crc),
        ...u32(bodyBytes.length),
        ...u32(bodyBytes.length),
        ...u16(nameBytes.length),
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ...u32(offset),
        ...nameBytes,
      ]) as Uint8Array<ArrayBuffer>
    );

    offset += localHeader.length + bodyBytes.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const endRecord = new Uint8Array([
    80, 75, 5, 6,
    0, 0, 0, 0,
    ...u16(central.length),
    ...u16(central.length),
    ...u32(centralSize),
    ...u32(offset),
    0, 0,
  ]) as Uint8Array<ArrayBuffer>;

  return new Blob([...chunks, ...central, endRecord], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
}

export function triggerWorkbookDownload(sheets: XlsxSheet[], filename: string): void {
  triggerBlobDownload(buildXlsxWorkbook(sheets), filename);
}

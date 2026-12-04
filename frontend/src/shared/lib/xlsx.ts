export type XlsxCell = string | number;
export type XlsxSheet = [string, XlsxCell[][]];

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/[&<>"']/g, (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[ch] ?? ch)
    )
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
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

/** Build an uncompressed, standards-compliant Office Open XML (.xlsx) workbook Blob. */
export function buildXlsxWorkbook(sheets: XlsxSheet[]): Blob {
  const encoder = new TextEncoder();
  const files: Record<string, string> = {};

  sheets.forEach(([, rows], i) => {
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

    files[`xl/worksheets/sheet${i + 1}.xml`] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<cols><col min="1" max="20" width="26" customWidth="1"/></cols>` +
      `<sheetData>${sheetRows}</sheetData></worksheet>`;
  });

  files["[Content_Types].xml"] =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-relationships+xml"/>` +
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
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    "</Relationships>";

  files["xl/workbook.xml"] =
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheets
      .map(([name], i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("")}</sheets></workbook>`;

  files["xl/_rels/workbook.xml.rels"] =
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join("") +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

  files["xl/styles.xml"] =
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFD33D"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>' +
    '<cellXfs count="2"><xf fontId="0" fillId="0" borderId="0" xfId="0"/><xf fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const [name, body] of Object.entries(files)) {
    const nameBytes = encoder.encode(name) as Uint8Array<ArrayBuffer>;
    const bodyBytes = encoder.encode(body) as Uint8Array<ArrayBuffer>;
    const crc = crc32(bodyBytes);

    const localHeader = new Uint8Array([
      80, 75, 3, 4,
      ...u16(20),
      ...u16(0x800),
      0, 0, 0, 0, 0, 0,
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
        0, 0, 0, 0, 0, 0,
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

export function triggerWorkbookDownload(sheets: XlsxSheet[], filename: string): void {
  const blobUrl = URL.createObjectURL(buildXlsxWorkbook(sheets));
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
}

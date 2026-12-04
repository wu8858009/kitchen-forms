/* 極簡 .xlsx 產生器（不壓縮的 zip + inline 字串），不需外部套件、可離線使用
 * XLSXW.build([{ name, cols:[寬度…], rows:[[值…]] }]) → Uint8Array
 * 值：數字、字串、null，或 { v, s } — s：1 粗體、2 金額 #,##0、3 百分比 0.0%、4 粗體金額
 *   企業版報表樣式：5 標題列、6 副標題、7 表頭、8 內文、9 內文（斑馬紋）、10 置中、11 置中（斑馬紋）、
 *   12 分組列、13 淡色內文（已離職）、14 頁尾說明、15 合計列、16 淡色置中、17 淡色內文（斑馬紋）、18 淡色置中（斑馬紋）
 * 工作表選項：freeze（凍結列數）、merges['A1:F1']、heights{列索引: 高度}、filter 'A4:F30'、grid:false（不顯示格線）、
 *   landscape、fit（列印時寬度縮成一頁）、printTitles '4:4'（每頁重複的列）、footer（頁尾文字，可用 &P 頁碼 &N 總頁數）、tab（分頁顏色 RRGGBB） */
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (b) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

  function zip(files) {
    const parts = [], central = [];
    let off = 0;
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const [name, text] of files) {
      const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint16(8, 0, true); h.setUint16(10, time, true); h.setUint16(12, date, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nb, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)];
    const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
    let p = 0;
    for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  const colName = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  function sheetXml(sh) {
    const rows = sh.rows.map((r, ri) => {
      const cells = r.map((v, ci) => {
        if (v == null || v === '') return '';
        let s = 0;
        if (typeof v === 'object') { s = v.s || 0; v = v.v; }
        if (v == null || v === '') return s ? `<c r="${colName(ci)}${ri + 1}" s="${s}"/>` : '';
        const ref = `${colName(ci)}${ri + 1}`, st = s ? ` s="${s}"` : '';
        if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
        return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      }).join('');
      const ht = sh.heights && sh.heights[ri];
      return `<row r="${ri + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cells}</row>`;
    }).join('');
    const cols = sh.cols && sh.cols.length
      ? `<cols>${sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const pane = sh.freeze ? `<pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : '';
    const views = `<sheetViews><sheetView workbookViewId="0"${sh.grid === false ? ' showGridLines="0"' : ''}>${pane}</sheetView></sheetViews>`;
    const pr = sh.tab || sh.fit ? `<sheetPr>${sh.tab ? `<tabColor rgb="FF${sh.tab}"/>` : ''}${sh.fit ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr>` : '';
    const filter = sh.filter ? `<autoFilter ref="${sh.filter}"/>` : '';
    const merges = sh.merges && sh.merges.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    const page = `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>${sh.landscape || sh.fit ? `<pageSetup paperSize="9"${sh.landscape ? ' orientation="landscape"' : ''}${sh.fit ? ' fitToWidth="1" fitToHeight="0"' : ''}/>` : ''}${sh.footer ? `<headerFooter><oddFooter>${x(sh.footer)}</oddFooter></headerFooter>` : ''}`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pr}${views}<sheetFormatPr defaultRowHeight="18"/>${cols}<sheetData>${rows}</sheetData>${filter}${merges}${page}</worksheet>`;
  }

  const defs = (sheets, names) => {
    const d = [];
    sheets.forEach((s, i) => {
      const q = `'${names[i].replace(/'/g, "''")}'`;
      if (s.printTitles) { const [a, b] = s.printTitles.split(':'); d.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${x(q)}!$${a}:$${b}</definedName>`); }
      if (s.filter) { const [a, b] = s.filter.split(':'), abs = (r) => r.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2'); d.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${x(q)}!${abs(a)}:${abs(b)}</definedName>`); }
    });
    return d.length ? `<definedNames>${d.join('')}</definedNames>` : '';
  };
  // 樣式表：0～4 給統計匯出用（不要改順序），5 以後是企業版報表
  const C = { navy: 'FF0F2A4A', head: 'FF1F4E79', zebra: 'FFF3F6FA', group: 'FFDCE6F1', line: 'FFD0D7E1', white: 'FFFFFFFF', gray: 'FF64748B', mute: 'FF5B6B80', sub: 'FFC9D6E8' };
  const F = (sz, o = {}) => `<font>${o.b ? '<b/>' : ''}<sz val="${sz}"/>${o.c ? `<color rgb="${o.c}"/>` : ''}<name val="Microsoft JhengHei"/></font>`;
  const FONTS = [F(11), F(11, { b: 1 }), F(18, { b: 1, c: C.white }), F(10, { c: C.sub }), F(11, { b: 1, c: C.white }), F(11, { b: 1, c: C.navy }), F(11, { c: C.mute }), F(9, { c: C.gray })];
  const FILL = (c) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/><bgColor indexed="64"/></patternFill></fill>`;
  const FILLS = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', FILL(C.navy), FILL(C.head), FILL(C.zebra), FILL(C.group)];
  const side = (n, c) => `<${n} style="thin"><color rgb="${c}"/></${n}>`;
  const BORDERS = ['<border><left/><right/><top/><bottom/><diagonal/></border>', `<border>${side('left', C.line)}${side('right', C.line)}${side('top', C.line)}${side('bottom', C.line)}<diagonal/></border>`];
  // [numFmt, font, fill, border, 對齊]
  const XF = [[0, 0, 0, 0], [0, 1, 0, 0], [3, 0, 0, 0], [164, 0, 0, 0], [3, 1, 0, 0],
    [0, 2, 2, 0, 'left" vertical="center" indent="1'], [0, 3, 2, 0, 'left" vertical="center" indent="1'], [0, 4, 3, 1, 'center" vertical="center" wrapText="1'],
    [49, 0, 0, 1, 'left" vertical="center'], [49, 0, 4, 1, 'left" vertical="center'], [49, 0, 0, 1, 'center" vertical="center'], [49, 0, 4, 1, 'center" vertical="center'],
    [0, 5, 5, 1, 'left" vertical="center" indent="1'], [49, 6, 0, 1, 'left" vertical="center'], [0, 7, 0, 0, 'left" vertical="center'], [0, 1, 5, 1, 'center" vertical="center'],
    [49, 6, 0, 1, 'center" vertical="center'], [49, 6, 4, 1, 'left" vertical="center'], [49, 6, 4, 1, 'center" vertical="center']];
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>`
    + `<fonts count="${FONTS.length}">${FONTS.join('')}</fonts><fills count="${FILLS.length}">${FILLS.join('')}</fills><borders count="${BORDERS.length}">${BORDERS.join('')}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${XF.length}">${XF.map(([n, f, fl, b, al]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${fl}" borderId="${b}" xfId="0"${n ? ' applyNumberFormat="1"' : ''}${f ? ' applyFont="1"' : ''}${fl ? ' applyFill="1"' : ''}${b ? ' applyBorder="1"' : ''}${al ? ` applyAlignment="1"><alignment horizontal="${al}"/></xf>` : '/>'}`).join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  function build(sheets) {
    const used = new Set();
    const names = sheets.map((s, i) => {
      let n = String(s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Sheet${i + 1}`;
      while (used.has(n)) n = n.slice(0, 28) + i;
      used.add(n);
      return n;
    });
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${defs(sheets, names)}</workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', STYLES],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
    ];
    return zip(files);
  }

  root.XLSXW = { build };
  if (typeof module !== 'undefined') module.exports = root.XLSXW;
})(typeof window !== 'undefined' ? window : globalThis);

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    let str = String(val ?? '');
    // A name like "=HYPERLINK(...)" would run as a formula in Excel. Phone numbers (+91...) stay.
    if (typeof val === 'string' && /^([=@\t\r]|[+-](?![\d\s]))/.test(str)) str = `'${str}`;
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))];
  // Prepend UTF-8 BOM so Excel opens English + Gujarati cleanly
  const content = '\uFEFF' + csvLines.join('\n');
  downloadTextFile(filename, content, 'text/csv;charset=utf-8;');
}

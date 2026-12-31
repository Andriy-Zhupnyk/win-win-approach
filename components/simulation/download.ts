// Starts a browser download of text built in the browser (spec 0025): no
// server round trip.
export function downloadText(
  fileName: string,
  mimeType: string,
  content: string,
): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

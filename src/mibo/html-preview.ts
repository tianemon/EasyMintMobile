/** Keep the attachment in its own opaque frame. Never mount the editor's RPC bridge here. */
export function htmlPreviewDocument(raw: string): string {
  const escaped = raw.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<!doctype html><html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body,iframe{width:100%;height:100%;padding:0;margin:0;border:0;display:block}body{overflow:hidden}</style>
</head><body><iframe title="HTML" sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${escaped}"></iframe></body></html>`;
}

export function allowPreviewNavigation({url}: {url:string}): boolean {
  return url === 'about:blank' || url === 'about:srcdoc' || url.startsWith('about:srcdoc#');
}

import type { GuestReply } from "./mibo-package";

// The parent document contains no plugin code. Android can expose the RN
// message function to subframes, so only the parent knows the relay nonce.
const js = (v: unknown) =>
  JSON.stringify(v)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
export function pluginDocument(source: string, nonce: string) {
  return (
    '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><meta charset="utf-8">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; frame-src 'self' about:; base-uri 'none'; form-action 'none'\">" +
    "<style>html,body,iframe{height:100%;width:100%;display:block;padding:0;margin:0;border:0}</style>" +
    '<iframe sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><script>(function(){' +
    'const f=document.querySelector("iframe"),key=' +
    js(nonce) +
    ";" +
    'window.addEventListener("message",e=>{if(e.source===f.contentWindow&&e.origin==="null")window.ReactNativeWebView.postMessage(JSON.stringify({key,value:e.data}))});' +
    'window.reply=v=>f.contentWindow.postMessage(v,"*");f.srcdoc=' +
    js(source) +
    ";})();</script>"
  );
}
export function relayReply(reply: GuestReply) {
  return "window.reply?.(" + js(reply) + ");true;";
}
export function relayMessage(raw: string, nonce: string) {
  try {
    const parsed = JSON.parse(raw);
    return parsed?.key === nonce ? (parsed.value as unknown) : undefined;
  } catch {
    return;
  }
}

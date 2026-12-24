import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { pluginDocument, relayMessage, relayReply } from "../src/mibo/package-frame.ts";
import {
  availablePlacements,
  createGuestChannel,
  launchAvailable,
  loadPackagePage,
  packageBridge,
  packageRef,
} from "../src/mibo/mibo-package.ts";

const entry = {
  enabled: true,
  id: "test",
  revision: 7,
  installId: "a",
  digest: "release",
  placements: [
    { slot: "mibo.features", command: "open", view: { digest: "v1", id: "page", offline: true } },
    { slot: "mibo.composer.actions", command: "open", view: { digest: "v1", id: "page", offline: true } },
  ],
};
const dir = { protocol: 1, revision: 10, items: [entry] };
const [page] = availablePlacements(dir, "mibo.features");

test("the native frame accepts the active relay and keeps user input out of HTML", () => {
  const posted = [],
    received = [];
  const nested = { postMessage: (x) => received.push(x) };
  const frame = { contentWindow: nested };
  const secret = "nonce-of-parent";
  const src = "<html><script>document.title='yes'</script><body>&\u2028</body></html>";
  const html = pluginDocument(src, secret);
  assert.match(html, /sandbox="allow-scripts"/);
  assert.doesNotMatch(html, /allow-same-origin|allow-popups|allow-top-navigation/);
  assert.equal(html.split("</script>").length, 2);
  const win = {
    ReactNativeWebView: { postMessage: (m) => posted.push(m) },
    addEventListener: (_, fn) => (win.emit = fn),
  };
  vm.runInNewContext(html.split("<script>")[1].split("</script>")[0], {
    document: { querySelector: () => frame },
    window: win,
  });
  assert.equal(frame.srcdoc, src);
  assert.equal(frame.srcdoc.includes(secret), false);
  const data = { channel: packageBridge, type: "ready" };
  win.emit({ data, source: nested, origin: "https://another.invalid" });
  win.emit({ data, source: {}, origin: "null" });
  assert.equal(posted.length, 0);
  win.emit({ data, source: nested, origin: "null" });
  assert.equal(posted.length, 1);
  assert.deepEqual(relayMessage(posted[0], secret), data);
  assert.equal(relayMessage(posted[0], "wrong"), undefined);
  assert.equal(relayMessage(JSON.stringify(data), secret), undefined);
  const answer = { type: "init", context: { text: "</script> ; window.bad=true" } };
  vm.runInNewContext(relayReply(answer), { window: win });
  assert.equal(win.bad, undefined);
  assert.equal(received[0].context.text, answer.context.text);
});
test("navigation and reconnect do not replay actions or pass through arbitrary methods", async () => {
  assert.equal(availablePlacements(dir, "mibo.settings").length, 0);
  assert.equal(launchAvailable({ ...dir, items: [{ ...entry, revision: 8 }] }, page), false);
  assert.equal(launchAvailable({ ...dir, items: [{ ...entry, enabled: false }] }, page), false);
  const results = [],
    events = [];
  const rpc = async (request) => {
    events.push(request);
    return "ok";
  };
  const channel = createGuestChannel(
    { ...page, context: { text: "one" } },
    () => "unique",
    (msg) => results.push(msg),
    () => results.push("closed"),
  );
  channel.update(rpc, false, "zh-CN");
  const send = (data) => channel.receive({ ...data, channel: packageBridge });
  const call = {
    id: 1,
    type: "call",
    operation: "go",
    input: { text: "x" },
    ref: "other",
    method: "admin",
    requestId: "guest",
  };
  await send(call);
  assert.equal(events.length, 0);
  await send({ type: "ready" });
  assert.equal(results[0].context.text, "one");
  await send({ type: "admin", request: { action: "install" } });
  await send(call);
  await send(call);
  assert.deepEqual(events, [
    {
      action: "invoke",
      ref: packageRef(entry),
      command: "open",
      operation: "go",
      input: { text: "x" },
      requestId: "unique",
    },
  ]);
  channel.update(undefined, true, "zh-CN");
  await send({ ...call, id: 2 });
  assert.equal(results.at(-1).error, "PLUGIN_OFFLINE");
  channel.update(rpc, false, "zh-CN");
  assert.equal(results.at(-1).online, true);
  const before = results.length;
  const last = send({ ...call, id: 3 });
  channel.dispose();
  await last;
  assert.equal(results.length, before);
});
test("only verified offline artifacts for this specific pairing are reusable", async () => {
  const map = new Map();
  const cache = {
    read: async (k) => map.get(k),
    write: async (k, v) => map.set(k, v),
    sha: async (data) => (data === "html" ? "v1" : "unknown"),
  };
  const rpc = async () => ({ html: "html", digest: "v1" });
  await loadPackagePage("phone", page, cache, rpc);
  assert.equal(await loadPackagePage("phone", page, cache), "html");
  await assert.rejects(loadPackagePage("other", page, cache), /OFFLINE/);
  await assert.rejects(
    loadPackagePage("other", page, cache, async () => ({ html: "other", digest: "v1" })),
    /INTEGRITY/,
  );
  assert.equal(map.size, 1);
});
test("a settings edit keeps the active page, a disable/reactivation starts a new one",()=>{
 const initial={...entry,activeSince:1}
 const original={...page,entry:initial}
 assert.equal(launchAvailable({...dir,items:[{...initial,revision:9}]},original),true)
 assert.equal(launchAvailable({...dir,items:[{...initial,revision:10,activeSince:10}]},original),false)
})

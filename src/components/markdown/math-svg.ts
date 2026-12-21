// Loaded only for complete math tokens. Base/AMS TeX, glyphs and the DOM adaptor are
// pure JS and bundled offline. No browser, network resource loader, HTML or TeX extensions.
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

export function formulaSvg(tex: string, display: boolean) {
  if (!tex.trim() || tex.length > 8192) return null;
  try {
    // A formula cannot define a macro, tag or reference in another message.
    const doc = mathjax.document('', {
      InputJax: new TeX({ packages: ['base','ams'], maxBuffer: 8192, maxMacros: 500, formatError: () => { throw Error('TeX'); } }),
      OutputJax: new SVG({fontCache: 'none'}),
    });
    const svg = adaptor.firstChild(doc.convert(tex, {display}));
    if (!svg || !('attributes' in svg) || svg.kind !== 'svg') return null;
    const box = adaptor.getAttribute(svg, 'viewBox')?.split(/\s+/).map(Number);
    if (!box || box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0 || box[2] > 100000 || box[3] > 24000) return null;
    // RN supplies numeric dimensions and sets the baseline with a native transform.
    adaptor.removeAttribute(svg, 'style');
    const xml = adaptor.outerHTML(svg);
    if (xml.length > 256000 || /<(?:a|image|script|foreignObject)\b|\s(?:xlink:)?href=/i.test(xml)) return null;
    return {xml, emWidth: box[2] / 1000, emHeight: box[3] / 1000, emDepth: Math.max(0, box[1] + box[3]) / 1000};
  } catch { return null; }
}

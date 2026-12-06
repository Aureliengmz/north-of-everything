// Personalised link preview: /?from=Léo&l=fr -> "Léo a envoyé sa lettre au Père Noël…" in og/twitter titles.
import type { Config, Context } from "@netlify/edge-functions";

const T: Record<string, (n: string) => [string, string]> = {
  en: (n) => [`${n} sent a letter to Santa ✉️ Write yours`, `${n} just sent a wish to the North Pole. Write your own letter to Santa and follow it to the workshop.`],
  fr: (n) => [`${n} a envoyé sa lettre au Père Noël ✉️ Écris la tienne`, `${n} vient d’envoyer un vœu au pôle Nord. Écris ta lettre au Père Noël et suis-la jusqu’à l’atelier.`],
  es: (n) => [`${n} ha enviado su carta a Papá Noel ✉️ Escribe la tuya`, `${n} acaba de enviar un deseo al Polo Norte. Escribe tu carta a Papá Noel y síguela hasta el taller.`],
  it: (n) => [`${n} ha spedito la sua letterina a Babbo Natale ✉️ Scrivi la tua`, `${n} ha appena spedito un desiderio al Polo Nord. Scrivi la tua letterina e seguila fino al laboratorio.`],
  de: (n) => [`${n} hat einen Brief an den Weihnachtsmann geschickt ✉️ Schreib deinen`, `${n} hat gerade einen Wunsch zum Nordpol geschickt. Schreib deinen Brief und folge ihm bis zur Werkstatt.`],
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export default async (req: Request, ctx: Context) => {
  const u = new URL(req.url);
  const from = (u.searchParams.get("from") || "").replace(/\s+/g, " ").trim().slice(0, 24);
  const ua = req.headers.get("user-agent") || "";
  // link-preview bots get a tiny page with just the tags (the real page is ~8 MB, some preview tools give up on it)
  if (/bot|crawler|spider|facebookexternalhit|facebookcatalog|embedly|quora link preview|outbrain|pinterest|slack|vkshare|w3c_validator|whatsapp|telegram|discord|linkedin|skype|iframely|redditbot|applebot|google-inspectiontool|opengraph|metatags|preview/i.test(ua)) {
    const lang = (u.searchParams.get("l") || "en").slice(0, 2).toLowerCase();
    const [t0, d0] = from ? (T[lang] || T.en)(esc(from)) : ["North of Everything ✉️ Write your letter to Santa", "Write a wish, follow your letter across the North Pole, help the elves and ride Santa's sleigh."];
    const site = "https://northofeverything.lumaris.works/", img = site + "og.jpg";
    const html = `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${t0}</title><meta name="description" content="${d0}"><link rel="canonical" href="${site}"><meta property="og:type" content="website"><meta property="og:site_name" content="North of Everything"><meta property="og:url" content="${esc(u.toString())}"><meta property="og:title" content="${t0}"><meta property="og:description" content="${d0}"><meta property="og:image" content="${img}"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Santa, his reindeer and three elves waving in the snowy village"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t0}"><meta name="twitter:description" content="${d0}"><meta name="twitter:image" content="${img}"></head><body><h1>North of Everything</h1><p>${d0}</p><a href="${site}">Open</a></body></html>`;
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
  }
  if (!from) return; // untouched page
  const res = await ctx.next();
  if (!res.body || !(res.headers.get("content-type") || "").includes("text/html")) return res;
  const lang = (u.searchParams.get("l") || "en").slice(0, 2).toLowerCase();
  const [title, desc] = (T[lang] || T.en)(esc(from));
  const rewrite = (h: string) => h
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${desc}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${desc}$2`);
  const enc = new TextEncoder(), dec = new TextDecoder();
  let acc = new Uint8Array(0), done = false;
  const flushHead = (c: TransformStreamDefaultController<Uint8Array>) => {
    let cut = acc.lastIndexOf(0x3e); // '>' is never inside a multi-byte UTF-8 sequence
    if (cut < 0) cut = acc.length - 1;
    c.enqueue(enc.encode(rewrite(dec.decode(acc.subarray(0, cut + 1)))));
    if (cut + 1 < acc.length) c.enqueue(acc.subarray(cut + 1));
    done = true; acc = new Uint8Array(0);
  };
  const ts = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) {
      if (done) { c.enqueue(chunk); return; }
      const n = new Uint8Array(acc.length + chunk.length); n.set(acc); n.set(chunk, acc.length); acc = n;
      if (acc.length > 4096 && (dec.decode(acc.subarray(0, Math.min(acc.length, 65536))).includes("twitter:image") || acc.length > 262144)) flushHead(c);
    },
    flush(c) { if (!done && acc.length) flushHead(c); },
  });
  const h = new Headers(res.headers); h.delete("content-length"); h.set("cache-control", "public, max-age=0, must-revalidate");
  return new Response(res.body.pipeThrough(ts), { status: res.status, headers: h });
};

export const config: Config = { path: "/" };

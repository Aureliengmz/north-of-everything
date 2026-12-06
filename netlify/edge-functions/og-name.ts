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

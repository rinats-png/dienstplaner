#!/usr/bin/env node
/* ==========================================================================
   W182 (F25, docs/acc45/F25-LASTABNAHME.md §3) — INTEGRITÄT VOR UND NACH EINEM LASTLAUF

     CENTRIC_PFEFFER=<Pfeffer der Instanz> \
     node werkzeug/integritaet-abdruck.mjs sammeln --daten=<data> --zustand=<zustand> --aus=<vorher.json>
     node werkzeug/integritaet-abdruck.mjs vergleichen <vorher.json> <nachher.json> [--json]

   NUR LESEND, für eine Wegwerfinstanz oder eine zurückgespielte Kopie (nie gegen die laufende Produktion: der
   Prozess liest die Ablage direkt). Gesammelt wird:
   - je Raum (kern:… und Altform bestand:…), streng gelesen (bestandLesenStreng): Abdruck des Kerns (kernAbdruck)
     und jeder Monatsscherbe (abdruck), nach demselben Zerlegen wie beim Schreiben;
   - je Betrieb und abgeschlossenem Monat: der beim Abschluss gespeicherte `abdruck` und der heute nachgerechnete
     Ist-Abdruck (istAbdruck) — sie müssen gleich sein;
   - Bücher im Zustand: Löschbuch (Kette `vor`/`mac` je Eintrag, Siegel; loeschbuchPruefen), Widerrufbuch und
     Kontowiderrufbuch (Siegel). Gespeichert werden nur MACs, Anzahlen und SHA-256 der Schlüssel, keine Kennungen.
     Ohne CENTRIC_PFEFFER werden die Bücher nicht geprüft, nie mit einem geratenen Pfeffer — das ist ein Befund.
   Fail-closed: 0 Räume oder ungeprüfte Bücher sind Befunde; „sammeln“ endet dann mit Exit 1.

   Vergleich vorher → nachher:
     Befund (Exit 1): keine Räume (vorher oder nachher); Bücher nicht geprüft; Raum verschwunden; Raum oder Buch unlesbar bzw. Siegel/Kette falsch; Abschluss-Abdruck stimmt
       nicht mit dem Ist überein; Löschbuch-Kette nicht fortgesetzt (ein früherer MAC fehlt oder ist anders); ein
       Widerruf ist verschwunden; ein abgeschlossener Monat ist nicht mehr abgeschlossen.
     Änderung (nur berichtet): neue Räume, geänderte Kerne und Scherben (eine Last schreibt), neue Bucheinträge.
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

const sha = (s) => createHash("sha256").update(String(s)).digest("hex");
const fehlerText = (e) => String((e && e.message) || e).slice(0, 200);

/**
 * @param {{daten: string, zustand?: string, pfeffer?: string}} o
 */
export async function sammeln(o) {
  process.env.CENTRIC_DATEN = path.resolve(o.daten);
  process.env.CENTRIC_ABLAGE = "dateien";
  const pfeffer = o.pfeffer || "";
  if (pfeffer) process.env.CENTRIC_PFEFFER = pfeffer;
  const { getStore } = await import("../server/lib/ablage.mjs");
  const { bestandLesenStreng, altBestandSchluessel } = await import("../server/lib/bestand.mjs");
  const { zerlegen, kernAbdruck, abdruck } = await import("../server/lib/scherben.mjs");
  const { istAbdruck } = await import("../server/lib/monatsabschluss.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });

  const altPraefix = String(altBestandSchluessel("")).replace(/:?$/, ":");
  const raeume = new Set();
  for (const { key } of (await store.list({ prefix: "kern:" })).blobs) raeume.add(key.slice(5));
  for (const { key } of (await store.list({ prefix: altPraefix })).blobs) raeume.add(key.slice(altPraefix.length));

  const aus = { fassung: 1, erstellt: new Date().toISOString(), raeume: {}, buecher: {} };
  for (const raum of [...raeume].sort()) {
    try {
      const g = await bestandLesenStreng(store, raum, { merken: false });
      if (!g) { aus.raeume[raum] = { fehler: "fehlt" }; continue; }
      const { kern, scherben } = zerlegen(g.bestand);
      const s = {};
      for (const k of [...scherben.keys()].sort()) s[k] = abdruck(scherben.get(k));
      const abschluesse = {};
      for (const m of (g.bestand.mandanten || [])) {
        for (const [monat, e] of Object.entries(m.monatsabschluss || {}).sort()) {
          if (!e || !e.abgeschlossen) continue;
          const ist = istAbdruck(m, monat);
          abschluesse[`${m.id}|${monat}`] = { gespeichert: e.abdruck ?? null, ist, gleich: e.abdruck === undefined || e.abdruck === ist };
        }
      }
      aus.raeume[raum] = { kern: kernAbdruck(kern), scherben: s, abschluesse };
    } catch (e) { aus.raeume[raum] = { fehler: fehlerText(e) }; }
  }

  if (o.zustand && pfeffer) {
    const L = await import("../server/lib/loeschbuch.mjs");
    const W = await import("../server/lib/widerrufbuch.mjs");
    const K = await import("../server/lib/kontowiderrufbuch.mjs");
    try {
      const b = await L.loeschbuchLesen(o.zustand, { pfeffer });
      aus.buecher.loeschbuch = b ? { da: true, ok: true, macs: b.eintraege.map((e) => e.mac) } : { da: false };
    } catch (e) { aus.buecher.loeschbuch = { da: true, ok: false, fehler: fehlerText(e) }; }
    try {
      const b = await W.buchLesen(o.zustand, { pfeffer });
      aus.buecher.widerrufbuch = b ? { da: true, ok: true, eintraege: Object.keys(b.eintraege).map(sha).sort(),
        betriebe: Object.keys(b.betriebe).length } : { da: false };
    } catch (e) { aus.buecher.widerrufbuch = { da: true, ok: false, fehler: fehlerText(e) }; }
    try {
      const b = await K.kontobuchLesen(o.zustand, { pfeffer });
      aus.buecher.kontobuch = b ? { da: true, ok: true, siegel: b.siegel } : { da: false };
    } catch (e) { aus.buecher.kontobuch = { da: true, ok: false, fehler: fehlerText(e) }; }
  } else aus.buecher = { nichtGeprueft: o.zustand ? "kein CENTRIC_PFEFFER" : "kein --zustand" };
  return aus;
}

/** @returns {{befunde: string[], aenderungen: string[]}} */
export function vergleichen(vorher, nachher) {
  const befunde = [], aenderungen = [];
  if (!Object.keys(vorher.raeume || {}).length) befunde.push("keine Räume gesammelt (vorher) — falscher --daten-Ordner?");
  if (!Object.keys(nachher.raeume || {}).length) befunde.push("keine Räume gesammelt (nachher) — falscher --daten-Ordner?");
  for (const [raum, v] of Object.entries(vorher.raeume || {})) {
    const n = (nachher.raeume || {})[raum];
    if (!n) { befunde.push(`Raum ${raum} fehlt nachher`); continue; }
    if (n.fehler) { befunde.push(`Raum ${raum} nachher nicht lesbar: ${n.fehler}`); continue; }
    if (v.fehler) continue;
    if (v.kern !== n.kern) aenderungen.push(`Raum ${raum}: Kern geändert`);
    for (const k of Object.keys(v.scherben)) {
      if (!(k in n.scherben)) befunde.push(`Raum ${raum}: Scherbe ${k} fehlt nachher`);
      else if (v.scherben[k] !== n.scherben[k]) aenderungen.push(`Raum ${raum}: Scherbe ${k} geändert`);
    }
    for (const k of Object.keys(n.scherben)) if (!(k in v.scherben)) aenderungen.push(`Raum ${raum}: Scherbe ${k} neu`);
    for (const k of Object.keys(v.abschluesse || {}))
      if (!(n.abschluesse || {})[k]) befunde.push(`Raum ${raum}: Monat ${k} nachher nicht mehr abgeschlossen`);
  }
  for (const [raum, n] of Object.entries(nachher.raeume || {})) {
    if (!(raum in (vorher.raeume || {}))) aenderungen.push(`Raum ${raum} neu`);
    if (n.fehler && !(raum in (vorher.raeume || {}))) befunde.push(`Raum ${raum} nachher nicht lesbar: ${n.fehler}`);
    for (const [k, a] of Object.entries(n.abschluesse || {}))
      if (!a.gleich) befunde.push(`Raum ${raum}: Abschluss ${k} — gespeicherter Abdruck ≠ Ist`);
  }
  const bv = vorher.buecher || {}, bn = nachher.buecher || {};
  if (bn.nichtGeprueft || bv.nichtGeprueft) befunde.push(`Bücher nicht geprüft (${bn.nichtGeprueft || bv.nichtGeprueft})`);
  else {
    for (const name of ["loeschbuch", "widerrufbuch", "kontobuch"]) {
      const a = bv[name] || {}, b = bn[name] || {};
      if (b.da && !b.ok) befunde.push(`${name} nachher ungültig: ${b.fehler}`);
      if (a.da && !b.da) befunde.push(`${name} fehlt nachher`);
    }
    const lv = bv.loeschbuch, ln = bn.loeschbuch;
    if (lv && ln && lv.ok && ln.ok) {
      const alt = lv.macs || [], neu = ln.macs || [];
      if (neu.length < alt.length || alt.some((m, i) => neu[i] !== m)) befunde.push("Löschbuch: Kette nicht fortgesetzt (früherer Eintrag fehlt oder ist anders)");
      else if (neu.length > alt.length) aenderungen.push(`Löschbuch: ${neu.length - alt.length} neue Einträge`);
    }
    const wv = bv.widerrufbuch, wn = bn.widerrufbuch;
    if (wv && wn && wv.ok && wn.ok) {
      const da = new Set(wn.eintraege);
      const weg = wv.eintraege.filter((k) => !da.has(k)).length;
      if (weg) befunde.push(`Widerrufbuch: ${weg} Widerruf(e) verschwunden`);
      if (wn.eintraege.length > wv.eintraege.length - weg) aenderungen.push(`Widerrufbuch: ${wn.eintraege.length - (wv.eintraege.length - weg)} neue Einträge`);
    }
  }
  return { befunde, aenderungen };
}

const arg = (n, v) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : v; };
async function main() {
  const befehl = process.argv[2];
  if (befehl === "sammeln") {
    const daten = arg("daten", "");
    if (!daten) { console.error("--daten=<ordner> fehlt"); process.exit(2); }
    const erg = await sammeln({ daten, zustand: arg("zustand", ""), pfeffer: process.env.CENTRIC_PFEFFER || "" });
    const text = `${JSON.stringify(erg, null, 1)}\n`;
    if (arg("aus", "")) writeFileSync(arg("aus", ""), text, { flag: "wx" }); else process.stdout.write(text);
    const zahl = Object.keys(erg.raeume).length;
    const kaputt = Object.entries(erg.raeume).filter(([, r]) => r.fehler).length;
    console.error(`${zahl} Räume gesammelt, ${kaputt} nicht lesbar.`);
    if (!zahl) console.error("BEFUND  keine Räume gesammelt — falscher --daten-Ordner?");
    if (erg.buecher.nichtGeprueft) console.error(`BEFUND  Bücher nicht geprüft (${erg.buecher.nichtGeprueft})`);
    process.exit(kaputt || !zahl || erg.buecher.nichtGeprueft ? 1 : 0);
  } else if (befehl === "vergleichen") {
    const [a, b] = process.argv.slice(3).filter((x) => !x.startsWith("--"));
    const erg = vergleichen(JSON.parse(readFileSync(a, "utf8")), JSON.parse(readFileSync(b, "utf8")));
    if (process.argv.includes("--json")) process.stdout.write(`${JSON.stringify(erg, null, 1)}\n`);
    else {
      for (const x of erg.befunde) console.log(`BEFUND  ${x}`);
      for (const x of erg.aenderungen) console.log(`Änderung ${x}`);
      console.log(`${erg.befunde.length} Befunde, ${erg.aenderungen.length} Änderungen.`);
    }
    process.exit(erg.befunde.length ? 1 : 0);
  } else { console.error("Befehl: sammeln | vergleichen"); process.exit(2); }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(fehlerText(e)); process.exit(2); });

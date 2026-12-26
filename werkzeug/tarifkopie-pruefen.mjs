#!/usr/bin/env node
/* ==========================================================================
   TARIFKOPIE-PRÜFEN — die gespeicherte Tarifkopie (db.tarife) gegen die Altversion der Preisquelle (W14 L-1)

     node werkzeug/tarifkopie-pruefen.mjs <ablagedatei.json[.gz]>

   Liest NUR (eine Datei, z. B. den Kern des Betreiberraums aus einer Sicherung) und gibt aus:
     - je Tarifeintrag und Feld (grund, planerInklusive, standorteInklusive, paketeFrei) die Abweichung zwischen
       gespeicherter Kopie und stufenFuer(ALTE_PREISVERSION) — der Version, mit der Bestände ohne Versionsangabe rechnen;
     - je Betrieb (nur die Kennung, kein Name, keine Person) Tarif und Preisversion, und ob er mit der Altversion rechnet.
   Keine Personendaten, keine Schreibwege, kein Netz. Exit 0 = keine Abweichung, 1 = Abweichung, 2 = Datei unbrauchbar.
   ========================================================================== */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { stufenFuer } from "../src/stufen.js";
import { ALTE_PREISVERSION, preisversionFuer } from "../server/lib/preise.mjs";

/** Dieselben Felder wie die Betreiberkonsole (src/ansichten/betreiber-tarife.jsx KOPIE_FELDER). */
export const KOPIE_FELDER = ["grund", "planerInklusive", "standorteInklusive", "paketeFrei"];

/** Den Bestand in einer Ablagedatei finden: oben, oder unter bestand/daten/kern. */
export function bestandAus(obj) {
  for (const b of [obj, obj?.bestand, obj?.daten, obj?.kern])
    if (b && typeof b === "object" && (Array.isArray(b.tarife) || Array.isArray(b.mandanten))) return b;
  return null;
}

/** Abweichungen der Kopie und Betriebsübersicht — reine Funktion, ohne Namen. */
export function tarifkopiePruefen(bestand, heute = new Date().toISOString().slice(0, 7)) {
  const alt = stufenFuer(ALTE_PREISVERSION);
  const kopie = Array.isArray(bestand.tarife) ? bestand.tarife : [];
  const abweichungen = [];
  for (const t of kopie) {
    const s = alt.find((x) => t && x.id === t.id);
    if (!s) { abweichungen.push({ tarif: String(t?.id), feld: "*", gespeichert: "unbekannter Tarif", quelle: null }); continue; }
    for (const k of KOPIE_FELDER) if (t[k] !== s[k]) abweichungen.push({ tarif: t.id, feld: k, gespeichert: t[k] ?? null, quelle: s[k] });
  }
  for (const s of alt) if (!kopie.some((t) => t && t.id === s.id)) abweichungen.push({ tarif: s.id, feld: "*", gespeichert: "fehlt", quelle: "vorhanden" });
  const betriebe = (Array.isArray(bestand.mandanten) ? bestand.mandanten : []).filter((m) => m && typeof m === "object").map((m) => ({
    id: String(m.id), tarif: m.tarif ?? null, status: m.status ?? null,
    preisversion: preisversionFuer(m, heute), altversion: preisversionFuer(m, heute) === ALTE_PREISVERSION,
  }));
  return { abweichungen, betriebe };
}

function lies(pfad) {
  const roh = readFileSync(pfad);
  const text = roh[0] === 0x1f && roh[1] === 0x8b ? gunzipSync(roh).toString("utf8") : roh.toString("utf8");
  return JSON.parse(text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pfad = process.argv[2];
  if (!pfad || pfad === "--hilfe") {
    console.log("Aufruf: node werkzeug/tarifkopie-pruefen.mjs <ablagedatei.json[.gz]>  (nur lesend)");
    process.exit(pfad ? 0 : 2);
  }
  let b;
  try { b = bestandAus(lies(pfad)); } catch (e) { console.error(`nicht lesbar: ${String(e.message).slice(0, 120)}`); process.exit(2); }
  if (!b) { console.error("kein Bestand mit tarife/mandanten in der Datei"); process.exit(2); }
  const r = tarifkopiePruefen(b);
  console.log(`Tarifkopie gegen Altversion ${ALTE_PREISVERSION}: ${r.abweichungen.length ? `${r.abweichungen.length} Abweichung(en)` : "keine Abweichung"}`);
  for (const a of r.abweichungen) console.log(`  Tarif ${a.tarif}  Feld ${a.feld}: gespeichert ${JSON.stringify(a.gespeichert)}, Quelle ${JSON.stringify(a.quelle)}`);
  console.log(`Betriebe: ${r.betriebe.length}, davon mit Altversion ${r.betriebe.filter((x) => x.altversion).length}`);
  for (const m of r.betriebe) console.log(`  Betrieb ${m.id}  Tarif ${m.tarif}  Status ${m.status}  Preisversion ${m.preisversion}`);
  process.exit(r.abweichungen.length ? 1 : 0);
}

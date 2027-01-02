/* ==========================================================================
   Abnahme B, B10 (W82, Koordinator): ein synthetischer, vollständiger Stempel einer Beschäftigten im Vormonat des Abnahmetags,
   damit „korrigieren nach dem Wiederöffnen“ wirklich eine Korrektur prüft (vorher: kein Stempel im Vormonat, Schritt übersprungen).
   Eine Beschäftigte, nicht Leitung oder Planung: deren Zeit entscheidet seit W78 F4 nur eine ältere zweite Person.
   Läuft als eigener Prozess gegen die Wegwerfablage des lokalen Testservers (global-setup.mjs), zwischen zwei Anfragen —
   der Lesecache des Servers gilt nur unter einer Raumsperre (bestand.mjs). Nur erfundene Daten.
   Aufruf: node e2e/abnahme-b-seed.mjs <raum> <personId> <tag JJJJ-MM-TT>   (CENTRIC_DATEN, CENTRIC_ABLAGE=dateien)
   ========================================================================== */
const [raum, personId, tag] = process.argv.slice(2);
if (!raum || !personId || !/^\d{4}-\d{2}-\d{2}$/.test(String(tag))) throw new Error("Aufruf: <raum> <personId> <tag>");
if (!process.env.CENTRIC_DATEN || process.env.CENTRIC_ABLAGE !== "dateien") throw new Error("Nur gegen die Wegwerfablage des Testservers.");

const { getStore } = await import("../server/lib/ablage.mjs");
const B = await import("../server/lib/bestand.mjs");
const store = getStore({ name: "centric", consistency: "strong" });
const mit = await B.bestandLesenStreng(store, raum);
if (!mit) throw new Error("Kein Bestand im Raum.");
const m = mit.bestand.mandanten[0];
if (!(m.personen || []).some((p) => p && String(p.id) === String(personId) && p.rolle === "mitarbeiter")) throw new Error("Keine Beschäftigte mit dieser Kennung.");
const k = `${personId}|${tag}`;
/* 06:02–14:01 Berliner Zeit, als UTC je nach Sommer- oder Winterzeit des Tages. */
const versatzH = Number((new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset" })
  .formatToParts(new Date(`${tag}T12:00:00Z`)).find((x) => x.type === "timeZoneName") || { value: "GMT+1" }).value.replace("GMT", "")) || 1;
const utc = (hhmm) => new Date(Date.parse(`${tag}T${hhmm}:00.000Z`) - versatzH * 3600_000).toISOString();
const einstempeln = { ...(m.einstempeln || {}), [k]: { start: "06:02", startAm: utc("06:02"), ende: "14:01", endeAm: utc("14:01") } };
const erfassung = { ...(m.erfassung || {}), [k]: { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" } };
const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x, i) => (i === 0 ? { ...m, einstempeln, erfassung } : x)) };
const erg = await B.bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "E2E-Seed (synthetisch)" });
if (!erg.ok) throw new Error("Seed nicht geschrieben (Stand bewegt).");

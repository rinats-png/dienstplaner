/* ==========================================================================
   LÖSCHVORSCHAU (W14) — was nimmt /api/raum-loeschen mit, und was für ein Raum ist das?

   Rein lesend. Die Löschung selbst bleibt in raumloeschung.mjs; hier entsteht kein Löschweg.

   Art des Raums, nur aus dem, was der Server selbst weiß:
     demo   Kennung „demo-…“, mindestens ein Demozugang, kein Zugang und keine Mitgliedschaft außerhalb der Demo
     test   Kennung „t-…“ (nur /starten bildet sie), ein selbst angelegter Betrieb, ALLE Betriebe in der Testphase
     kunde  alles andere — auch alles, was sich nicht vollständig lesen lässt
   Der Status „test“ allein zählt nicht: Jeder neu eingerichtete Betrieb startet so (testraum.mjs).

   `stand` bindet die Bestätigung an genau diese Vorschau: Art, Daten (ETag von Kern, Monaten, Standvermerken,
   Journal), Zugänge, Mitgliedschaften, Sicherungen und die übrigen Einträge. Nicht gebunden und nicht gezählt ist,
   was sich ohne Zutun eines Menschen im Raum laufend ändert (Sitzungen, Sicherungsschlüssel, Versandvermerke,
   Zwischenstände) — es geht bei der Löschung mit.
   ========================================================================== */

import { createHash } from "node:crypto";
import { bestandKernLesenStreng, journalSchluessel } from "./bestand.mjs";

/** Raum-Präfixe (<art>:<raum>:) je Zeile der Vorschau. Vollständigkeit gegen raumloeschung.mjs prüft w14-loeschvorschau.test.js. */
export const GEZAEHLT = Object.freeze({
  monatsstaende: ["scherbe"],
  sicherungen: ["sicherung"],
  plaene: ["planhistorie", "veroeffentlicht"],
  einsatznachweise: ["einsatznachweis"],
  rueckmeldungen: ["rueckmeldung"],
  weitere: ["stand", "journal-beiseite", "beiseite", "push", "zustellung", "unzustellbar", "mailbest", "importerledigt",
    "feedperson", "erstleitung-marke", "erstleitung-regime",
    "fruehere-kennungen", "einladungsstapel", "ausfallkette", "mitbestimmung", "branchenregelwerke"],
});
export const FLUECHTIG = Object.freeze(["zustellclaim", "zustellwarte", "zustellquote", "mailbestcode", "teilanfrage", "brist", "bragg", "aenderungsstand", "datenrettung",
  "ausfallwarte", "ausfallclaim", "ausfallmeta"]);
/* Schlüssel ohne Raum im Namen: am Feld des Eintrags erkannt, wie in raumloeschung.mjs. */
const NACH_FELD = [["feed:", "bestand"], ["identitaetsklaerung:", "raum"], ["personenverknuepfung:", "raum"], ["personentrennung:", "raum"],
  ["einladung:", "raum"], ["rueckrufweg:", "raum"], ["vertretung:", "raum"]];
const MIT_INHALT = new Set(["scherbe", "stand"]);

/** Die Eingabe, die die Löschung bestätigt. Ein Kundenraum verlangt mehr als den Raumnamen. */
export const bestaetigungFuer = (raum, art) => (art === "demo" || art === "test" ? raum : `KUNDENRAUM ${raum}`);

function artBestimmen(raum, { betriebe, unlesbar, demozugaenge, kundenzugaenge, mitgliedschaften }) {
  if (unlesbar.length) return ["kunde", "Nicht alles ist lesbar — nicht eindeutig als Demo- oder Testraum erkennbar."];
  if (raum.startsWith("demo-")) {
    if (kundenzugaenge || mitgliedschaften)
      return ["kunde", "Die Kennung beginnt mit „demo-“, der Raum hat aber Zugänge außerhalb der Demo."];
    /* Die Vorsilbe allein genügt nicht: Ein Kundenraum ohne jeden Zugang sähe sonst wie eine Demo aus. */
    if (!demozugaenge) return ["kunde", "Die Kennung beginnt mit „demo-“, der Raum hat aber keinen Demozugang."];
    return ["demo", "Kennung „demo-…“, nur Demozugänge."];
  }
  if (raum.startsWith("t-") && betriebe.some((m) => m.selbstAngelegt) && betriebe.every((m) => m.status === "test"))
    return ["test", "Selbst angelegter Testbetrieb (Kennung „t-…“), Testphase."];
  return ["kunde", "Nicht als Demo- oder Testraum gekennzeichnet."];
}

/**
 * @param {object} store  Store „centric"
 * @param {string} raum   geprüfter Raumname
 */
export async function loeschVorschau(store, raum) {
  /** @type {string[]} */ const unlesbar = [];
  /** @type {string[]} */ const abdruck = [];
  const vermerkeUnlesbar = (was) => { unlesbar.push(was); abdruck.push(`${was} unlesbar`); };

  const schluessel = async (praefix) => {
    try { return (await store.list({ prefix: praefix })).blobs.map((b) => b.key); }
    catch { vermerkeUnlesbar(`${praefix}*`); return []; }
  };
  const lesen = async (key) => {
    try { return await store.get(key, { type: "json" }); }
    catch { vermerkeUnlesbar(key); return null; }
  };
  /* Inhalt am ETag: false, wenn der Schlüssel fehlt. */
  const inhaltBinden = async (key) => {
    try {
      const m = await store.getMetadata(key);
      if (m) abdruck.push(`${key} ${m.etag}`);
      return !!m;
    } catch { vermerkeUnlesbar(key); return true; }
  };

  const umfang = { betriebe: 0, personen: 0, monatsstaende: 0, sicherungen: 0, zugaenge: 0, mitgliedschaften: 0,
    plaene: 0, einsatznachweise: 0, rueckmeldungen: 0, weitere: 0 };

  for (const key of [`kern:${raum}`, `bestand:${raum}`, journalSchluessel(raum), `ersteinrichtung:${raum}`, `loeschung:${raum}`])
    if (await inhaltBinden(key)) umfang.weitere++;

  /** @type {Array<{name: string, status: string, personen: number, selbstAngelegt: boolean}>} */ let betriebe = [];
  try {
    const gelesen = await bestandKernLesenStreng(store, raum);
    const kern = gelesen && gelesen.bestand;
    betriebe = (kern && Array.isArray(kern.mandanten) ? kern.mandanten : []).filter((m) => m && typeof m === "object")
      .map((m) => ({ name: typeof m.name === "string" ? m.name : "", status: typeof m.status === "string" ? m.status : "",
        personen: Array.isArray(m.personen) ? m.personen.length : 0, selbstAngelegt: m.selbstAngelegt === true }));
  } catch { vermerkeUnlesbar(`kern:${raum}`); }
  umfang.betriebe = betriebe.length;
  umfang.personen = betriebe.reduce((n, m) => n + m.personen, 0);

  for (const [zeile, arten] of Object.entries(GEZAEHLT)) {
    for (const art of arten) {
      for (const key of await schluessel(`${art}:${raum}:`)) {
        umfang[zeile]++;
        if (MIT_INHALT.has(art)) await inhaltBinden(key);
        else abdruck.push(key);
      }
    }
  }

  /* Zugangscodes: einzeln abgelegte und die im Sammelblob. Ein unlesbarer Eintrag kann zu diesem Raum gehören. */
  const konten = new Map(Object.entries((await lesen("konten")) || {}));
  for (const key of await schluessel("konto:")) {
    const k = await lesen(key);
    if (k) konten.set(key.slice("konto:".length), k);
  }
  let demozugaenge = 0;
  let kundenzugaenge = 0;
  for (const [s, k] of [...konten].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!k || k.bestand !== raum) continue;
    umfang.zugaenge++;
    if (k.rolle !== "betreiber") { if (k.demo === true) demozugaenge++; else kundenzugaenge++; }
    abdruck.push(`konto ${s} ${k.rolle} ${k.demo === true} ${!!k.gesperrt}`);
  }

  const mitglieder = [...(await schluessel("mitglied:")).filter((k) => k.split(":").length === 3 && k.split(":")[2] === raum),
    ...(await schluessel(`raummitglied:${raum}:`))];
  abdruck.push(...mitglieder);
  /* Mitgliedschaft und Raumindex sind zwei Einträge derselben Person. */
  umfang.mitgliedschaften = new Set(mitglieder.map((k) => k.split(":")[k.startsWith("mitglied:") ? 1 : 2])).size;

  for (const [praefix, feld] of NACH_FELD) {
    for (const key of await schluessel(praefix)) {
      const v = await lesen(key);
      if (v && v[feld] === raum) { umfang.weitere++; abdruck.push(key); }
    }
  }
  const liste = await lesen("selbststarts");
  if (Array.isArray(liste) && liste.some((x) => x && x.raum === raum)) { umfang.weitere++; abdruck.push("selbststarts"); }

  const [art, grund] = artBestimmen(raum, { betriebe, unlesbar, demozugaenge, kundenzugaenge, mitgliedschaften: mitglieder.length });
  const stand = createHash("sha256").update(JSON.stringify([1, raum, art, abdruck])).digest("hex");
  return {
    raum, art, echterKundenraum: art === "kunde", grund,
    betriebe: betriebe.map(({ name, status, personen }) => ({ name, status, personen })),
    umfang, nichtLesbar: unlesbar.length, stand, bestaetigung: bestaetigungFuer(raum, art),
  };
}

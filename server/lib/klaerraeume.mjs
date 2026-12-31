/* ==========================================================================
   RÄUME DER IDENTITÄTSKLÄRUNG (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag Variante A)

   Die Klärung durch den Betreiber (daten.mjs: GET /api/identitaetsklaerungen, POST /api/identitaetsklaerung,
   POST /api/personentrennung) wirkte nur im Raum des Betreibers. Betriebe in eigenen Räumen (Selbststart, Testbetrieb
   über ein Konto mit Ersteinrichtung) blieben ungeklärt, ihre zweite Leitungsfreigabe damit dauerhaft blockiert.

   Welche Räume: der eigene Raum des Betreibers und die Räume der serverseitigen Nachfassliste „selbststarts“
   (provisionierung.mjs, höchstens SELBSTSTARTS_MAX Einträge — damit ist auch der Aufwand je Abruf begrenzt). Der Client
   wählt keinen Raum frei: Er nennt einen Raum, und der Server prüft ihn bei jedem Schreibweg erneut gegen diese Liste —
   und dass er kein Demoraum ist, keine begonnene Löschung trägt und einen Kern hat (gelöschter Raum: nicht vorhanden).

   Was der Betreiber aus FREMDEN Räumen sieht (datensparsam, keine allgemeine Ausweitung des Zugriffs auf Personendaten):
   nur Betriebe mit tatsächlich offener Klärung (mindestens zwei aktive Leitungen mit Zugang, mindestens eine offen —
   erst dann gibt es eine zweite Leitungsfreigabe) oder mit von ihm erledigter Klärung (geklärt bzw. getrennt). Dort nur
   die Namen der Leitungspersonen mit Zugang, ihren Stand und Verknüpfungen zwischen genau diesen Leitungen; als
   Bezeichnung den Namen aus der Nachfassliste (kein Feld des Bestands). Keine weiteren Personen, keine Personalnummern,
   keine Zugänge. Ein unlesbarer Raum leert die Liste nicht, er erscheint als „nicht prüfbar“.
   ========================================================================== */

import { bestandKernLesenStreng, bestandLesenStreng } from "./bestand.mjs";
import { alleKontenStreng } from "./konten.mjs";
import { mitgliedschaftenDesRaums } from "./accounts.mjs";
import { klaerungenDesBetriebs, trennungStand } from "./identitaetsklaerung.mjs";
import { verknuepfteImBetrieb } from "./personenverknuepfung.mjs";
import { SELBSTSTARTS_MAX } from "./provisionierung.mjs";

const istDemo = (raum) => /^demo-/i.test(raum);
const LOESCHMARKE = "loeschung:";

/** Höchstzahl fremder Räume je Abruf der Liste (die Nachfassliste ist ebenso begrenzt). */
export const KLAERRAEUME_MAX = SELBSTSTARTS_MAX;

/**
 * Die Räume der Nachfassliste (ohne den eigenen, ohne Demoräume, je Raum einmal, neueste zuerst). Wirft bei Lesefehler.
 * @returns {Promise<Array<{raum: string, name: string}>>}
 */
export async function fremdeKlaerraeume(store, eigen) {
  const liste = await store.get("selbststarts", { type: "json" });
  const aus = [];
  const gesehen = new Set([eigen]);
  for (const x of Array.isArray(liste) ? liste : []) {
    if (!x || typeof x !== "object" || typeof x.raum !== "string" || !x.raum || istDemo(x.raum) || gesehen.has(x.raum)) continue;
    gesehen.add(x.raum);
    aus.push({ raum: x.raum, name: typeof x.name === "string" ? x.name : "" });
  }
  return aus;
}

/**
 * Den Zielraum eines Schreibwegs prüfen. Ohne Angabe (oder der eigene Raum): der eigene Raum wie bisher. Sonst nur ein
 * Raum aus der Nachfassliste, kein Demoraum, keine begonnene Löschung, mit Kern. Wirft bei Lesefehler (→ 503).
 * @returns {Promise<{ok: true, raum: string, fremd: boolean, name?: string} | {ok: false, status: number, fehler: string}>}
 */
export async function klaerraumPruefen(store, eigen, raum) {
  if (raum === undefined || raum === eigen) return { ok: true, raum: eigen, fremd: false };
  if (typeof raum !== "string" || !raum || raum.length > 120)
    return { ok: false, status: 400, fehler: "Raum nur aus der Liste der Klärungen." };
  const nicht = /** @type {{ok: false, status: number, fehler: string}} */ ({ ok: false, status: 404, fehler: "Kein Betrieb vorhanden." });
  if (istDemo(raum)) return nicht;
  const eintrag = (await fremdeKlaerraeume(store, eigen)).find((x) => x.raum === raum);
  if (!eintrag) return nicht;
  if ((await store.get(LOESCHMARKE + raum, { type: "json" })) != null) return nicht;
  const kern = await bestandKernLesenStreng(store, raum);
  if (!kern || !kern.bestand || !Array.isArray(kern.bestand.mandanten)) return nicht;
  return { ok: true, raum, fremd: true, name: eintrag.name };
}

/** Hat ein Raum (Kern) überhaupt eine Leitungsperson? Billige Vorprüfung vor dem Lesen der Mitgliedschaften. */
export const hatLeitung = (bestand) => (Array.isArray(bestand?.mandanten) ? bestand.mandanten : [])
  .some((m) => m && Array.isArray(m.personen) && m.personen.some((p) => p && p.rolle === "leitung"));

/**
 * Sicht des Betreibers auf einen Betrieb in einem fremden Raum: null, wenn er dort nichts zu klären hat oder nichts
 * von ihm Erledigtes steht; sonst nur Leitungen und Verknüpfungen zwischen diesen Leitungen.
 */
export function fremdeSicht(leitungen, verknuepfungen) {
  const ids = new Set(leitungen.map((l) => l.person));
  const verk = verknuepfungen.filter((v) => ids.has(v.a) && ids.has(v.b));
  const erledigt = leitungen.some((l) => l.stand === "geklaert") || verk.some((v) => v.stand === "getrennt");
  const offen = leitungen.length >= 2 && (leitungen.some((l) => l.stand !== "geklaert") || verk.some((v) => v.stand !== "getrennt"));
  if (!erledigt && !offen) return null;
  return {
    leitungen: leitungen.map((l) => ({ person: l.person, name: l.name, stand: l.stand,
      ...(l.stand === "geklaert" ? { art: l.art, am: l.am } : { grund: l.grund }), ...(l.gleicherName ? { gleicherName: true } : {}) })),
    verknuepfungen: verk.map((v) => ({ a: v.a, aName: v.aName, b: v.b, bName: v.bName, stand: v.stand,
      ...(v.stand === "getrennt" ? { art: v.art, am: v.am } : { grund: v.grund }) })),
  };
}

/**
 * Klärungen EINES Betriebs mit Namen (Ansicht nach dem Öffnen). Eigener Raum: alle Leitungen mit Zugang und ihre
 * Verknüpfungen; fremder Raum: nur über fremdeSicht (null, wenn dort nichts zu sehen ist). Wirft bei Lesefehler.
 */
async function betriebKlaerung(store, { raum, fremd, name, bestand, m, konten, mitglieder }) {
  const leitungen = await klaerungenDesBetriebs(store, { raum, bestand, m, konten, mitglieder });
  /* Verknüpfte Einträge je Leitung mit Zugang (festgehalten oder gleiche Nummer) und ob der Betreiber sie getrennt hat. */
  const verknuepfungen = [];
  const gesehen = new Set();
  const nameI = (id) => { const p = (m.personen || []).find((x) => x && String(x.id) === id);
    return p ? [p.vorname, p.nachname].filter(Boolean).join(" ").trim() || id : "Nicht mehr in der Personalliste"; };
  for (const l of leitungen) {
    for (const x of await verknuepfteImBetrieb(store, raum, m, l.person)) {
      if (x === l.person) continue;
      const schl = [l.person, x].sort().join("\u0000");
      if (gesehen.has(schl)) continue;
      gesehen.add(schl);
      const st = await trennungStand(store, { raum, bestand, m, a: l.person, b: x, konten, mitglieder });
      verknuepfungen.push({ a: l.person, aName: l.name, b: x, bName: nameI(x), ...st });
    }
  }
  if (!fremd) return { mandantId: m.id, betrieb: typeof m.name === "string" ? m.name : "",
    offen: leitungen.filter((x) => x.stand !== "geklaert").length, leitungen, verknuepfungen };
  /* Fremder Raum: nur mit offener oder erledigter Klärung, nur Namen der Leitungen, Bezeichnung aus der Nachfassliste. */
  const sicht = fremdeSicht(leitungen, verknuepfungen);
  return sicht ? { raum, fremd: true, mandantId: m.id, betrieb: name, offen: sicht.leitungen.filter((x) => x.stand !== "geklaert").length,
    ...sicht } : null;
}

/** Eintrag der Liste: ohne Personennamen (wie die Liste der Betreiberfreigabe, W72) — Bezeichnung und Zahl offener Klärungen. */
const listenEintrag = (b) => ({ ...(b.fremd ? { raum: b.raum, fremd: true } : {}), mandantId: b.mandantId, betrieb: b.betrieb,
  offen: b.offen });

/**
 * Liste der Klärungen über alle geführten Räume für den Betreiber — OHNE Personennamen; Namen, Stände und Verknüpfungen
 * erst über klaerBetriebOeffnen. `beiFehler(fremd)` führt die Spur (null: ohne Konten nichts prüfbar). Ergebnis null,
 * wenn die Konten nicht lesbar sind (→ 503); ein unlesbarer Raum steht unter `nichtPruefbar`.
 */
export async function klaerListe(store, eigen, beiFehler, { nurEigen = false } = {}) {
  let konten;
  try { konten = await alleKontenStreng(store); } catch { await beiFehler(null); return null; }
  const betriebe = [];
  const nichtPruefbar = [];
  const raeume = [{ raum: eigen, name: "", fremd: false }];
  if (!nurEigen) {
    try {
      const fremd = await fremdeKlaerraeume(store, eigen);
      for (const x of fremd.slice(0, KLAERRAEUME_MAX)) raeume.push({ ...x, fremd: true });
      if (fremd.length > KLAERRAEUME_MAX) nichtPruefbar.push({ grund: `Weitere ${fremd.length - KLAERRAEUME_MAX} Räume nicht geprüft.` });
    } catch { nichtPruefbar.push({ grund: "Die Liste der eigenen Räume (Selbststarts) ist gerade nicht lesbar." }); }
  }
  for (const r of raeume) {
    try {
      if (r.fremd && (await store.get(`loeschung:${r.raum}`, { type: "json" })) != null) continue;
      const mit = r.fremd ? await bestandKernLesenStreng(store, r.raum) : await bestandLesenStreng(store, r.raum);
      const bestand = mit && mit.bestand && Array.isArray(mit.bestand.mandanten) ? mit.bestand : null;
      if (!bestand || (r.fremd && !hatLeitung(bestand))) continue;
      const mitglieder = await mitgliedschaftenDesRaums(store, r.raum, { streng: true });
      const ausRaum = [];
      for (const m of bestand.mandanten) {
        if (!m || typeof m !== "object" || typeof m.id !== "string") continue;
        const b = await betriebKlaerung(store, { raum: r.raum, fremd: r.fremd, name: r.name, bestand, m, konten, mitglieder });
        if (b && b.leitungen.length) ausRaum.push(listenEintrag(b));
      }
      betriebe.push(...ausRaum);
    } catch {
      await beiFehler(r.fremd);
      nichtPruefbar.push({ ...(r.fremd ? { raum: r.raum, betrieb: r.name } : { eigen: true }),
        grund: "Nicht prüfbar: Ablage gerade nicht lesbar." });
    }
  }
  return { betriebe, ...(nichtPruefbar.length ? { nichtPruefbar } : {}) };
}

/**
 * Einen Betrieb öffnen: Namen, Stände und Verknüpfungen genau dieses Betriebs. Raum nur aus der Liste, erneut geprüft
 * (klaerraumPruefen). Fremder Raum ohne offene oder erledigte Klärung: 404 wie unbekannt. Wirft bei Lesefehler (→ 503).
 * @returns {Promise<{ok: true, betrieb: any} | {ok: false, status: number, fehler: string}>}
 */
export async function klaerBetriebOeffnen(store, eigen, raum, mandantId) {
  const z = await klaerraumPruefen(store, eigen, raum);
  if (z.ok !== true) return /** @type {{ok: false, status: number, fehler: string}} */ (z);
  const nicht = /** @type {{ok: false, status: number, fehler: string}} */ ({ ok: false, status: 404, fehler: "Kein Betrieb vorhanden." });
  const mit = z.fremd ? await bestandKernLesenStreng(store, z.raum) : await bestandLesenStreng(store, z.raum);
  const bestand = mit && mit.bestand && Array.isArray(mit.bestand.mandanten) ? mit.bestand : null;
  const m = bestand && bestand.mandanten.find((x) => x && typeof x === "object" && x.id === mandantId);
  if (!m) return nicht;
  const konten = await alleKontenStreng(store);
  const mitglieder = await mitgliedschaftenDesRaums(store, z.raum, { streng: true });
  const b = await betriebKlaerung(store, { raum: z.raum, fremd: z.fremd, name: z.name || "", bestand, m, konten, mitglieder });
  if (!b || !b.leitungen.length) return nicht;
  return { ok: true, betrieb: b };
}

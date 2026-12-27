/* ==========================================================================
   Personalnummer — serverseitige Eindeutigkeit je Betrieb
   (Auflage C aus dem Datenreview PR #130)

   Die Oberfläche prüfte nur gegen ihren lokalen Stand. Der Server weist beim
   Speichern des Bestands eine Personalnummer ab, die eine ANDERE Person
   desselben Betriebs schon trägt (Vergleich nach trim, Groß-/Kleinschreibung
   egal). Bewusst nur NEUE Doppelungen:
   - Bestehende Doppelungen im gespeicherten Bestand bleiben unverändert und
     blockieren das Speichern anderer Personen nicht (keine automatische
     Bereinigung, Entscheidung 2026-11-09).
   - Eine Person, deren Nummer (normalisiert) gleich bleibt, ist kein Konflikt.
   - Geprüft wird nur innerhalb eines Betriebs (Mandantentrennung).
   ========================================================================== */

import { istTiefGefroren } from "./nachgeben.mjs";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Vergleichsform: getrimmt, Kleinbuchstaben; leer/fehlend → "" (nie ein Konflikt). */
export function personalnummerNorm(x) {
  if (x === null || x === undefined) return "";
  if (typeof x !== "string" && typeof x !== "number") return "";
  return String(x).trim().toLowerCase();
}

/**
 * Die erste NEUE Doppelung einer Personalnummer, sonst null.
 * @param {any} altBestand gespeicherter Bestand (null bei Erstanlage)
 * @param {any} neuBestand zu schreibender Bestand
 * @returns {{mandantId: any, personId: any, personalnummer: string} | null}
 */
export function personalnummerKonflikt(altBestand, neuBestand) {
  const altMd = new Map((objekt(altBestand) && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter(objekt).map((m) => [m.id, m]));
  for (const m of (objekt(neuBestand) && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [])) {
    if (!objekt(m) || !Array.isArray(m.personen)) continue;
    const alt = altMd.get(m.id);
    if (alt && alt.personen === m.personen && istTiefGefroren(m.personen)) continue;
    const altNr = new Map((alt && Array.isArray(alt.personen) ? alt.personen : [])
      .filter(objekt).map((p) => [String(p.id), personalnummerNorm(p.personalnummer)]));
    const personen = m.personen.filter(objekt);
    const je = new Map();
    for (const p of personen) {
      const n = personalnummerNorm(p.personalnummer);
      if (!n) continue;
      if (!je.has(n)) je.set(n, []);
      je.get(n).push(String(p.id));
    }
    for (const p of personen) {
      const n = personalnummerNorm(p.personalnummer);
      if (!n) continue;
      if (altNr.has(String(p.id)) && altNr.get(String(p.id)) === n) continue;   // eigene Nummer unverändert
      if (je.get(n).some((id) => id !== String(p.id)))
        return { mandantId: m.id, personId: p.id, personalnummer: String(p.personalnummer).trim() };
    }
  }
  return null;
}

/** Verständliche Meldung — ohne Namen der anderen Person (die Rolle sieht sie womöglich nicht). */
export const personalnummerText = (k) => `Die Personalnummer „${k.personalnummer}" ist in diesem Betrieb schon an eine andere Person vergeben. `
  + "Bitte eine andere Nummer wählen. Es wurde nichts geändert.";

/**
 * W78 F4 (Opus „ja nach Korrektur“ 1): Eine geänderte Personalnummer beginnt das Mindestalter der Person neu — der
 * Serverstempel `angelegtAm` (lohnfreigabe-person.mjs) wird „jetzt“. Sonst machte das Umnummerieren eine alte Person zur
 * scheinbar anderen Identität, die sofort über die Zeit der früheren entscheidet. Verglichen normalisiert (personalnummerNorm),
 * je Betrieb (gleiche Betriebskennung) und Person (gleiche Kennung); neue Personen stempelt der Server ohnehin.
 * @param {any} alt  gespeicherter Bestand  @param {any} neu  zu schreibender Bestand  @param {string} am  ISO-Zeit
 * @param {ServerAnonym | null} [serverAnonym]  W248: nur aus der Rechnung des Servers (daten.mjs), nie aus der Übermittlung
 */
export function personalnummerFristNeu(alt, neu, am, serverAnonym = null) {
  if (!objekt(neu) || !Array.isArray(neu.mandanten)) return neu;
  const altM = objekt(alt) && Array.isArray(alt.mandanten) ? alt.mandanten : [];
  let geaendert = false;
  const mandanten = neu.mandanten.map((m) => {
    if (!objekt(m) || !Array.isArray(m.personen)) return m;
    const a = altM.find((x) => objekt(x) && x.id === m.id);
    if (a && a.personen === m.personen && !serverAnonym && istTiefGefroren(a.personen)) return m;
    const vorher = new Map((a && Array.isArray(a.personen) ? a.personen : []).filter(objekt).map((x) => [String(x.id), x]));
    let hier = false;
    const personen = m.personen.map((x) => {
      if (!objekt(x)) return x;
      const v = vorher.get(String(x.id));
      if (v && vomServerAnonymisiert(serverAnonym, m.id, x)) {
        /* W248: Anonymisierte behalten keine früheren Nummern. `angelegtAm` bleibt wie gespeichert (die Schreibkette setzt es
           bei geändertem Namen neu); anonym ist endgültig, aus dem alten Stempel folgt kein Recht. */
        const { [FRUEHERE_NUMMERN]: _weg, ...rest } = x;   // eslint-disable-line no-unused-vars
        const anonymP = v.angelegtAm === undefined ? rest : { ...rest, angelegtAm: v.angelegtAm };
        if (gleichFlach(x, anonymP)) return x;
        hier = true;
        return anonymP;
      }
      const nAlt = v ? personalnummerNorm(v.personalnummer) : "";
      const nNeu = personalnummerNorm(x.personalnummer);
      /* W204: frühere Nummern nur aus dem gespeicherten Stand, dazu die bisherige, wenn sie sich ändert oder geleert wird.
         Nachprüfung 3c546cf2 (Opus HOCH): `anonym` zählt nur aus dem GESPEICHERTEN Stand, und das Speichern leert die Liste nie
         — die Leitung darf `anonym` setzen, ohne dass Nummer, Name und Status mitgehen; eine Ausnahme nach dem gesendeten Stand
         (auch in zwei Schritten) machte die Zweitidentität wieder frei. Entfernt wird die Liste allein durch den Datenschutzlauf
         und über `serverAnonym` (W248/W248b: nach Frist am gespeicherten Stand fällige Personen, siehe oben). Eine gespeichert anonyme Person wird nicht weiter nachgeführt (keine neuen Nummern),
         ihre vorhandene Liste bleibt. Eine volle Liste verdrängt nie (personalnummerVerlaufVoll weist vorher ab). */
      const warAnonym = !!v && v.anonym === true;
      const liste = [...(v ? fruehereNummern(v) : [])];
      if (!warAnonym && v && nAlt && nAlt !== nNeu && !liste.includes(nAlt)) liste.push(nAlt);
      const { [FRUEHERE_NUMMERN]: _client, ...ohne } = x;   // eslint-disable-line no-unused-vars
      const mit = liste.length ? { ...ohne, [FRUEHERE_NUMMERN]: liste } : ohne;
      const neuP = v && nAlt !== nNeu ? { ...mit, angelegtAm: am } : mit;
      if (gleichFlach(x, neuP)) return x;
      hier = true;
      return neuP;
    });
    if (!hier) return m;
    geaendert = true;
    return { ...m, personen };
  });
  return geaendert ? { ...neu, mandanten } : neu;
}

/* W204 (Opus-Nachprüfung R9, HOCH): Die Prüfung auf Zweitidentität verglich nur die aktuelle Personalnummer. Wer die eigene
   Nummer änderte oder leerte, war danach für die zweite Identität eine „andere“ Person. Deshalb hält der Server je Person die
   früheren Nummern (normalisiert) fest — ein Serverfeld: Ein Wert vom Client zählt nie, der gespeicherte Stand bestimmt ihn
   (personalnummerFristNeu). Verglichen wird in lohnfreigabe-vergabe.mjs (selbeIdentitaet): gemeinsame aktuelle oder frühere
   Nummer = dieselbe Person. */
export const FRUEHERE_NUMMERN = "frueherePersonalnummern";
export const FRUEHERE_MAX = 200;
export const VERLAUF_VOLL_CODE = "PERSONALNUMMER_VERLAUF_VOLL";
/**
 * W248: Die Personen, die nach der Rechnung des Servers auf dem gespeicherten Stand nach Fristablauf fällig sind
 * (POST /loeschlauf; W248b: Speichern der Leitung/Kundenrolle). Ein Feld der Übermittlung (`anonym`, Austritt) reicht nie.
 * @typedef {{ mandantId: any, personen: Set<string> }} ServerAnonym
 */
/** Fail-closed: vom Server benannt UND im zu schreibenden Stand tatsächlich anonym und ohne Nummer. */
const vomServerAnonymisiert = (/** @type {ServerAnonym | null} */ s, /** @type {any} */ mandantId, /** @type {any} */ x) =>
  !!s && s.mandantId === mandantId && s.personen.has(String(x.id)) && x.anonym === true && !personalnummerNorm(x.personalnummer);
/**
 * W204-Nachprüfung (Opus MITTEL 1): Ist die Liste früherer Nummern einer Person voll, wird eine weitere Änderung (auch das
 * Leeren) abgewiesen statt die älteste Nummer zu verdrängen — sonst wäre die Zweitidentität nach genug Umnummerierungen frei.
 * Ausgenommen sind nur gespeichert anonymisierte Personen (sie werden nicht nachgeführt) und die, die der Server gerade
 * selbst anonymisiert (W248 — eine volle Liste hält den Löschlauf nicht auf). @param {any} alt @param {any} neu
 * @param {ServerAnonym | null} [serverAnonym]
 * @returns {null | {mandantId: any, personId: any}}
 */
export function personalnummerVerlaufVoll(alt, neu, serverAnonym = null) {
  if (!objekt(alt) || !objekt(neu) || !Array.isArray(alt.mandanten) || !Array.isArray(neu.mandanten)) return null;
  const altMd = new Map();
  for (const x of alt.mandanten) {
    if (objekt(x) && !altMd.has(x.id)) altMd.set(x.id, x);
  }
  for (const m of neu.mandanten) {
    if (!objekt(m) || !Array.isArray(m.personen) || !m.personen.length) continue;
    const a = altMd.get(m.id);
    if (!a || !Array.isArray(a.personen) || !a.personen.length) continue;
    if (a.personen === m.personen && !serverAnonym && istTiefGefroren(m.personen)) continue;
    const vorher = new Map();
    for (const y of a.personen) {
      if (!objekt(y)) continue;
      const id = String(y.id);
      if (!vorher.has(id)) vorher.set(id, y);
    }
    for (const x of m.personen) {
      if (!objekt(x) || vomServerAnonymisiert(serverAnonym, m.id, x)) continue;
      const v = vorher.get(String(x.id));
      if (!v || v.anonym === true) continue;   // gespeichert anonym: wird nicht nachgeführt (Nachprüfung 3c546cf2)
      const nAlt = personalnummerNorm(v.personalnummer);
      if (nAlt && nAlt !== personalnummerNorm(x.personalnummer) && !fruehereNummern(v).includes(nAlt)
        && fruehereNummern(v).length >= FRUEHERE_MAX) return { mandantId: m.id, personId: x.id };
    }
  }
  return null;
}
/** Die früheren Nummern einer gespeicherten Person (normalisiert, ohne leere). @param {any} p @returns {string[]} */
export function fruehereNummern(p) {
  const l = objekt(p) && Array.isArray(p[FRUEHERE_NUMMERN]) ? p[FRUEHERE_NUMMERN] : [];
  return [...new Set(l.map(personalnummerNorm).filter(Boolean))];
}
const gleichFlach = (a, b) => {
  if (a === b) return true;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => {
    if (!Object.hasOwn(b, k)) return false;
    const av = a[k], bv = b[k];
    return (av === bv && typeof av !== "bigint") || JSON.stringify(av) === JSON.stringify(bv);
  });
};


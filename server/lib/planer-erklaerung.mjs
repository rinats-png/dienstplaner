/* ==========================================================================
   F13 PLANVORSCHLAG — ERKLÄRTEXT ZUM ERFÜLLUNGSBERICHT (WP-I34)

   Feste Sätze mit den Zählwerten des geprüften Berichts (server/lib/engine/erfuellungsbericht.mjs). Kein Modell, keine Person,
   kein Name, kein Freitext. `PLANERTEXT_AN = true` öffnet das F13-Funktions-/E-17-Gate (analog GUTACHTEN_AN, 17.12.2026):
   Der deterministische Pfad ist sofort nutzbar und geschützt durch Rolle (leitung/planer), Mandantenbindung, 2FA,
   kiBetriebsEntscheidung("F13"), BR-Pause und kiNotschalterGreift. Ein Live-LLM-Aufruf wird durch `PLANERTEXT_AN` allein NICHT
   ausgelöst, sondern bleibt strikt getrennt hinter `CENTRIC_KI_ANBIETER_LIVE=ja` + vollständigen W112-B-Gates +
   `CENTRIC_KI_MODUS=an` + Betriebssteuerung (`F13`) + Credits gesperrt. Alle Gesetzesaussagen tragen stets „rechtlich nicht geprüft“;
   die persönliche Betreiberbewertung (EU-KI-VO / Art. 22 DSGVO) vor produktivem Live-LLM-Einsatz mit echten Beschäftigtendaten bleibt offen.
   ========================================================================== */

/** Harte Konstante, nicht über die Umgebung schaltbar (öffnet das F13-Funktions-/E-17-Gate; Notschalter über CENTRIC_KI_NOTSCHALTER). */
export const PLANERTEXT_AN = /** @type {boolean} */ (true);

const NAME = Object.freeze({ gesetz: "Gesetzliche Regeln", qualifikation: "Qualifikation", besetzung: "Besetzung", muss: "Muss-Vorgaben",
  soll: "Soll-Vorgaben", verteilung: "Verteilung", wunsch: "Wünsche" });
const STATUS = Object.freeze({ erfuellt: "erfüllt", verletzt: "nicht eingehalten", offen: "offen", "nicht-bewertbar": "nicht bewertbar" });
const zahl = (w) => (Number.isInteger(w) && w >= 0 ? w : null);

/** @param {any} bericht geprüfte Kopie aus berichtFuerAntwort, oder null @returns {string[]} */
export function vorschlagText(bericht) {
  const z = bericht && bericht.zusammenfassung;
  if (!z || !Array.isArray(bericht.kategorien)) return [];
  const saetze = [];
  const eigene = zahl(z.eigeneEinteilungen), stellen = z.stellen || {}, k = z.konflikte || {};
  if (eigene !== null) saetze.push(`Der Vorschlag enthält ${eigene === 1 ? "1 neue Einteilung" : `${eigene} neue Einteilungen`}. Bestehende Einträge bleiben stehen.`);
  if (zahl(stellen.gesamt) && zahl(stellen.voll) !== null) saetze.push(`Mit dem Vorschlag sind ${stellen.voll} von ${stellen.gesamt} Stellen voll besetzt.`);
  for (const x of bericht.kategorien) {
    if (!x || !NAME[x.kategorie] || !STATUS[x.status]) continue;
    const teile = [];
    if (x.umfang === "vorschlag" && x.status === "erfuellt") teile.push("geprüft nur in den vorgeschlagenen Einteilungen");
    /* Gegen die hinterlegten Regeln geprüft, nicht rechtlich (wie das Gutachten, GUTACHTEN_HINWEIS). */
    if (x.kategorie === "gesetz") teile.push("rechtlich nicht geprüft");
    saetze.push(`${NAME[x.kategorie]}: ${STATUS[x.status]}${teile.length ? ` (${teile.join("; ")})` : ""}.`);
  }
  if (zahl(k.gesamt)) saetze.push(`Offene Konflikte: ${k.gesamt}. Wo, warum und welche Wege es gibt, steht im Erfüllungsbericht.`);
  saetze.push("Nichts davon gilt, bevor Sie die Auswahl prüfen und die Übernahme bestätigen.");
  return saetze;
}

const VARIANTEN_LABEL = Object.freeze({ ausgewogen: "Ausgewogen", wunschnah: "Wunschnah", stabil: "Möglichst stabil" });
const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Feste Vergleichssätze aus den Zählwerten des Basisvorschlags und berechneter Varianten (54-F13).
 * Keine Gesamtnote, keine Prozente, keine Personen, keine Empfehlung zur automatischen Übernahme.
 * @param {any} basisBericht
 * @param {any[]} [varianten] Liste von `{ schluessel, bericht }`
 * @returns {string[]}
 */
export function variantenVergleichText(basisBericht, varianten = []) {
  if (!istObj(basisBericht) || basisBericht.ok !== true || !Array.isArray(basisBericht.kategorien)) return [];
  const eintraege = [{ schluessel: "ausgewogen", bericht: basisBericht }];
  const gesehen = new Set(["ausgewogen"]);
  for (const v of Array.isArray(varianten) ? varianten : []) {
    if (!istObj(v) || typeof v.schluessel !== "string" || !Object.hasOwn(VARIANTEN_LABEL, v.schluessel)) continue;
    if (gesehen.has(v.schluessel) || !istObj(v.bericht) || v.bericht.ok !== true || !Array.isArray(v.bericht.kategorien)) continue;
    gesehen.add(v.schluessel);
    eintraege.push({ schluessel: v.schluessel, bericht: v.bericht });
  }
  if (eintraege.length < 2) return [];
  const saetze = [`Variantenvergleich anhand reiner Zählwerte (${eintraege.length} Varianten; keine Gesamtnote, rechtlich nicht geprüft).`];
  for (const e of eintraege) {
    const label = VARIANTEN_LABEL[e.schluessel];
    const z = istObj(e.bericht.zusammenfassung) ? e.bericht.zusammenfassung : {};
    const st = istObj(z.stellen) ? z.stellen : {};
    const kf = istObj(z.konflikte) ? z.konflikte : {};
    const teile = [];
    if (zahl(st.voll) !== null && zahl(st.gesamt) !== null) teile.push(`${st.voll} von ${st.gesamt} Stellen voll besetzt`);
    if (zahl(kf.gesamt) !== null) teile.push(`${kf.gesamt} offene Konflikte`);
    const vt = e.bericht.kategorien.find((k) => istObj(k) && k.kategorie === "verteilung");
    if (vt && zahl(vt.verletzt) !== null) teile.push(`${vt.verletzt} verletzte Verteilungsvorgaben`);
    if (teile.length) saetze.push(`${label}: ${teile.join(", ")}.`);
  }
  saetze.push("Die Varianten dienen nur dem Vergleich; übernommen wird erst nach Ihrer Prüfung und Bestätigung.");
  return saetze;
}

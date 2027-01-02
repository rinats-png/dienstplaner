/* ==========================================================================
   RETTUNGSDIENSTPROFIL DES BEREICHSPLANS (WP-19.R)

   Nur in Betrieben der Branche „rettung“; ein Bereich ist dort ein
   Rettungsmittel. Kein eigenes Paket und kein eigener Schalter: Das Modul
   „bereichsplan“ mit seinen Rechten und Schreibwegen trägt alles.

   FunktionenPflege     Mindestfunktionen je Rettungsmittel — Bezeichnung und
                        Qualifikationen legt der Betrieb fest, ohne Vorgabe.
   FunktionsUebersicht  wer im Dienst welche Funktion besetzt, was offen ist.
   BesetzungsNachweis   je Tag, Dienst und Rettungsmittel: Soll, zugeordnet,
                        erfasstes Ist, offene Funktionen; CSV ohne Namen und
                        Personenkennungen. Nur Planung und Leitung. Ohne
                        gültige Ist-Zeit „ungeklärt“, nie „0“, nie der Plan.

   Qualifikationen mit nurStatus (gesundheitsnah) stehen nicht zur Wahl.
   Kein JSX, keine Farbwerte (hell und dunkel über die Vorgaben der Seite).
   ========================================================================== */
import { createElement as h, useState } from "react";
import { funktionsBesetzung, BEREICH_GRENZEN } from "../../server/lib/modul-bereichsplan.mjs";
import { bestaetigteDienstzeit, echterTag, kontext } from "../../server/lib/modul-objektbericht-dienstzeit.mjs";
import { aktive, personTag } from "../../server/lib/engine/plan.mjs";
import { fenster } from "../../server/lib/regelwerk.mjs";
import { qualGueltig } from "../../server/lib/fachpruefung.mjs";
import { modulAktiv } from "../../server/lib/branchenmodule.mjs";
import { csvText, csvDatei } from "../csvfeld.js";
import { lade } from "../lib/download.js";
import { csvExportAudit } from "../speicher.js";
import { FELD, EINGABE, ZEILE, knopf, liste, meldungZeile, statusZeile } from "./modul-pflege.js";

export const istRettungsprofil = (m) => !!m && m.branche === "rettung";

export const NACHWEIS_TAGE_MAX = 62;
const ANZEIGE_MAX = 40;

export const RETTUNG_TEXTE = Object.freeze({
  hinweis: "Funktionen und Qualifikationen legt der Betrieb fest. Anforderungen aus Landesrecht sind nicht hinterlegt und werden nicht geprüft. Eine offene Funktion ist ein Hinweis, keine Sperre.",
  nachweisHinweis: "Soll und Funktionen nach heutigem Stand. Ohne gültige Ist-Zeit aller Zugeordneten steht „ungeklärt“; gültig sind auch automatisch übernommene, nicht geprüfte Zeiten. Die Datei enthält keine Namen.",
  zeitraum: `Bitte einen Zeitraum von höchstens ${NACHWEIS_TAGE_MAX} Tagen wählen (von – bis).`,
});

const quals = (m) => liste(m && m.qualifikationen).filter((q) => q.id && !q.nurStatus);
const hatQualAm = (m, tag) => (p, q) => qualGueltig(m, p, q, tag);
const personName = (p) => `${p.vorname || ""} ${p.nachname || ""}`.trim() || "?";

/** @param {{ m: any, bereich: any, aendere: (funktionen: any[]) => void }} props */
export function FunktionenPflege({ m, bereich, aendere }) {
  const funktionen = liste(bereich.funktionen);
  const patch = (id, p) => aendere(funktionen.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const neu = () => {
    let n = funktionen.length + 1;
    while (funktionen.some((f) => f.id === `f${n}`)) n += 1;
    aendere([...funktionen, { id: `f${n}`, name: "Neue Funktion", qualifikationen: [] }]);
  };
  return h("div", { style: { display: "grid", gap: 8 } },
    h("strong", null, "Mindestfunktionen der Besatzung"),
    h("p", { style: { margin: 0, fontSize: 13 } }, RETTUNG_TEXTE.hinweis),
    funktionen.map((f, i) => {
      const gewaehlt = Array.isArray(f.qualifikationen) ? f.qualifikationen : [];
      return h("div", { key: f.id, role: "group", "aria-label": `Funktion ${i + 1} von ${bereich.name}`, style: { display: "grid", gap: 6 } },
        h("label", { style: FELD }, `Bezeichnung der Funktion ${i + 1}`,
          h("input", { value: f.name, maxLength: BEREICH_GRENZEN.textMax, style: EINGABE, onChange: (e) => patch(f.id, { name: e.target.value }) })),
        h("div", { style: ZEILE }, h("span", null, "Eine davon genügt:"),
          quals(m).map((q) => h("label", { key: q.id, style: { display: "inline-flex", gap: 4, alignItems: "center" } },
            h("input", { type: "checkbox", checked: gewaehlt.includes(q.id),
              onChange: (e) => patch(f.id, { qualifikationen: e.target.checked ? [...gewaehlt, q.id] : gewaehlt.filter((x) => x !== q.id) }) }),
            q.name || q.id)),
          !gewaehlt.length && h("span", { style: { fontSize: 13 } }, "(keine gewählt: jede Person)")),
        h("div", null, knopf(`Funktion ${i + 1} entfernen`, () => aendere(funktionen.filter((x) => x.id !== f.id)))));
    }),
    funktionen.length < BEREICH_GRENZEN.funktionenJeBereich && h("div", null, knopf(`Funktion für ${bereich.name} hinzufügen`, neu)));
}

/** @param {{ m: any, einheitId: any, datum: string, dienstId: string, personenImDienst: any[] }} props */
export function FunktionsUebersicht({ m, einheitId, datum, dienstId, personenImDienst }) {
  const einheit = liste(m && m.einheiten).find((e) => String(e.id) === String(einheitId));
  const mittel = liste(einheit && einheit.bereiche).filter((b) => liste(b.funktionen).length && b.soll && b.soll[dienstId] > 0);
  if (!mittel.length) return null;
  const plan = m.bereichsPlan || {};
  return h("section", { "aria-label": `Funktionen am ${datum}`, style: { display: "grid", gap: 6 } },
    h("h3", { style: { margin: 0, fontSize: 15 } }, "Funktionen der Besatzung"),
    h("ul", { style: { margin: 0, paddingLeft: 18 } }, mittel.map((b) => h("li", { key: b.id, style: { overflowWrap: "anywhere" } },
      h("strong", null, b.name), ": ",
      funktionsBesetzung(b.funktionen, liste(personenImDienst).filter((p) => plan[`${p.id}|${datum}`] === b.id), hatQualAm(m, datum))
        .map((f) => `${f.name}: ${f.person ? personName(f.person) : "offen"}`).join("; ")))));
}

const folgetag = (t) => new Date(Date.parse(`${t}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

/**
 * Die Zeilen des Nachweises (rein, ohne Personenangaben): je Tag, Dienst und Rettungsmittel mit Soll im Dienst.
 * @param {any} m Betrieb in der Sicht der Rolle
 * @param {string} von @param {string} bis
 * @returns {{ zeilen: any[] } | { grund: string }}
 */
export function nachweisZeilen(m, von, bis) {
  const zeitraum = { grund: RETTUNG_TEXTE.zeitraum };
  if (!echterTag(von) || !echterTag(bis) || bis < von) return zeitraum;
  const tage = [];
  for (let d = von; d <= bis; d = folgetag(d)) { if (tage.length >= NACHWEIS_TAGE_MAX) return zeitraum; tage.push(d); }
  const ctx = kontext(), plan = m.bereichsPlan || {}, zeilen = [];
  const dienstarten = liste(m.dienstarten).filter((d) => d.id);
  for (const datum of tage) {
    const imDienst = aktive(m, datum).map((p) => ({ p, dienst: personTag(m, p, datum).dienstId }));
    for (const da of dienstarten) for (const e of liste(m.einheiten)) for (const b of liste(e.bereiche)) {
      const soll = b.soll && Number.isInteger(b.soll[da.id]) ? b.soll[da.id] : 0;
      if (soll <= 0) continue;
      const zugeordnet = imDienst.filter((x) => x.dienst === da.id && plan[`${x.p.id}|${datum}`] === b.id).map((x) => x.p);
      const [dVon, dBis] = fenster(datum, da);
      const bestaetigt = zugeordnet.length > 0 && zugeordnet.every((p) => {
        const z = bestaetigteDienstzeit(m, p.id, datum, ctx).dienstzeit;
        if (!z) return false;
        const [iVon, iBis] = fenster(datum, { start: z.von, ende: z.bis });
        return iVon < dBis && dVon < iBis;
      });
      const funktionen = funktionsBesetzung(b.funktionen, zugeordnet, hatQualAm(m, datum));
      const offen = funktionen.filter((f) => !f.person).map((f) => f.name);
      zeilen.push({ datum, einheit: e.name || e.id, mittel: b.name, dienst: da.name || da.id, soll, zugeordnet: zugeordnet.length,
        ist: bestaetigt ? zugeordnet.length : null, funktionen: funktionen.length, offen,
        status: !bestaetigt ? "ungeklärt" : zugeordnet.length >= soll && !offen.length ? "vollständig besetzt" : "nicht vollständig besetzt" });
    }
  }
  return { zeilen };
}

export const nachweisCsv = (zeilen) => csvDatei([
  "Datum;Einheit;Rettungsmittel;Dienst;Soll;Zugeordnet;Ist erfasst;Funktionen;Offene Funktionen laut Zuordnung;Stand",
  ...zeilen.map((z) => [z.datum, z.einheit, z.mittel, z.dienst, z.soll, z.zugeordnet, z.ist === null ? "ungeklärt" : z.ist,
    z.funktionen, z.offen.join(", "), z.status].map(csvText).join(";")),
]);

/** Zeitraum wählen, Zeilen sehen, CSV laden. Nur mit Berichtszugriff „voll“ und wirkendem Modul. @param {{ k: any }} p */
export function BesetzungsNachweis({ k }) {
  const heute = (k && (k.datum || k.heute)) || "";
  const [von, setVon] = useState(heute);
  const [bis, setBis] = useState(heute);
  const [offen, setOffen] = useState(false);
  const [ergebnis, setErgebnis] = useState(/** @type {any} */ (null));
  if (!k || k.berichtZugriff !== "voll" || !modulAktiv(k.m, "bereichsplan")) return null;
  const r = offen ? nachweisZeilen(k.m, von, bis) : null;
  const laden = () => {
    const ok = r && r.zeilen && lade(`besetzungsnachweis_${von}_${bis}.csv`, nachweisCsv(r.zeilen), "text/csv;charset=utf-8");
    if (ok) void csvExportAudit({ art: "besetzungsnachweis", zeitraum: /^\d{4}-(0[1-9]|1[0-2])/.test(von) ? von.slice(0, 7) : null, zeilen: r.zeilen.length });
    setErgebnis(ok ? { status: "Besetzungsnachweis als CSV gespeichert." } : { fehler: "Die Datei konnte nicht erstellt werden." });
  };
  return h("section", { "aria-label": "Besetzungsnachweis", style: { display: "grid", gap: 8, maxWidth: "100%" } },
    h("h3", { style: { margin: 0, fontSize: 15 } }, "Besetzungsnachweis je Rettungsmittel"),
    h("p", { style: { margin: 0, fontSize: 13 } }, RETTUNG_TEXTE.nachweisHinweis),
    h("div", { style: ZEILE },
      h("label", { style: FELD }, "Nachweis von", h("input", { type: "date", value: von, style: EINGABE, onChange: (e) => { setVon(e.target.value); setErgebnis(null); } })),
      h("label", { style: FELD }, "Nachweis bis", h("input", { type: "date", value: bis, style: EINGABE, onChange: (e) => { setBis(e.target.value); setErgebnis(null); } }))),
    h("div", { style: ZEILE },
      knopf(offen ? "Nachweis ausblenden" : "Nachweis anzeigen", () => setOffen(!offen)),
      r && r.zeilen && r.zeilen.length > 0 && knopf("Nachweis als CSV herunterladen", laden)),
    r && r.grund && meldungZeile(r.grund),
    r && r.zeilen && (r.zeilen.length === 0 ? h("p", { style: { margin: 0 } }, "Kein Rettungsmittel mit Soll in diesem Zeitraum.")
      : h("ul", { style: { margin: 0, paddingLeft: 18 } }, r.zeilen.slice(0, ANZEIGE_MAX).map((z, i) => h("li", { key: i, style: { overflowWrap: "anywhere" } },
        `${z.datum} · ${z.mittel} · ${z.dienst}: ${z.zugeordnet} von ${z.soll} zugeordnet, Ist ${z.ist === null ? "ungeklärt" : z.ist}`
        + `${z.offen.length ? `, offen: ${z.offen.join(", ")}` : ""} — ${z.status}`)))),
    r && r.zeilen && r.zeilen.length > ANZEIGE_MAX && h("p", { style: { margin: 0 } }, `${r.zeilen.length - ANZEIGE_MAX} weitere Zeilen stehen in der CSV-Datei.`),
    ergebnis && ergebnis.fehler && meldungZeile(ergebnis.fehler),
    statusZeile(ergebnis && ergebnis.status ? ergebnis.status : ""));
}

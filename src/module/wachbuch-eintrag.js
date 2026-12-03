/* ==========================================================================
   WACHBUCH — Eintragen über den eigenen Schreibweg (WB-1)

   Kein JSX (createElement, wie posten-pflege.js): wachbuch.jsx (V4-Pin) bleibt, wie es
   ist; diese Datei hängt sich über src/module/index.js unter die Tagesansicht. Form nur
   über das Token var(--v4-r-klein); keine Farb- oder Formliteralwerte.

   Gezeigt nur, wenn
     - die Rolle eintragen darf (zugriff.js `wachbuchEintragen`: Leitung, Planung,
       Beschäftigte, nicht Demo — wie am Server),
     - die Sitzung eine Person hat und ein Aktionsobjekt mit `wachbuchEintragen`,
     - die Person an diesem Tag im Postenplan auf einem Posten eines Objekts steht
       (dieselbe Regel wie am Server, R-2) und der Tag heute oder gestern ist.
   Maßgeblich bleibt der Server (POST /api/wachbuch). Verfasser und Erfassungszeit
   setzt er; die Oberfläche übernimmt den gespeicherten Eintrag aus der Antwort
   (src/app/aktionen/branchen.js). Eine Absage steht sichtbar da (role="alert"), nie
   „gespeichert“. Dieselbe Kennung bleibt bis zum Erfolg (Wiederholung nach
   Verbindungsabbruch legt keinen zweiten Eintrag an). Nachtrag (E-4, 2026-12-03): Feld
   „Bezug“ mit den Ursprungseinträgen, die die Rolle an diesem Tag für das Objekt sieht
   (nachtragZiele, dieselbe Regel wie am Server); das Original bleibt unverändert, Verfasser,
   Zeit und Bezug zeigt die Ansicht (wachbuch-ansicht.js). Hinweis zum Freitext (Modulplan
   2 (e)): keine Gesundheitsdaten, Dritte nur soweit für den Vorfall nötig.
   Nachtrag zu älteren Einträgen (2026-12-03, Schalter CENTRIC_WACHBUCH_NACHTRAG_ALT, Vorgabe AUS): Meldet der Server
   `wachbuchNachtragTage` (GET /api/bestand, nur bei an; k.wachbuchNachtragTage über modulKontext), zeigt die Maske an
   Tagen älter als gestern bis zu dieser Grenze nur den Nachtrag (Bezug Pflicht, kein „neuer Eintrag“) — tagModus.
   ========================================================================== */
import { createElement as h, useState } from "react";
import { WACHBUCH_ARTEN, WACHBUCH_GRENZEN } from "../../server/lib/modul-wachbuch.mjs";
import { postenIdsVon } from "../../server/lib/modul-posten.mjs";
import { nachtragZiele, nachtragZielText } from "./wachbuch-ansicht.js";

const RAHMEN = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere", display: "grid", gap: 8 };
const FELD = { display: "grid", gap: 4, maxWidth: "100%" };
const EINGABE = { maxWidth: "100%", boxSizing: "border-box", width: "100%" };
const ART = { vorkommnis: "Vorkommnis", kontrollgang: "Kontrollgang", uebergabe: "Übergabe", hinweis: "Hinweis" };
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;

export const WACHBUCH_FREITEXT_HINWEIS = "Bitte keine Gesundheitsdaten oder andere besonders schützenswerte Angaben eintragen. "
  + "Andere Personen nur nennen, soweit es für den Vorfall nötig ist.";

/** Der Vortag eines Tages (JJJJ-MM-TT). */
const vortag = (t) => new Date(new Date(`${t}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);

/**
 * Objekte, auf deren Posten die Person an diesem Tag eingeteilt ist (gespiegelte Regel von darfEintragen, server/lib/modul-wege.mjs).
 * @param {any} m @param {string | null} person @param {string} datum
 * @returns {any[]}
 */
export function eintragbareObjekte(m, person, datum) {
  if (!istObjekt(m) || !person || typeof datum !== "string" || !TAG.test(datum)) return [];
  const plan = istObjekt(m.postenPlan) ? m.postenPlan : {};
  const posten = postenIdsVon(plan[`${person}|${datum}`]);
  if (!posten.length) return [];
  return (Array.isArray(m.objekte) ? m.objekte : []).filter((o) => istObjekt(o) && Array.isArray(o.posten)
    && o.posten.some((p) => istObjekt(p) && posten.includes(p.id)));
}

/** Darf an diesem Tag eingetragen werden (heute oder gestern, wie am Server)? @param {string} datum @param {string} heute */
export function tagEintragbar(datum, heute) {
  return typeof datum === "string" && typeof heute === "string" && TAG.test(datum) && TAG.test(heute) && datum <= heute && datum >= vortag(heute);
}

/**
 * Was an diesem Tag geht (wie am Server): "eintrag" heute/gestern, "nachtrag" älter bis `tage` zurück (nur wenn der Server die
 * Nachtragsfrist meldet, `tage` > 1), sonst null. @param {string} datum @param {string} heute @param {number} [tage]
 * @returns {"eintrag" | "nachtrag" | null}
 */
export function tagModus(datum, heute, tage = 0) {
  if (tagEintragbar(datum, heute)) return "eintrag";
  if (!Number.isInteger(tage) || tage < 2 || typeof datum !== "string" || typeof heute !== "string" || !TAG.test(datum) || !TAG.test(heute)) return null;
  const grenze = new Date(new Date(`${heute}T12:00:00Z`).getTime() - tage * 86400000).toISOString().slice(0, 10);
  return datum < heute && datum >= grenze ? "nachtrag" : null;
}

/** Eine neue Kennung der Form, die der Server annimmt (wb-…). */
export function neueWachbuchKennung() {
  const c = globalThis.crypto;
  const roh = c && typeof c.getRandomValues === "function"
    ? Array.from(c.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("")
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `wb-${roh}`;
}

/** Die Felder, die hinausgehen — nie vonId, erfasst oder einheitId; nachtragZu nur mit Wert (E-4). */
export function wachbuchAngabe({ id, datum, uhrzeit, objektId, art, text, nachtragZu = null }) {
  return { id, datum, uhrzeit, objektId, art, text, ...(typeof nachtragZu === "string" && nachtragZu ? { nachtragZu } : {}) };
}

/** @param {{ k: any }} props */
export function WachbuchEintrag({ k }) {
  const darf = !!k && k.wachbuchEintragen === true && !!k.person && !!k.akt && typeof k.akt.wachbuchEintragen === "function";
  const objekte = darf ? eintragbareObjekte(k.m, k.person, k.datum) : [];
  const [objektId, setObjekt] = useState("");
  const [uhrzeit, setUhrzeit] = useState("");
  const [art, setArt] = useState(WACHBUCH_ARTEN[0]);
  const [text, setText] = useState("");
  const [bezug, setBezug] = useState("");
  const [kennung, setKennung] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState("");
  const [fehler, setFehler] = useState("");
  if (!darf) return null;
  const modus = tagModus(k.datum, k.heute, k.wachbuchNachtragTage);
  if (!modus) return h("p", null, Number.isInteger(k.wachbuchNachtragTage) && k.wachbuchNachtragTage > 1
    ? `Eingetragen wird nur für heute oder gestern; ein Nachtrag zu einem Eintrag bis ${k.wachbuchNachtragTage} Tage zurück.`
    : "Eingetragen wird nur für heute oder gestern.");
  const nurNachtrag = modus === "nachtrag";
  if (!objekte.length) return h("p", null, "Eintragen kann, wer an diesem Tag auf einem Posten eines Objekts eingeteilt ist.");
  const ziel = objektId && objekte.some((o) => o.id === objektId) ? objektId : objekte[0].id;
  const ziele = nachtragZiele(k.m, { objektId: ziel, datum: k.datum, zugriff: k.wachbuchZugriff || "keiner", person: k.person,
    eigeneEinheit: k.eigeneEinheit || null });
  const zu = bezug && ziele.some((x) => x.id === bezug) ? bezug : (nurNachtrag && ziele.length ? ziele[0].id : "");
  if (nurNachtrag && !ziele.length) return h("p", null, "An diesem Tag gibt es keinen Eintrag, zu dem du einen Nachtrag schreiben kannst.");
  const zuLang = text.length > WACHBUCH_GRENZEN.textMax;
  const bereit = !laeuft && (!nurNachtrag || !!zu) && /^([01]\d|2[0-3]):[0-5]\d$/.test(uhrzeit) && !!text.trim() && !zuLang;
  const absenden = async () => {
    if (!bereit) return;
    const id = kennung || neueWachbuchKennung();
    setKennung(id); setLaeuft(true); setFehler(""); setMeldung("");
    try {
      const erg = await k.akt.wachbuchEintragen(wachbuchAngabe({ id, datum: k.datum, uhrzeit, objektId: ziel, art, text, nachtragZu: zu }));
      setMeldung(`${erg.wiederholt ? "Schon eingetragen" : "Eingetragen"}: ${erg.eintrag.uhrzeit} · erfasst ${String(erg.eintrag.erfasst).slice(0, 16).replace("T", " ")} (Serverzeit, UTC)`);
      setText(""); setKennung(""); setBezug("");
    } catch (e) {
      setFehler((e && e.message) || "Der Eintrag wurde nicht gespeichert.");
    } finally {
      setLaeuft(false);
    }
  };
  const aendern = (setter) => (ev) => { setter(ev.target.value); setKennung(""); };
  return h("form", { "aria-label": "Wachbucheintrag", style: RAHMEN, onSubmit: (ev) => { ev.preventDefault(); absenden(); } },
    h("strong", null, nurNachtrag ? "Nachtrag zu einem Eintrag" : "Neuer Eintrag"),
    h("label", { style: FELD }, "Objekt",
      h("select", { value: ziel, onChange: aendern(setObjekt), style: EINGABE },
        objekte.map((o) => h("option", { key: o.id, value: o.id }, o.name || o.id)))),
    h("label", { style: FELD }, "Bezug",
      h("select", { value: zu, onChange: aendern(setBezug), style: EINGABE },
        nurNachtrag ? null : h("option", { value: "" }, "— neuer Eintrag —"),
        ziele.map((x) => h("option", { key: x.id, value: x.id }, nachtragZielText(x))))),
    h("label", { style: FELD }, "Uhrzeit des Ereignisses",
      h("input", { type: "time", value: uhrzeit, required: true, onChange: aendern(setUhrzeit), style: EINGABE })),
    h("label", { style: FELD }, "Art",
      h("select", { value: art, onChange: aendern(setArt), style: EINGABE },
        WACHBUCH_ARTEN.map((a) => h("option", { key: a, value: a }, ART[a] || a)))),
    h("label", { style: FELD }, "Text",
      h("textarea", { value: text, rows: 3, maxLength: WACHBUCH_GRENZEN.textMax, required: true, onChange: aendern(setText), style: EINGABE,
        "aria-describedby": "wachbuch-freitext-hinweis" })),
    h("p", { id: "wachbuch-freitext-hinweis", style: { margin: 0 } }, WACHBUCH_FREITEXT_HINWEIS),
    h("p", { style: { margin: 0 } }, "Ein gespeicherter Eintrag lässt sich nicht ändern; eine Korrektur oder Ergänzung trägst du als Nachtrag zum Eintrag ein (Bezug). Verfasser, Zeit der Erfassung und Einheit setzt der Server."),
    h("div", null, h("button", { type: "submit", disabled: !bereit }, laeuft ? "Wird gespeichert …" : "Eintragen")),
    fehler ? h("p", { role: "alert", style: { margin: 0 } }, fehler) : null,
    meldung ? h("p", { role: "status", style: { margin: 0 } }, meldung) : null);
}

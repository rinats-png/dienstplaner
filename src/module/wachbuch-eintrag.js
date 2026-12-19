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
   Nachtragsfrist (Betreiberentscheidung 2026-12-03 §2, wie am Server wachbuchTagGrund): An Tagen älter als gestern zeigt die
   Maske nur den Nachtrag (Bezug Pflicht, nicht vorgewählt) — bis einschließlich 7 Tage nach dem Eintrag für alle, die
   eintragen dürfen; danach nur für die Leitung (k.wachbuchNachtragSpaet, modulKontext) mit Pflichtfeld „Begründung“. Die
   Frist steht in der Maske. Erfassungszeit und Verfasser setzt der Server (keine Rückdatierung).
   ========================================================================== */
import { createElement as h, useState } from "react";
import { WACHBUCH_ARTEN, WACHBUCH_GRENZEN, WACHBUCH_NACHTRAG_FRIST_TAGE, WACHBUCH_BEGRUENDUNG, wachbuchInFrist }
  from "../../server/lib/modul-wachbuch.mjs";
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
 * Was an diesem Tag geht (wie am Server): "eintrag" heute/gestern (neuer Eintrag oder Nachtrag), "nachtrag" älter bis
 * einschließlich WACHBUCH_NACHTRAG_FRIST_TAGE, "nachtrag-spaet" danach (nur mit `spaet`: Leitung, Begründung Pflicht), sonst null.
 * @param {string} datum @param {string} heute @param {{ spaet?: boolean }} [o]
 * @returns {"eintrag" | "nachtrag" | "nachtrag-spaet" | null}
 */
export function tagModus(datum, heute, { spaet = false } = {}) {
  if (tagEintragbar(datum, heute)) return "eintrag";
  if (typeof datum !== "string" || typeof heute !== "string" || !TAG.test(datum) || !TAG.test(heute) || datum > heute) return null;
  if (wachbuchInFrist(datum, heute)) return "nachtrag";
  return spaet === true ? "nachtrag-spaet" : null;
}

/** Hinweis zur Frist (in der Maske und an gesperrten Tagen). */
export const WACHBUCH_FRIST_HINWEIS = `Neue Einträge nur für heute oder gestern. Nachträge bis ${WACHBUCH_NACHTRAG_FRIST_TAGE} Tage nach dem Eintrag; `
  + "danach nur durch die Leitung, mit Begründung.";

/** Eine neue Kennung der Form, die der Server annimmt (wb-…). */
export function neueWachbuchKennung() {
  const c = globalThis.crypto;
  const roh = c && typeof c.getRandomValues === "function"
    ? Array.from(c.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("")
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `wb-${roh}`;
}

/** Sichtbarer Text einer Absage. Ohne Antwort (Netz, Zeitgrenze) ist offen, ob gespeichert wurde — die Wiederholung trägt dieselbe
    Kennung; bei abgelaufener Anmeldung steht sonst nur der interne Code da. @param {any} e */
export function wachbuchFehlertext(e) {
  if (e && (e.name === "TypeError" || e.name === "AbortError"))
    return "Keine Antwort vom Server — ob der Eintrag gespeichert wurde, ist offen. Bitte unverändert erneut „Eintragen“: Er wird nicht doppelt angelegt.";
  if (e && e.message === "nicht-angemeldet") return "Die Anmeldung ist abgelaufen. Der Eintrag wurde nicht gespeichert.";
  return (e && e.message) || "Der Eintrag wurde nicht gespeichert.";
}

/** Die Felder, die hinausgehen — nie vonId, erfasst oder einheitId; nachtragZu nur mit Wert (E-4); begruendung nur mit Wert und
    nur an einem Nachtrag (Frist überschritten). */
export function wachbuchAngabe({ id, datum, uhrzeit, objektId, art, text, nachtragZu = null, begruendung = null }) {
  const mitBezug = typeof nachtragZu === "string" && nachtragZu;
  return { id, datum, uhrzeit, objektId, art, text, ...(mitBezug ? { nachtragZu } : {}),
    ...(mitBezug && typeof begruendung === "string" && begruendung.trim() ? { begruendung: begruendung.trim() } : {}) };
}

/** @param {{ k: any }} props */
export function WachbuchEintrag({ k }) {
  const darf = !!k && k.wachbuchEintragen === true && !!k.person && !!k.akt && typeof k.akt.wachbuchEintragen === "function";
  const postenObjekte = darf ? eintragbareObjekte(k.m, k.person, k.datum) : [];
  const [objektId, setObjekt] = useState("");
  const [uhrzeit, setUhrzeit] = useState("");
  const [art, setArt] = useState(WACHBUCH_ARTEN[0]);
  const [text, setText] = useState("");
  const [bezug, setBezug] = useState("");
  const [begruendung, setBegruendung] = useState("");
  const [kennung, setKennung] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState("");
  const [fehler, setFehler] = useState("");
  if (!darf) return null;
  const modus = tagModus(k.datum, k.heute, { spaet: k.wachbuchNachtragSpaet === true });
  if (!modus) return h("p", null, WACHBUCH_FRIST_HINWEIS);
  const spaet = modus === "nachtrag-spaet";
  const leitung = k.wachbuchNachtragSpaet === true;
  /* Leitung ohne Posten am Tag (heute/gestern): nur Nachtragsmodus — wie der Server (wachbuchOhnePostenbindung). */
  const nurNachtrag = modus === "nachtrag" || spaet || (leitung && !postenObjekte.length);
  const zieleFuer = (objektIdX) => nachtragZiele(k.m, { objektId: objektIdX, datum: k.datum, zugriff: k.wachbuchZugriff || "keiner",
    person: k.person, eigeneEinheit: k.eigeneEinheit || null });
  /* Nachtrag der Leitung (Merker wachbuchNachtragSpaet: Leitung, nicht Demo): ohne Posten-Bindung (wachbuchOhnePostenbindung) — jedes
     Objekt ihrer Sicht mit einem Ursprung am Tag; gewöhnliche Einträge bleiben postengebunden. */
  const objekte = nurNachtrag && leitung ? (Array.isArray(k.m && k.m.objekte) ? k.m.objekte : []).filter((o) => istObjekt(o) && zieleFuer(o.id).length)
    : postenObjekte;
  if (nurNachtrag && leitung && !objekte.length && modus !== "eintrag")
    return h("p", null, "An diesem Tag gibt es keinen Eintrag, zu dem du einen Nachtrag schreiben kannst.");
  if (!objekte.length) return h("p", null, "Eintragen kann, wer an diesem Tag auf einem Posten eines Objekts eingeteilt ist.");
  const ziel = objektId && objekte.some((o) => o.id === objektId) ? objektId : objekte[0].id;
  const ziele = zieleFuer(ziel);
  /* Kein vorgewählter Bezug (W13 d): im Nachtragsmodus ist die Wahl Pflicht, „Eintragen“ bleibt bis dahin gesperrt. */
  const zu = bezug && ziele.some((x) => x.id === bezug) ? bezug : "";
  if (nurNachtrag && !ziele.length) return h("p", null, "An diesem Tag gibt es keinen Eintrag, zu dem du einen Nachtrag schreiben kannst.");
  const zuLang = text.length > WACHBUCH_GRENZEN.textMax;
  const begruendungOk = !spaet || (begruendung.trim().length >= WACHBUCH_BEGRUENDUNG.min && begruendung.trim().length <= WACHBUCH_BEGRUENDUNG.max);
  const bereit = !laeuft && (!nurNachtrag || !!zu) && begruendungOk && /^([01]\d|2[0-3]):[0-5]\d$/.test(uhrzeit) && !!text.trim() && !zuLang;
  const absenden = async () => {
    if (!bereit) return;
    const id = kennung || neueWachbuchKennung();
    setKennung(id); setLaeuft(true); setFehler(""); setMeldung("");
    try {
      const erg = await k.akt.wachbuchEintragen(wachbuchAngabe({ id, datum: k.datum, uhrzeit, objektId: ziel, art, text, nachtragZu: zu,
        begruendung: spaet ? begruendung : null }));
      setMeldung(`${erg.wiederholt ? "Schon eingetragen" : "Eingetragen"}: ${erg.eintrag.uhrzeit} · erfasst ${String(erg.eintrag.erfasst).slice(0, 16).replace("T", " ")} (Serverzeit, UTC)`);
      /* Was während des Sendens neu getippt wurde, bleibt stehen. */
      const leeren = (gesendet) => (jetzt) => (jetzt === gesendet ? "" : jetzt);
      setText(leeren(text)); setKennung(""); setBezug(leeren(bezug)); setBegruendung(leeren(begruendung));
    } catch (e) {
      setFehler(wachbuchFehlertext(e));
    } finally {
      setLaeuft(false);
    }
  };
  const aendern = (setter) => (ev) => { setter(ev.target.value); setKennung(""); };
  return h("form", { "aria-label": "Wachbucheintrag", "data-ungespeichert": text.trim() || begruendung.trim() ? "" : undefined, style: RAHMEN, onSubmit: (ev) => { ev.preventDefault(); absenden(); } },
    h("strong", null, spaet ? "Nachtrag nach Ablauf der Frist" : nurNachtrag ? "Nachtrag zu einem Eintrag" : "Neuer Eintrag"),
    h("p", { style: { margin: 0 } }, WACHBUCH_FRIST_HINWEIS),
    h("label", { style: FELD }, "Objekt",
      h("select", { value: ziel, onChange: aendern(setObjekt), style: EINGABE },
        objekte.map((o) => h("option", { key: o.id, value: o.id }, o.name || o.id)))),
    h("label", { style: FELD }, "Bezug",
      h("select", { value: zu, onChange: aendern(setBezug), style: EINGABE },
        h("option", { value: "" }, nurNachtrag ? "— Eintrag wählen —" : "— neuer Eintrag —"),
        ziele.map((x) => h("option", { key: x.id, value: x.id }, nachtragZielText(x))))),
    spaet ? h("label", { style: FELD }, `Begründung (Pflicht, ${WACHBUCH_BEGRUENDUNG.min} bis ${WACHBUCH_BEGRUENDUNG.max} Zeichen)`,
      h("textarea", { value: begruendung, rows: 2, maxLength: WACHBUCH_BEGRUENDUNG.max, required: true, onChange: aendern(setBegruendung),
        style: EINGABE })) : null,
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
    meldung ? h("p", { role: "status", "aria-live": "polite", style: { margin: 0 } }, meldung) : null);
}

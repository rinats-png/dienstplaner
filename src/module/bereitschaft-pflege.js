/* ==========================================================================
   BEREITSCHAFTSDIENST — Stufen pflegen und Dienste eintragen (M-UI-4, WP-19 Strang B)

   Kein JSX (wie posten-pflege.js): bereitschaftsdienst.jsx (Übersicht) bleibt
   unverändert (V4-Pin).

   BereitschaftEintragen  Bereitschaft oder Rufbereitschaft einer Person am Tag
                     (bereitschaft, „Person|Tag“) mit Stufe, Fenster und
                     Inanspruchnahmen — Leitung und Planung (Voll-Schreibweg).
                     Ein Eintrag derselben Person am selben Tag wird ersetzt.
   BereitschaftStufenPflege  Stufen (Name, Art, Faktor, Quelle) — nur die
                     Leitung (org.edit). Faktor leer heißt „ungeklärt“ (R1 a),
                     nie 0. Art und Faktor einer Stufe, die ein vergangener
                     oder abgeschlossener Dienst trägt, sind gesperrt (M-BD2 b,
                     wie der Server: gebundeneStufen) — für eine neue
                     Tariffassung eine neue Stufe anlegen. Eine Stufe mit
                     Diensten lässt sich nicht entfernen (Server: „Stufe
                     unbekannt“).
   Zeitraum (17.12.2026): Mit „Bis“ gilt derselbe Dienst für jeden Tag von „am Tag“ bis „Bis“ (höchstens
                     BEREITSCHAFT_ZEITRAUM_TAGE; eine Woche Bereitschaft ist ein Eintrag statt sieben). Die Maske nennt vorher, wie viele
                     Tage entstehen und wie viele vorhandene Einträge ersetzt werden, und weist darauf hin, an welchen Tagen die Person
                     abwesend ist (nur Hinweis, nie eine Sperre; ohne Grund der Abwesenheit). Geschrieben wird wie bisher das eine
                     Feld bereitschaft; jeder Tag geht einzeln durch die Prüfung des Servers.
   Der Server prüft Rechte (modul-wege.mjs), Form, Monatsabschluss, das
   Zwei-Jahres-Fenster und das wirkende Modul (bereitschaftZusammen).
   Nicht Teil dieser Maske (im Server umgesetzt): Opt-out (R3: pruefeBereitschaftOptOut,
   optOutWirksamAm), Ruhezeit nach Inanspruchnahme (R4: ruhezeitNachEinsatzStunden).
   ========================================================================== */
import { createElement as h, useState } from "react";
import {
  pruefeBereitschaftStufe, pruefeBereitschaftEintrag, gebundeneStufen, BEREITSCHAFT_ARTEN, BEREITSCHAFT_GRENZEN,
} from "../../server/lib/modul-bereitschaftsdienst.mjs";
import { BereitschaftsUebersicht } from "./bereitschaftsdienst.jsx";
import { RAHMEN, FELD, EINGABE, ZEILE, UEBERSCHRIFT, knopf, liste, istObjekt, personName, neueKennung, meldungZeile, statusZeile,
  modulSchreibeVon, NUR_LEITUNG, NUR_PLANUNG, useSpeicherStatus, useEntwurf, VERALTET } from "./modul-pflege.js";

const ART_TEXT = Object.freeze({ bereitschaft: "Bereitschaftsdienst", rufbereitschaft: "Rufbereitschaft" });

/** Schreibweg der Dienste: Leitung und Planung, nur bereitschaft. @param {any} k @param {readonly any[]} [register] */
export const bereitschaftSchreibeVon = (k, register) => modulSchreibeVon(k, ["bereitschaft"], { modul: "bereitschaftsdienst", stufe: "planung", liste: register });
/** Schreibweg der Stufen: nur die Leitung, nur bereitschaftStufen. @param {any} k @param {readonly any[]} [register] */
export const bereitschaftStufenSchreibeVon = (k, register) => modulSchreibeVon(k, ["bereitschaftStufen"], { modul: "bereitschaftsdienst", stufe: "leitung", liste: register });

/**
 * Der Eintrag aus den Formularwerten — oder ein Grund (Prüfung wie der Server, pruefeBereitschaftEintrag).
 * @param {any} m @param {{ person: string, stufe: string, beginn: string, ende: string, inanspruchnahmen: { von: string, bis: string }[] }} f
 * @param {string} datum
 * @returns {{ bereitschaft: any } | { grund: string }}
 */
export function bereitschaftEintragen(m, f, datum) {
  if (!f.person) return { grund: "Bitte eine Person wählen." };
  const e = { stufe: f.stufe, beginn: f.beginn, ende: f.ende, ...(f.inanspruchnahmen.length ? { inanspruchnahmen: f.inanspruchnahmen.map((i) => ({ von: i.von, bis: i.bis })) } : {}) };
  const g = pruefeBereitschaftEintrag(e, liste(m && m.bereitschaftStufen));
  if (g) return { grund: g };
  return { bereitschaft: { ...(istObjekt(m && m.bereitschaft) ? m.bereitschaft : {}), [`${f.person}|${datum}`]: e } };
}

/** Höchstzahl der Tage, die ein Eintrag mit „Bis“ umfasst (eine Eingabe, die versehentlich ein Jahr überspannt, schreibt nichts). */
export const BEREITSCHAFT_ZEITRAUM_TAGE = 31;

const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;
const echterTag = (t) => typeof t === "string" && TAG_FORM.test(t) && new Date(`${t}T12:00:00Z`).toISOString().slice(0, 10) === t;
const datumKurz = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
/** Die Tage von … bis … einschließlich (nur gültige Tage, von ≤ bis, höchstens BEREITSCHAFT_ZEITRAUM_TAGE) — oder ein Grund. @param {string} von @param {string} bis */
export function bereitschaftTage(von, bis) {
  if (!echterTag(von)) return { grund: "Tag ungültig (JJJJ-MM-TT)." };
  if (bis === "" || bis === undefined || bis === null || bis === von) return { tage: [von] };
  if (!echterTag(bis)) return { grund: "„Bis“ ist kein gültiger Tag." };
  if (bis < von) return { grund: "„Bis“ liegt vor dem Tag der Bereitschaft." };
  const tage = [];
  for (let t = new Date(`${von}T12:00:00Z`); t.toISOString().slice(0, 10) <= bis && tage.length <= BEREITSCHAFT_ZEITRAUM_TAGE; t = new Date(t.getTime() + 86400000))
    tage.push(t.toISOString().slice(0, 10));
  if (tage.length > BEREITSCHAFT_ZEITRAUM_TAGE) return { grund: `Höchstens ${BEREITSCHAFT_ZEITRAUM_TAGE} Tage in einem Schritt.` };
  return { tage };
}

/** Die Tage, an denen die Person laut Betrieb abwesend ist (nur Tage, kein Grund — die Art der Abwesenheit gehört nicht in diese Maske). @param {any} m @param {string} personId @param {string[]} tage */
export function bereitschaftAbwesendTage(m, personId, tage) {
  const abw = liste(m && m.abwesenheiten).filter((a) => String(a.personId) === String(personId));
  return tage.filter((t) => abw.some((a) => typeof a.von === "string" && typeof a.bis === "string" && a.von <= t && a.bis >= t));
}

/**
 * Der Dienst für jeden Tag von `datum` bis `bis` — oder ein Grund. Jeder Tag wird wie ein einzelner Eintrag geprüft (gleiche Prüfung
 * wie der Server); vorhandene Einträge derselben Person an diesen Tagen werden ersetzt (`ersetzt`), nichts anderes ändert sich.
 * @param {any} m @param {{ person: string, stufe: string, beginn: string, ende: string, inanspruchnahmen: { von: string, bis: string }[] }} f
 * @param {string} datum @param {string} [bis]
 * @returns {{ bereitschaft: any, tage: string[], ersetzt: number, abwesend: string[] } | { grund: string }}
 */
export function bereitschaftZeitraumEintragen(m, f, datum, bis = "") {
  const t = bereitschaftTage(datum, bis);
  if ("grund" in t) return { grund: t.grund };
  const erste = bereitschaftEintragen(m, f, t.tage[0]);
  if ("grund" in erste) return erste;
  const alt = istObjekt(m && m.bereitschaft) ? m.bereitschaft : {};
  const e = erste.bereitschaft[`${f.person}|${t.tage[0]}`];
  const neu = { ...alt };
  let ersetzt = 0;
  for (const tag of t.tage) {
    const k = `${f.person}|${tag}`;
    if (k in alt) ersetzt += 1;
    neu[k] = JSON.parse(JSON.stringify(e));
  }
  return { bereitschaft: neu, tage: t.tage, ersetzt, abwesend: bereitschaftAbwesendTage(m, f.person, t.tage) };
}

/** Die Dienste nach dem Entfernen eines Eintrags. @param {any} m @param {string} schluessel */
export function bereitschaftEntfernen(m, schluessel) {
  const neu = { ...(istObjekt(m && m.bereitschaft) ? m.bereitschaft : {}) };
  delete neu[schluessel];
  return neu;
}

/** @param {{ m: any, datum: string, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function BereitschaftEintragen({ m, datum, schreibe }) {
  const stufen = liste(m && m.bereitschaftStufen);
  const leerF = { person: "", stufe: stufen[0] ? stufen[0].id : "", beginn: "", ende: "", inanspruchnahmen: [] };
  const [f, setF] = useState(leerF);
  const [bis, setBis] = useState("");
  const [meldung, setMeldung] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  if (!schreibe) return h("p", { style: { margin: 0 } }, `Bereitschaft eintragen: ${NUR_PLANUNG}`);
  if (!stufen.length) return h("p", { style: { margin: 0 } }, "Zuerst Bereitschaftsstufen anlegen (Leitung).");
  const personen = liste(m.personen).filter((p) => p.status !== "ausgetreten");
  const plan = istObjekt(m.bereitschaft) ? m.bereitschaft : {};
  const amTag = Object.keys(plan).filter((k) => k.slice(k.lastIndexOf("|") + 1) === datum).sort();
  const name = (pid) => personName(personen.find((p) => String(p.id) === pid) || liste(m.personen).find((p) => String(p.id) === pid));
  const stufeVon = (id) => stufen.find((s) => s.id === id);
  const stufeGewaehlt = f.stufe && stufeVon(f.stufe) ? f.stufe : (stufen[0] ? stufen[0].id : "");
  const setI = (i, patch) => setF({ ...f, inanspruchnahmen: f.inanspruchnahmen.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  /* Vorschau der Wirkung (nur Anzeige): Tage, ersetzte Einträge, Abwesenheit — erst wenn Person, Beginn und Ende gewählt sind. */
  const wirkung = f.person && f.beginn && f.ende && bis ? bereitschaftZeitraumEintragen(m, { ...f, stufe: stufeGewaehlt }, datum, bis) : null;
  const eintragen = () => {
    const r = bereitschaftZeitraumEintragen(m, { ...f, stufe: stufeGewaehlt }, datum, bis);
    if ("grund" in r) { setMeldung(r.grund); setStatus(""); return; }
    setMeldung(""); warte(r.tage.length > 1 ? `Bereitschaft für ${r.tage.length} Tage eingetragen — wird gespeichert.` : "Bereitschaft eingetragen — wird gespeichert.", m, "bereitschaft", r.bereitschaft);
    schreibe("bereitschaft", r.bereitschaft);
    setF({ ...leerF, stufe: stufeGewaehlt }); setBis("");
  };
  return h("section", { "aria-label": `Bereitschaft eintragen am ${datum}`, style: { ...RAHMEN, display: "grid", gap: 8, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, `Bereitschaft eintragen am ${datum}`),
    amTag.length > 0 && h("ul", { "aria-label": `Eingetragene Bereitschaften am ${datum}`, style: { margin: 0, paddingLeft: 18 } }, amTag.map((k) => {
      const e = plan[k];
      const s = stufeVon(e && e.stufe);
      const wer = name(k.slice(0, k.lastIndexOf("|")));
      return h("li", { key: k, style: { display: "grid", gap: 4 } },
        `${wer}: ${s ? s.name : "Stufe unbekannt"}, ${e && e.beginn}–${e && e.ende}${e && Array.isArray(e.inanspruchnahmen) && e.inanspruchnahmen.length ? `, ${e.inanspruchnahmen.length} Inanspruchnahme(n)` : ""}`,
        h("div", null, knopf(`Bereitschaft von ${wer} am ${datum} entfernen`, () => { setMeldung(""); const neu = bereitschaftEntfernen(m, k); warte("Entfernt — wird gespeichert.", m, "bereitschaft", neu); schreibe("bereitschaft", neu); })));
    })),
    h("label", { style: FELD }, "Person",
      h("select", { "aria-label": "Person", value: f.person, style: EINGABE, onChange: (e) => setF({ ...f, person: e.target.value }) },
        h("option", { value: "" }, "— Person wählen —"),
        personen.map((p) => h("option", { key: p.id, value: p.id }, personName(p))))),
    h("label", { style: FELD }, "Stufe",
      h("select", { "aria-label": "Stufe", value: stufeGewaehlt, style: EINGABE, onChange: (e) => setF({ ...f, stufe: e.target.value }) },
        stufen.map((s) => h("option", { key: s.id, value: s.id }, `${s.name} (${ART_TEXT[s.art] || s.art})`)))),
    h("div", { style: ZEILE },
      h("label", { style: FELD }, "Beginn", h("input", { "aria-label": "Beginn", type: "time", value: f.beginn, onChange: (e) => setF({ ...f, beginn: e.target.value }) })),
      h("label", { style: FELD }, "Ende", h("input", { "aria-label": "Ende", type: "time", value: f.ende, onChange: (e) => setF({ ...f, ende: e.target.value }) }))),
    h("label", { style: FELD }, "Bis (letzter Tag, leer = nur dieser Tag)",
      h("input", { type: "date", min: datum, value: bis, style: EINGABE, onChange: (e) => setBis(e.target.value) })),
    wirkung && ("grund" in wirkung
      ? h("p", { role: "note", style: { margin: 0 } }, wirkung.grund)
      : h("p", { role: "note", style: { margin: 0 } },
        `Der Dienst gilt für ${wirkung.tage.length} Tage, ${datumKurz(wirkung.tage[0])} bis ${datumKurz(wirkung.tage[wirkung.tage.length - 1])}.`
        + (wirkung.ersetzt ? ` ${wirkung.ersetzt} vorhandene${wirkung.ersetzt === 1 ? "r Eintrag wird" : " Einträge werden"} ersetzt.` : "")
        + (wirkung.abwesend.length ? ` Hinweis: Die Person ist an ${wirkung.abwesend.length === 1 ? "diesem Tag" : "diesen Tagen"} abwesend: ${wirkung.abwesend.map(datumKurz).join(", ")}. Der Eintrag wird trotzdem gespeichert.` : ""))),
    f.inanspruchnahmen.map((x, i) => h("div", { key: i, style: ZEILE },
      h("label", { style: FELD }, `Inanspruchnahme ${i + 1} von`, h("input", { type: "time", value: x.von, onChange: (e) => setI(i, { von: e.target.value }) })),
      h("label", { style: FELD }, `Inanspruchnahme ${i + 1} bis`, h("input", { type: "time", value: x.bis, onChange: (e) => setI(i, { bis: e.target.value }) })),
      knopf(`Inanspruchnahme ${i + 1} entfernen`, () => setF({ ...f, inanspruchnahmen: f.inanspruchnahmen.filter((_, j) => j !== i) })))),
    h("div", { style: ZEILE },
      knopf("Inanspruchnahme hinzufügen", () => setF({ ...f, inanspruchnahmen: [...f.inanspruchnahmen, { von: "", bis: "" }] }),
        { disabled: f.inanspruchnahmen.length >= BEREITSCHAFT_GRENZEN.inanspruchnahmen }),
      knopf("Bereitschaft eintragen", eintragen, { disabled: !f.person || !f.beginn || !f.ende })),
    h("p", { style: { margin: 0 } }, "Ein Eintrag derselben Person am selben Tag wird ersetzt. In einem abgeschlossenen Monat weist der Server jede Änderung ab."),
    meldungZeile(meldung),
    statusZeile(status));
}

/** @param {{ m: any, heute: string, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function BereitschaftStufenPflege({ m, heute, schreibe }) {
  const gespeichert = liste(m && m.bereitschaftStufen);
  const [entwurf, setEntwurf, veraltet, verwerfen] = useEntwurf(gespeichert);
  const [meldung, setMeldung] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  if (!schreibe) return h("p", { style: { margin: 0 } }, `Bereitschaftsstufen: ${NUR_LEITUNG}`);
  const gebunden = gebundeneStufen(m, heute);
  const benutzt = new Set(Object.values(istObjekt(m.bereitschaft) ? m.bereitschaft : {}).filter(istObjekt).map((e) => String(e.stufe)));
  let fehler = "";
  for (const s of entwurf) { const g = pruefeBereitschaftStufe(s, entwurf); if (g) { fehler = g; break; } }
  const geaendert = JSON.stringify(entwurf) !== JSON.stringify(gespeichert);
  const setze = (id, patch) => setEntwurf(entwurf.map((s) => {
    if (s.id !== id) return s;
    const n = { ...s, ...patch };
    for (const k of Object.keys(patch)) if (patch[k] === undefined) delete n[k];
    return n;
  }));
  return h("section", { "aria-label": "Bereitschaftsstufen pflegen", style: { display: "grid", gap: 10, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, "Bereitschaftsstufen pflegen"),
    h("p", { style: { margin: 0 } }, "Stufen mit Art und Anrechnungsfaktor (0 bis 1) nach Tarif. Ohne Faktor bleibt die Vergütungsbewertung „ungeklärt“. Die Arbeitszeit wird nie mit dem Faktor gekürzt."),
    entwurf.map((s) => {
      const titel = s.name || "Neue Stufe";
      const stufeLabel = /^Stufe\b/i.test(titel) ? titel : `Stufe ${titel}`;
      const fest = gebunden.has(String(s.id)) && gespeichert.some((x) => x.id === s.id);
      return h("article", { key: s.id, "aria-label": stufeLabel, style: { ...RAHMEN, display: "grid", gap: 8 } },
        h("label", { style: FELD }, "Name der Stufe",
          h("input", { value: s.name || "", maxLength: BEREITSCHAFT_GRENZEN.nameMax, style: EINGABE, onChange: (e) => setze(s.id, { name: e.target.value }) })),
        h("label", { style: FELD }, `Art von ${titel}`,
          h("select", { value: s.art, disabled: fest, style: EINGABE, onChange: (e) => setze(s.id, { art: e.target.value }) },
            BEREITSCHAFT_ARTEN.map((a) => h("option", { key: a, value: a }, ART_TEXT[a] || a)))),
        h("label", { style: FELD }, `Faktor von ${titel} (0 bis 1, leer = ungeklärt)`,
          h("input", { type: "number", min: 0, max: 1, step: 0.05, inputMode: "decimal", disabled: fest, style: EINGABE,
            value: typeof s.faktor === "number" ? s.faktor : "",
            onChange: (e) => setze(s.id, { faktor: e.target.value === "" ? undefined : Number(e.target.value) }) })),
        h("label", { style: FELD }, `Quelle von ${titel} (Tarif, Fassung)`,
          h("input", { value: s.quelle || "", maxLength: BEREITSCHAFT_GRENZEN.quelleMax, style: EINGABE, onChange: (e) => setze(s.id, { quelle: e.target.value || undefined }) })),
        fest && h("p", { style: { margin: 0 } }, "Art und Faktor gelten für vergangene oder abgeschlossene Dienste und sind gesperrt. Für eine neue Tariffassung eine neue Stufe anlegen."),
        h("div", null, knopf(`${stufeLabel} entfernen`, () => {
          if (benutzt.has(String(s.id))) { setMeldung(`${titel}: Es sind noch Dienste mit dieser Stufe eingetragen.`); return; }
          setMeldung(""); setEntwurf(entwurf.filter((x) => x.id !== s.id));
        })));
    }),
    h("div", { style: ZEILE },
      knopf("Stufe hinzufügen", () => setEntwurf([...entwurf, { id: neueKennung("bst", entwurf.map((x) => x.id)), name: "", art: "bereitschaft" }]),
        { disabled: entwurf.length >= BEREITSCHAFT_GRENZEN.stufen })),
    meldungZeile(veraltet ? VERALTET : meldung || (geaendert ? fehler : "")),
    statusZeile(geaendert ? "" : status),
    h("div", { style: ZEILE },
      knopf("Stufen übernehmen", () => { schreibe("bereitschaftStufen", entwurf); setMeldung(""); warte("Stufen übernommen — wird gespeichert.", m, "bereitschaftStufen", entwurf); },
        { disabled: !geaendert || !!fehler || veraltet }),
      knopf("Stufen verwerfen", () => { verwerfen(); setMeldung(""); setStatus(""); }, { disabled: !geaendert })));
}

/** Die eine Oberfläche des Moduls am Ort „tag“: Übersicht, Eintragen, Stufen (index.js). */
export function BereitschaftErgaenzung({ k, register }) {
  return h("div", { style: { display: "grid", gap: 10 } },
    h(BereitschaftsUebersicht, { m: k.m, datum: k.datum, personen: Object.fromEntries(liste(k.personen && k.personen.length ? k.personen : k.personenImDienst).map((p) => [p.id, personName(p)])) }),
    h(BereitschaftEintragen, { m: k.m, datum: k.datum, schreibe: bereitschaftSchreibeVon(k, register) }),
    h(BereitschaftStufenPflege, { m: k.m, heute: k.heute, schreibe: bereitschaftStufenSchreibeVon(k, register) }));
}

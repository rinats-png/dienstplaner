/* ==========================================================================
   LÖSCHLAUF DER LEITUNG ALS EIGENER WEG — POST /api/loeschlauf (WP-48.4)

   Bis hierher lief der Löschlauf der Leitung (Aufbewahrungsfristen) nur in
   der Oberfläche: `raeumen` (aufbewahrung.mjs) auf den eigenen Betrieb der
   GET-Sicht, ein Eintrag im Betriebsprotokoll (mUpd), dann ein voller PUT
   ohne die fälligen Einträge. Der Server erkannte die Löschung daran, dass
   die Einträge fehlten (stempelSichern mit `loeschlauf: voll`). Mit dem
   Teilweg (WP-48.3) ist das nicht mehr darstellbar: Ein Delta löscht nie
   durch Weglassen (docs/acc45/WP48-TEILSPEICHERUNG.md 2.6, Entscheidung 6.1).

   Dieser Weg baut auf dem Server GENAU den Rumpf, den die Oberfläche heute
   schickt — Sicht der Rolle (wie GET) mit `raeumen(eigenerBetrieb, heute)`
   und demselben Protokolleintrag — und schickt ihn durch DIESELBE
   Schreibkette wie PUT /api/bestand (daten.mjs, ein Block): Rechte
   (zusammenfuehren), Stempel-Integrität mit derselben Frist
   (loeschStichtag), Monatsabschluss, Fachprüfung, Gestalt,
   Schrumpfungssicherung, Journal. Er löscht damit nie mehr und nie anderes
   als der heutige Weg bei gleichem Bestand (pruefungen/wp48-loeschlauf.test.js,
   Differenzialprüfung). Keine neue Regel, keine neue Konfliktregel.

   W248: Bei den Personen, die dieser Weg selbst anonymisiert, entfallen auch die früheren Personalnummern. Das
   Speichern der Leitung und der Kundenrolle (W248b, speicherwegAnonym) entfernt sie nur bei Personen, die schon am
   gespeicherten Stand nach Frist fällig sind und im neuen Stand anonym und ohne Nummer sind — nicht, solange die
   Löschsperre F23 im abgeschlossenen Monat ihre Anonymisierung zurückhält (imAbschlussGesperrt).

   Zusätzlich, nur strenger:
   - Schalter: nur mit CENTRIC_TEILSPEICHERUNG=true (sonst 404, wie der
     Teilweg; schalter.mjs). Der heutige Weg bleibt unverändert.
   - Recht: nur die Leitung (org.edit, Vollschreibrecht; auch als
     Demozugang). Kundenrolle, Planung, Schichtverantwortung, Beschäftigte,
     Betriebsrat, Betreiber, Sicherungsschlüssel: 403. Der Kundenrolle
     bleibt der unveränderte Weg über das Speichern (Review PR #346, M2).
   - Zwei Schritte: `{ vorschau: true }` rechnet und schreibt nichts; die
     Ausführung verlangt `{ bestaetigt: <kennung> }` aus der Vorschau. Hat
     sich das Fällige seitdem geändert (anderer Tag, andere Einträge), gibt
     es 409 LOESCHLAUF_VORSCHAU_VERALTET und nichts wird gelöscht.
   - Ungültige Fristangaben: 422, nichts wird gelöscht (fail-closed wie der
     Datenschutzlauf; der heutige Weg rechnete dann mit Ersatzwerten).
   - Idempotent: Dieselbe Bestätigung noch einmal löst keinen zweiten Lauf
     aus — das Fällige hat sich geändert (409) oder nichts ist mehr fällig
     (200). Bleibt nur, was das Speichern nie löscht (eingefrorenes Ist
     jenseits der Frist), ändert die Kette nichts außer dem Protokolleintrag:
     dann wird nichts geschrieben (200, `ausgefuehrt: false`, ohneWirkung).
   - Eigene Bremse `loeschlauf` (schutz.mjs).
   Der tägliche Datenschutzlauf (datenschutzlauf.mjs, Modus „an") bleibt
   ein eigener, unabhängiger Weg (B-N3).
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { vorschau, raeumen, berichtstext, aufbewahrungFehler, aufbewahrungSperrenCodes, anonymisiere, faelligePersonen as zurAnonymisierungFaellig } from "./aufbewahrung.mjs";
import { LOESCHREGELN, gesperrteArten } from "./loeschregeln.mjs";
import { abgeschlosseneMonate } from "./monatsabschluss.mjs";
import { IST_EINGEFROREN } from "./isteinfrieren.mjs";
import { darf, rolleBekannt, schreibumfang, SCHREIBEN_VOLL } from "./rechte.mjs";
import { faelligePersonen } from "./austritt.mjs";
import { loeschlaufSperre, loeschlaufTeilplan } from "./loeschlauf-sperre.mjs";
import { loeschfreigabePruefen } from "./betriebs-richtlinien.mjs";
export { loeschlaufGesperrt, loeschlaufKettenSperre, loeschlaufSperre, loeschlaufTeilplan } from "./loeschlauf-sperre.mjs";
export { loeschfreigabePruefen } from "./betriebs-richtlinien.mjs";

/** Zulässige Felder des Rumpfs. `kategorien` (F23, nur mit CENTRIC_LOESCHWEG_KONTROLLIERT): der Löschlauf nur für diese.
    `pilotFreigabe` (Beschlüsse #29/#30, opt-in): berechtigte Person + Bestätigung über einen zweiten Kontaktweg. */
const FELDER = new Set(["vorschau", "bestaetigt", "kategorien", "pilotFreigabe"]);
/** Kategorien, die die Leitung einzeln wählen kann: Plan-, Zeit- und Stempeldaten; Anonymisierung ausgeschiedener Personen;
    Abwesenheitsgründe samt Standort-Ergebnissen. Alles weitere hängt an seinem Regelstatus (loeschregeln.mjs). */
export const WAHL_KATEGORIEN = Object.freeze(["plan", "stamm", "grund"]);
const KENNUNG = /^[0-9a-f]{32}$/;

/** Wer den Löschlauf auslösen darf: nur die Leitung (auch als Demozugang mit ausdrücklicher Rolle), mit org.edit und
    Vollschreibrecht. Die Altrolle „kunde" nicht (Review PR #346, M2: unumkehrbar, Altrolle wird abgelöst; ihr bleibt
    der unveränderte Weg über das Speichern). */
export function loeschlaufRecht(s) {
  if (!s || s.nurSicherung) return false;
  const rolle = s.rolle;
  if (rolle !== "leitung" || !rolleBekannt(rolle)) return false;
  return schreibumfang(rolle) === SCHREIBEN_VOLL && darf(rolle, "org.edit");
}

/**
 * W248b: Dieselbe Entfernung auf dem Speicherweg (Einzelanonymisierung der Leitung, Löschlauf der Kundenrolle). Wer nach
 * Frist fällig ist, rechnet allein der Server am GESPEICHERTEN Betrieb — die Übermittlung (Austritt, Fristen, `anonym`)
 * zählt nicht. Den Schnitt mit „im neuen Stand anonym und ohne Nummer“ bildet personalnummer.mjs. Ungültige Fristen oder
 * eine andere Rolle: null, die Liste bleibt.
 * @param {any} gespeichert  eigener Betrieb, gespeicherter Stand
 * @param {any} s  Sitzung  @param {string} heute  JJJJ-MM-TT (Berlin)
 * @returns {null | { mandantId: any, personen: Set<string> }}
 */
export function speicherwegAnonym(gespeichert, s, heute) {
  if (!s || s.nurSicherung || (s.rolle !== "leitung" && s.rolle !== "kunde")) return null;
  if (!gespeichert || !Array.isArray(gespeichert.personen) || aufbewahrungFehler(gespeichert.aufbewahrung)) return null;
  if (Object.hasOwn(gespeichert, "loeschsperren") && gespeichert.loeschsperren !== undefined && !Array.isArray(gespeichert.loeschsperren)) return null;
  if (aufbewahrungSperrenCodes(gespeichert, heute).has("stamm")) return null;
  /* Nur die Personen: Dieser Weg läuft bei jedem Speichern, die volle vorschau() hielte dafür die Ereignisschleife auf. */
  const faellig = zurAnonymisierungFaellig(gespeichert, heute).filter((p) => !imAbschlussGesperrt(gespeichert, p));
  return faellig.length ? { mandantId: gespeichert.id, personen: new Set(faellig.map((p) => String(p.id))) } : null;
}

/**
 * F23 (b/c): Die Löschsperre im abgeschlossenen Monat. Stehen die Personalangaben `nm` der Person im eingefrorenen Ist
 * eines abgeschlossenen Monats und änderte die Anonymisierung sie, weist die Schreibkette den Löschlauf ab
 * (MONAT_ABGESCHLOSSEN, alles oder nichts) bzw. hält die Teilausführung die Kategorie `stamm` zurück
 * (loeschlauf-sperre.mjs, loeschlaufTeilplan). Dann entfernt auch der Speicherweg nichts unwiderruflich; die Liste bleibt
 * bis zu einem Lauf, der die Person tatsächlich anonymisiert. Nur Nachschlagen am Monatsschlüssel „Person|JJJJ-MM“
 * (dort steht `nm`, isteinfrieren.mjs), kein Durchlauf über die Plandaten. Im Zweifel gesperrt (sichere Richtung): Ein
 * Eintrag jenseits der Plandatenfrist, den der Lauf ganz löschte, sperrt hier mit.
 * @param {any} m  eigener Betrieb, gespeicherter Stand  @param {any} p  fällige Person
 */
function imAbschlussGesperrt(m, p) {
  const ist = m[IST_EINGEFROREN];
  if (!ist || typeof ist !== "object" || Array.isArray(ist)) return false;
  const a = anonymisiere(p);
  const anonymNm = stabil([a.personalnummer || a.id, a.nachname ?? null, a.vorname ?? null]);
  return abgeschlosseneMonate(m).some((monat) => {
    const e = ist[`${p.id}|${monat}`];
    return !!e && typeof e === "object" && Array.isArray(e.nm) && stabil(e.nm) !== anonymNm;
  });
}

/**
 * Formprüfung des Rumpfs: genau eines von `vorschau: true` und `bestaetigt: <32 hex>`.
 * @returns {null | { grund: string }}
 */
export function loeschlaufFormFehler(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return { grund: "Der Auftrag fehlt." };
  /* Ohne den Schlüssel selbst: Der Grund steht im Protokoll, Freitext des Absenders gehört dort nicht hin (N3). */
  for (const k of Object.keys(r)) if (!FELDER.has(k)) return { grund: "Der Auftrag enthält eine unbekannte Angabe." };
  const v = Object.prototype.hasOwnProperty.call(r, "vorschau");
  const b = Object.prototype.hasOwnProperty.call(r, "bestaetigt");
  if (v === b) return { grund: "Entweder eine Vorschau oder eine bestätigte Ausführung." };
  if (v && r.vorschau !== true) return { grund: "vorschau muss true sein." };
  if (b && (typeof r.bestaetigt !== "string" || !KENNUNG.test(r.bestaetigt)))
    return { grund: "Die Bestätigung passt nicht zu einer Vorschau." };
  if (Object.prototype.hasOwnProperty.call(r, "kategorien")) {
    const k = r.kategorien;
    if (!Array.isArray(k) || !k.length || new Set(k).size !== k.length || !k.every((c) => WAHL_KATEGORIEN.includes(c)))
      return { grund: "Die Auswahl der Kategorien ist ungültig." };
  }
  if (Object.prototype.hasOwnProperty.call(r, "pilotFreigabe")) {
    const pf = r.pilotFreigabe;
    if (!pf || typeof pf !== "object" || Array.isArray(pf))
      return { grund: "Die Angabe zur Löschfreigabe ist ungültig." };
  }
  return null;
}

/**
 * Ändert der Lauf nach der Schreibkette am eigenen Betrieb etwas außer dem eigenen Protokolleintrag? (Review PR #346,
 * M1.) Die Vorschau zählt mit derselben Rechnung wie die Oberfläche auch, was das Speichern nie löscht (eingefrorenes
 * Ist jenseits der Frist, Serverfeld). Ohne diese Prüfung schriebe jede weitere Bestätigung einen Protokolleintrag
 * „… gelöscht" ohne Löschung und verdrängte ältere Einträge. Verglichen wird der eigene Betrieb im Ergebnis der Kette
 * gegen den gespeicherten Betrieb in derselben Angleichung (personenAngleichen/uebergabenAngleichen), ohne `protokoll`.
 * @param {any} vorher  eigener Betrieb, gespeichert und angeglichen
 * @param {any} nachher eigener Betrieb nach der Kette
 */
export function ohneWirkung(vorher, nachher) {
  if (!vorher || !nachher) return false;
  /* Ohne den eigenen Protokolleintrag und ohne `aufbewahrung.zuletztGeraeumt`: raeumen setzt das Datum bei jedem Lauf
     auf heute — am nächsten Tag sähe ein Lauf ohne Löschung sonst „mit Wirkung" aus (Delta-Review #346, A1). Bei
     ohneWirkung wird ohnehin nichts geschrieben, das Datum also auch nicht fortgeschrieben. */
  const ohne = (m) => {
    const rest = { ...m };
    delete rest.protokoll;
    if (rest.aufbewahrung && typeof rest.aufbewahrung === "object" && !Array.isArray(rest.aufbewahrung)) {
      const a = { ...rest.aufbewahrung };
      delete a.zuletztGeraeumt;
      delete a.zuletztGesperrt;                                   // F23 (d): Vermerk der Sperrmenge, keine Löschung
      rest.aufbewahrung = a;
    }
    return rest;
  };
  return stabil(ohne(vorher)) === stabil(ohne(nachher));
}

/** Stabiles JSON (sortierte Schlüssel) für die Kennung. */
function stabil(x) {
  if (x === undefined || x === null || typeof x !== "object") return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map(stabil).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
}

/** Zahlen der Vorschau ohne Personenangaben (Antwort und Kennung). Generisch: jede Zahl, die die Vorschau
    (aufbewahrung.mjs) liefert, ohne einzelne Felder des Betriebs hier zu benennen oder zu lesen — dieser Weg reicht
    den Betrieb nur so durch, wie die Oberfläche ihn beim Speichern schickt (Gate rb2-krankmeldung). */
export function planZahlen(plan) {
  const zahlen = {};
  for (const [k, v] of Object.entries(plan)) if (typeof v === "number") zahlen[k] = v;
  return {
    ...zahlen, personen: plan.personen.length, plandaten: { ...plan.plandaten },
    stichtage: { plan: plan.stichtage.plan, stamm: plan.stichtage.stamm, grund: plan.stichtage.grund, standort: plan.stichtage.standort },
  };
}

/** Kennung einer Vorschau: Tag, Betrieb, betroffene Personen und alle Zahlen. Ohne Stand — ein Stempel von heute
    macht eine Vorschau nicht ungültig, ein neu fällig gewordener Eintrag schon. */
export function vorschauKennung(heute, mandantId, plan, gesperrt = []) {
  /* F23 (c): Die Sperrmenge einer Teilausführung gehört zur Kennung — ändert sie sich, ist die Vorschau veraltet. Ohne
     Sperre unverändert (bitgleiche Kennung wie bisher). */
  const inhalt = { heute, mandantId, personen: plan.personen.map((p) => String(p && p.id)).sort(), zahlen: planZahlen(plan),
    ...(gesperrt.length ? { gesperrt: [...gesperrt].sort() } : {}) };
  return createHash("sha256").update(stabil(inhalt)).digest("hex").slice(0, 32);
}


/**
 * Der Löschlauf auf der Sicht der Rolle — dieselbe Rechnung und derselbe Rumpf wie die Oberfläche
 * (src/app/aktionen/ausgaben.js, `loeschlauf`, mit mUpd aus src/App.jsx).
 *
 * @param {any} sicht  bestandFuerAntwort(personenAngleichen(gespeichert), s) — was GET dieser Sitzung liefert
 * @param {string} mandantId  Kennung des eigenen Betriebs (aus der Sitzung)
 * @param {string} heute  JJJJ-MM-TT (Berlin)
 * @param {{ vorschau?: true, bestaetigt?: string, kategorien?: string[] }} auftrag
 * @param {{ roh?: any, eigen?: (pid: string) => boolean, entscheidend?: ((pid: string) => boolean) | null,
 *   entscheidetAlt?: boolean }} [kette]  W151: gespeicherter Betrieb und Sitzungsangaben für die übrigen Absagen
 *   der Schreibkette (loeschlaufKettenSperre); ohne roh nur die Stempelprüfung (W149).
 * @param {{ teilweise?: boolean, pilotRichtlinie?: { profil: any, antrag: any }, regeln?: Record<string, any> }} [o]  F23 (c), W179: Teilausführung (CENTRIC_LOESCHWEG_KONTROLLIERT, vom Aufrufer
 *   gelesen). Gesperrte Kategorien werden zurückgehalten und gemeldet (`gesperrt`), das Übrige gelöscht. Vorschau und
 *   Ausführung brauchen dieselbe `kette`. Nicht zuordenbare Absagen: wie ohne Teilausführung.
 *   Mit `auftrag.kategorien` (nur bei Teilausführung) läuft nur die Auswahl; die übrigen Kategorien kommen von vornherein in
 *   die Sperrmenge (auch im Löschbuch `ohne`, damit das Nachspielen nach einer Wiederherstellung nicht mehr löscht).
 *   Mit `o.pilotRichtlinie` (Beschlüsse #29/#30, opt-in) prüft die Ausführung fail-closed eine ausdrücklich
 *   löschberechtigte Person plus Bestätigung über einen zweiten Kontaktweg.
 * @returns {{ fehlt: true }
 *   | { ungueltig: string }
 *   | { richtlinieAbgewiesen: string[], code: string }
 *   | { nichts: true, bericht: string, zahlen: object, kennung: string }
 *   | { vorschau: true, bericht: string, zahlen: object, kennung: string, warnung: string|null, personen?: { name: string, austritt: string }[] }
 *   | { veraltet: true, kennung: string, bericht: string, zahlen: object }
 *   | { virtuell: any, bericht: string, zahlen: object, kennung: string, anonymisiert: string[], gewaehlt?: string[], sperrmenge?: string[] }}
 */
export function loeschlaufVorbereiten(sicht, mandantId, heute, auftrag, kette = {}, o = {}) {
  const mandanten = sicht && Array.isArray(sicht.mandanten) ? sicht.mandanten : [];
  const i = mandanten.findIndex((x) => x && typeof x === "object" && x.id === mandantId);
  if (i < 0 || !Array.isArray(mandanten[i].personen)) return { fehlt: true };
  if (o && o.pilotRichtlinie && auftrag && auftrag.vorschau !== true) {
    const fr = loeschfreigabePruefen(o.pilotRichtlinie.profil, o.pilotRichtlinie.antrag);
    if (!fr.ok) return { richtlinieAbgewiesen: [...fr.fehler], code: fr.code || "RICHTLINIE_ABGEWIESEN" };
    if (fr.mandantId !== mandantId) {
      return { richtlinieAbgewiesen: ["Kontaktprofil passt nicht zu diesem Betrieb."], code: "MANDANT_ABWEICHUNG" };
    }
  }
  const m = mandanten[i];
  /* Ungültige Fristen oder Sperren: nichts löschen, nie mit einem Ersatzwert (wie der Datenschutzlauf, Review WP-26 H1). */
  const ungueltig = aufbewahrungFehler(m.aufbewahrung);
  if (ungueltig) return { ungueltig };
  if (Object.hasOwn(m, "loeschsperren") && m.loeschsperren !== undefined && !Array.isArray(m.loeschsperren)) {
    return { ungueltig: "Aufbewahrung: loeschsperren muss eine Liste sein." };
  }
  /* S-8 (L-05) & S-9: Vorläufige Regeln und aktive Löschsperren (Top-Level & verschachtelt) löschen auch über POST /api/loeschlauf nichts. */
  const aktiveRegeln = o && o.regeln && typeof o.regeln === "object" ? o.regeln : LOESCHREGELN;
  const basisSperren = new Set([...gesperrteArten(aktiveRegeln, heute), ...aufbewahrungSperrenCodes(m, heute)]);
  const plan0 = vorschau(m, heute, { gesperrt: basisSperren });
  if (o.teilweise === true && plan0.gesamt > 0) {
    const wahl = Array.isArray(auftrag.kategorien) ? auftrag.kategorien : null;
    const abgewaehlt = new Set(wahl ? WAHL_KATEGORIEN.filter((c) => !wahl.includes(c)) : []);
    const tp = loeschlaufTeilplan(m, heute, kette, new Set([...basisSperren, ...abgewaehlt]));
    if (!("nichtZuordenbar" in tp) && (tp.liste.length || abgewaehlt.size)) {
      return teilweiseVorbereiten(sicht, mandanten, i, m, mandantId, heute, auftrag, tp, abgewaehlt, basisSperren);
    }
    /* Eine Auswahl, die sich nicht sicher umsetzen lässt (nicht zuordenbare Absage der Schreibkette): nichts unbemerkt ausweiten. */
    if (abgewaehlt.size) {
      const kennungAuswahl = vorschauKennung(heute, mandantId, plan0, ["auswahl"]);
      const berichtAuswahl = "Die gewählten Kategorien lassen sich nicht sicher einzeln ausführen. Es wird nichts gelöscht.";
      const zahlenAuswahl = { ...planZahlen(plan0), gesperrt: 1 };
      if (auftrag.vorschau === true) {
        return { vorschau: true, bericht: berichtAuswahl, zahlen: zahlenAuswahl, kennung: kennungAuswahl,
          warnung: "Gesperrt: Die Auswahl ist nicht ausführbar. Bitte den Betreiber verständigen; bis dahin bleibt alles unverändert." };
      }
      if (auftrag.bestaetigt !== kennungAuswahl) {
        return { veraltet: true, bericht: berichtAuswahl, zahlen: zahlenAuswahl, kennung: kennungAuswahl };
      }
      const { mandant, bericht: ausgefuehrt } = raeumen(m, heute, {
        gesperrt: new Set([...basisSperren, ...abgewaehlt]),
        sperrVermerk: true,
        vermerkAus: abgewaehlt,
      });
      const gewaehlt = WAHL_KATEGORIEN.filter((c) => !abgewaehlt.has(c));
      const eintrag = { id: `l${randomBytes(6).toString("hex")}`, zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
        text: `Löschlauf: ${berichtstext(ausgefuehrt)} Nur gewählt: ${gewaehlt.join(", ")}.` };
      const neu = { ...mandant, protokoll: [eintrag, ...(Array.isArray(mandant.protokoll) ? mandant.protokoll : [])].slice(0, 200) };
      return { virtuell: { ...sicht, mandanten: mandanten.map((x, j) => (j === i ? neu : x)) },
        bericht: berichtstext(ausgefuehrt), zahlen: planZahlen(ausgefuehrt), kennung: kennungAuswahl, gewaehlt,
        anonymisiert: ausgefuehrt.personen.map((p) => String(p.id)), sperrmenge: [...abgewaehlt].sort() };
    }
  }
  const plan = plan0;
  const bericht = berichtstext(plan);
  const zahlen = planZahlen(plan);
  const kennung = vorschauKennung(heute, mandantId, plan);
  if (plan.gesamt === 0) return { nichts: true, bericht, zahlen, kennung };
  if (auftrag.vorschau === true) {
    /* W149: Die Vorschau zeigt, was die Bestätigung tatsächlich tut. Würde die Schreibkette den Rumpf abweisen
       (Stempelprüfung), sagt sie das und nennt das Gesperrte. Kennung und Bestätigung bleiben unverändert. */
    /* W151: wie in der Ausführung — Stempelprüfung, dann eigene Ist-Zeit, entscheidende Person, abgeschlossener Monat. */
    const sp = loeschlaufSperre(m, raeumen(m, heute, { gesperrt: basisSperren }).mandant, heute, plan, berichtstext(plan, { faellig: true }), kette);
    if (sp) return { vorschau: true, bericht: sp.bericht, zahlen: { ...zahlen, gesperrt: sp.gesperrt }, kennung,
      warnung: [sp.warnung, plan.warnung].filter(Boolean).join("\n\n") };
    return { vorschau: true, bericht, zahlen, kennung, warnung: plan.warnung || null, personen: faelligePersonen(plan.personen) };
  }
  if (auftrag.bestaetigt !== kennung) return { veraltet: true, bericht, zahlen, kennung };
  /* Wie die Oberfläche: raeumen auf den eigenen Betrieb der Sicht, dann der Eintrag im Betriebsprotokoll (mUpd:
     vorn anhängen, höchstens 200 Einträge, Text „Löschlauf: <Bericht der Vorschau>"). */
  const { mandant } = raeumen(m, heute, { gesperrt: basisSperren });
  const eintrag = { id: `l${randomBytes(6).toString("hex")}`, zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), text: `Löschlauf: ${bericht}` };
  const neu = { ...mandant, protokoll: [eintrag, ...(Array.isArray(mandant.protokoll) ? mandant.protokoll : [])].slice(0, 200) };
  const virtuell = { ...sicht, mandanten: mandanten.map((x, j) => (j === i ? neu : x)) };
  /* W248: Wen DIESER Lauf anonymisiert — aus der Rechnung des Servers, nie aus dem Auftrag. */
  return { virtuell, bericht, zahlen, kennung, anonymisiert: plan.personen.map((p) => String(p.id)) };
}

/** F23 (c): Text der zurückgehaltenen Kategorien für Bericht und Protokoll (ohne Schlüssel, ohne Werte). */
export function gesperrtText(liste) {
  return liste.map((g) => `${g.grund} Zurückgehalten (${g.code}).`).join(" ");
}

/** F23 (c): Vorschau und Rumpf der Teilausführung — wie loeschlaufVorbereiten, mit der Sperrmenge des Teilplans.
    Zusätzlich `gesperrt` (Liste) und bei der Ausführung `sperrmenge`. @returns {any} */
function teilweiseVorbereiten(sicht, mandanten, i, m, mandantId, heute, auftrag, tp, abgewaehlt = new Set(), basisSperren = new Set()) {
  /* F23 (a), W183: Standort-Ergebnisse hält die Kette zurück (Stempel-Unveränderlichkeit); sie löscht danach der eigene
     Schritt des Servers (standortLoeschen, daten.mjs) — gemeldet als gelöscht, nicht als zurückgehalten, und nicht in der
     Sperrmenge (das Nachspielen löscht sie dann ebenso). Die Kette rechnet weiter mit tp.gesperrt. */
  const standortSchritt = tp.gesperrt.has("standort");
  const gesperrtVorschau = new Set([...tp.gesperrt].filter((c) => c !== "standort"));
  const gesperrtRest = new Set([...gesperrtVorschau].filter((c) => !basisSperren.has(c) || abgewaehlt.has(c)));
  const plan = vorschau(m, heute, { gesperrt: gesperrtVorschau });
  const liste = tp.liste.filter((g) => g.kategorie !== "standort")
    .map((g) => ({ kategorie: g.kategorie, code: g.code, anzahl: g.anzahl, monate: g.monate, grund: g.grund }));
  const bericht = berichtstext(plan);
  const zahlen = { ...planZahlen(plan), ...(liste.length ? { zurueckgehalten: liste.length } : {}) };
  const kennung = vorschauKennung(heute, mandantId, plan, [...gesperrtRest]);
  /* Nur Standort: keine Meldung „zurückgehalten“ (Antwort und Protokoll wie ohne Sperre). */
  const gl = liste.length ? { gesperrt: liste } : {};
  const gewaehlt = abgewaehlt.size ? WAHL_KATEGORIEN.filter((c) => !abgewaehlt.has(c)) : null;
  const gw = gewaehlt ? { gewaehlt } : {};
  const warnung = liste.length ? `Teilweise ausführbar. ${gesperrtText(liste)} Das Übrige wird gelöscht.` : null;
  if (plan.gesamt === 0) return { nichts: true, bericht, zahlen, kennung, ...gl, ...gw, ...(warnung ? { warnung } : {}) };
  if (auftrag.vorschau === true)
    return { vorschau: true, bericht, zahlen, kennung, ...gl, ...gw, warnung: [warnung, plan.warnung].filter(Boolean).join("\n\n") || null,
      personen: faelligePersonen(plan.personen) };
  if (auftrag.bestaetigt !== kennung) return { veraltet: true, bericht, zahlen, kennung };
  /* F23 (d): Sperrmenge vermerken, damit das Löschbuch sie übernimmt (Nachspielen nach Wiederherstellung). */
  const { mandant, bericht: ausgefuehrt } = raeumen(m, heute, { gesperrt: tp.gesperrt, sperrVermerk: true, vermerkAus: gesperrtRest });
  const text = `Löschlauf: ${bericht}${gewaehlt ? ` Nur gewählt: ${gewaehlt.join(", ")}.` : ""}${liste.length ? ` ${gesperrtText(liste)}` : ""}`;
  const eintrag = { id: `l${randomBytes(6).toString("hex")}`, zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), text };
  const neu = { ...mandant, protokoll: [eintrag, ...(Array.isArray(mandant.protokoll) ? mandant.protokoll : [])].slice(0, 200) };
  const virtuell = { ...sicht, mandanten: mandanten.map((x, j) => (j === i ? neu : x)) };
  return { virtuell, bericht, zahlen, kennung, ...gl, ...gw, anonymisiert: ausgefuehrt.personen.map((p) => String(p.id)), sperrmenge: [...gesperrtRest].sort(), ...(standortSchritt ? { standortSchritt: true } : {}) };
}

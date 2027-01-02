/* ==========================================================================
   URLAUBSKONTO — Schreibweg, Rechte und Sicht (Betreiberauftrag 13.12.2026, 13 Uhr)

   POST /api/urlaubskonto { aktion, personId?, ereignis?, einstellung? } — einziger Weg, der m.urlaubskonten und
   m.einstellungen.urlaubsfristen ändert; das allgemeine Speichern übernimmt beides immer aus dem gespeicherten Stand
   (urlaubskontenAusGespeichert, bei Fristenführung auch p.urlaubsuebertrag). Rechnung in urlaubsfristen.mjs.

   Rechte (serverseitig, je Ereignistyp):
   - einstellung, aufteilung, uebernahme, korrektur, uebertragungsgrund, arbeitsunfaehigkeit, pruefvermerk, storno:
     org.edit (Leitung, Kundenrolle);
   - hinweis, kenntnisnahme mit Papier/Zugangsnachweis, jahreswechsel: staff.edit (zusätzlich Planung);
   - kenntnisnahme über die App: nur die beschäftigte Person selbst, nur für einen Hinweis in ihrem eigenen Konto;
   - verfall: nur die Leitung (org.edit), seit 17.12.2026 freigegeben (VERFALL_FESTSTELLUNG_AN = true; Betreiberfreigabe zur Aktivierung vom
     17.12.2026) und nur, wenn `verfallPruefen` ihn zulässt: Frist abgelaufen, Hinweis mit Kenntnisnahme dokumentiert, keine offenen Prüfpunkte,
     höchstens die abgedeckten Tage; sonst 409 und der Anspruch bleibt. Ein festgestellter Verfall ist stornierbar (Storno mit Grund).
   Ereignisse werden nur angehängt; id, am (Serverzeit) und von (Sitzung) setzt der Server. Nichts wird gelöscht, eine
   Aufhebung ist ein Storno mit Grund. Korrekturen und Gutschriften wirken ab ihrem Zeitpunkt (nie in abgeschlossene
   Abrechnungsmonate hinein).

   Sicht: Leitung und Kundenrolle alles; Planung bei Fristenführung für jede andere Person einheitlich nur den neutralen
   Vermerk „Urlaubskonto liegt bei der Leitung“ (keine Einträge, keine Zahlen), dazu das eigene Konto; Beschäftigte und Schichtverantwortung nur das eigene Konto; Betriebsrat nichts. Konten anonymisierter
   Personen entfallen, Freitexte mit der Frist der Gründe (urlaubsfristen.mjs, urlaubskontenBereinigen).
   Rein: keine Ablage, kein Netz.
   ========================================================================== */
import { randomBytes } from "node:crypto";
import { KONTEN_FELD, EINSTELLUNG_FELD, EREIGNIS_FORMEN, STORNIERBAR, einstellungFehler, einstellungVon, wirksameEreignisse, TILGUNG_STANDARD, verfallPruefen, tagVon } from "./urlaubsfristen.mjs";
import { inLuecke } from "./beschaeftigung.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { monatAbgeschlossen } from "./monatsabschluss-stand.mjs";
import { resturlaubModus } from "./resturlaub-hinweise.mjs";

/** Festgestellter Verfall: seit 17.12.2026 freigegeben (Betreiberfreigabe zur Aktivierung vom 17.12.2026; vorher Betreiberauftrag 13.12.: aus).
    Nur die Leitung und nur nach `verfallPruefen` (siehe urlaubskontoAktion); ein festgestellter Verfall bleibt über ein Storno aufhebbar. */
export const VERFALL_FESTSTELLUNG_AN = true;
export const URLAUBSKONTO_AKTIONEN = Object.freeze(["einstellung", "ereignis", "jahreswechsel"]);
export const URLAUBSKONTO_RUMPF = Object.freeze(["aktion", "personId", "ereignis", "einstellung", "jahr"]);
const NUR_LEITUNG = Object.freeze(["aufteilung", "uebernahme", "korrektur", "uebertragungsgrund", "arbeitsunfaehigkeit", "pruefvermerk", "storno", "verfall", "halbtag"]);
const PLANUNG = Object.freeze(["hinweis", "kenntnisnahme"]);
/** Fachliche Felder je Typ (alles andere aus dem Rumpf wird verworfen). */
const FELDER = Object.freeze({
  aufteilung: ["jahr", "tage"], uebernahme: ["jahr", "art", "tage", "grund"], korrektur: ["jahr", "art", "tage", "grund"],
  hinweis: ["posten", "aufforderung", "belehrung", "kanal", "text"], kenntnisnahme: ["hinweisId", "weg", "nachweis", "datum"],
  uebertragungsgrund: ["jahr", "grund", "art", "text"], arbeitsunfaehigkeit: ["vonTag", "bisTag", "nachweis", "langandauernd"],
  pruefvermerk: ["jahr", "art", "text"], halbtag: ["datum"], verfall: ["jahr", "art", "fristEnde", "tage", "begruendung"], storno: ["bezug", "grund"],
});
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const leitung = (darf) => darf("org.edit");

/** Führt der gespeicherte Betrieb Fristen, ist p.urlaubsuebertrag der Anfangsbestand der Rechnung: er bleibt wie
    gespeichert (Änderungen nur als Übernahme oder Korrektur). Neu übermittelte Personen beginnen ohne — außer bei einer
    Wiederherstellung (`neueBehalten`). Ohne Fristenführung unverändert. */
function anfangsbestandAusGespeichert(altM, neuM, neueBehalten) {
  if (!einstellungVon(altM) || !Array.isArray(neuM.personen)) return neuM;
  const alt = new Map((Array.isArray(altM.personen) ? altM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  let geaendert = false;
  const personen = neuM.personen.map((p) => {
    if (!istObjekt(p)) return p;
    const a = alt.get(String(p.id));
    if (!a) {
      if (neueBehalten || !p.urlaubsuebertrag) return p;
      geaendert = true;
      return { ...p, urlaubsuebertrag: 0 };
    }
    if (a.urlaubsuebertrag === p.urlaubsuebertrag) return p;
    geaendert = true;
    const q = { ...p, urlaubsuebertrag: a.urlaubsuebertrag };
    if (a.urlaubsuebertrag === undefined) delete q.urlaubsuebertrag;
    return q;
  });
  return geaendert ? { ...neuM, personen } : neuM;
}

/** Allgemeines Speichern: Konten, Fristeinstellung und (bei Fristenführung) Anfangsbestand aus dem gespeicherten Stand. */
export function urlaubskontenAusGespeichert(altM, neuM, { neueBehalten = false } = {}) {
  if (!istObjekt(neuM)) return neuM;
  /* Nur anfassen, was abweicht: ein unveränderter Betrieb bleibt dieselbe Referenz. */
  let aus = neuM;
  const altK = istObjekt(altM) && KONTEN_FELD in altM ? altM[KONTEN_FELD] : undefined;
  if (altK !== neuM[KONTEN_FELD] || (altK === undefined && KONTEN_FELD in neuM)) {
    aus = { ...neuM };
    if (altK !== undefined) aus[KONTEN_FELD] = altK; else delete aus[KONTEN_FELD];
  }
  if (istObjekt(aus.einstellungen)) {
    const altE = istObjekt(altM) && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
    const altW = EINSTELLUNG_FELD in altE ? altE[EINSTELLUNG_FELD] : undefined;
    if (altW !== aus.einstellungen[EINSTELLUNG_FELD] || (altW === undefined && EINSTELLUNG_FELD in aus.einstellungen)) {
      const e = { ...aus.einstellungen };
      if (altW !== undefined) e[EINSTELLUNG_FELD] = altW; else delete e[EINSTELLUNG_FELD];
      aus = { ...aus, einstellungen: e };
    }
  }
  return anfangsbestandAusGespeichert(altM, aus, neueBehalten);
}

/** Vermerk statt Konto in der Sicht der Planung (Betreiberentscheidung 13.12. 9B: keine indirekten Rückschlüsse). */
export const BEI_LEITUNG = Object.freeze({ beiLeitung: true });
/** Sicht der Planung bei Fristenführung: einheitlich für jede Person außer der eigenen nur der Vermerk BEI_LEITUNG —
    unabhängig davon, ob und was in ihrem Konto steht. Ohne Fristenführung unverändert. Leitung/Kundenrolle alles.
    `sicht` ist der schon beschnittene Betrieb; Rückgabe ist derselbe Betrieb mit den Konten dieser Rolle. */
export function urlaubskontenSichtVoll(sicht, rolle, ich = null) {
  if (rolle === "leitung" || rolle === "kunde") return sicht;
  const w = istObjekt(sicht[KONTEN_FELD]) ? sicht[KONTEN_FELD] : {};
  const fuehrt = istObjekt(sicht.einstellungen) && istObjekt(sicht.einstellungen[EINSTELLUNG_FELD]);
  if (!fuehrt && !(KONTEN_FELD in sicht)) return sicht;
  const eigen = ich === null || ich === undefined ? null : String(ich);
  const ids = new Set([...Object.keys(w), ...(Array.isArray(sicht.personen) ? sicht.personen : []).filter(istObjekt).map((p) => String(p.id))]);
  const konten = Object.fromEntries([...ids].flatMap((pid) => (pid !== eigen ? [[pid, { ...BEI_LEITUNG }]]
    : Object.prototype.hasOwnProperty.call(w, pid) ? [[pid, w[pid]]] : [])));
  return { ...sicht, [KONTEN_FELD]: konten };
}
/** Sicht der Beschäftigten: nur das eigene Konto. */
export function urlaubskontoEigenes(w, ich) {
  if (!istObjekt(w) || ich === null || ich === undefined) return {};
  return Object.prototype.hasOwnProperty.call(w, String(ich)) ? { [String(ich)]: w[String(ich)] } : {};
}

const absage = (status, grund) => ({ status, grund });

/**
 * Eine Aktion auf dem frischen Betrieb.
 * @param {any} m  gespeicherter Betrieb
 * @param {any} rumpf
 * @param {{ personId: any, name: string|null, rolle: string }} wer
 * @param {(recht: string) => boolean} darf  Rechte der Sitzung
 * @param {{ jetzt: Date, heute: string, fristen?: (m: any, p: any, stichtag: string) => any, arbeitstag?: (m: any, p: any, d: string) => string }} umgebung
 * @returns {{ mandant: any, ereignisse: any[], zustellen?: string[] } | { status: number, grund: string }}
 */
export function urlaubskontoAktion(m, rumpf, wer, darf, { jetzt, heute, fristen, arbeitstag }) {
  const aktion = rumpf && rumpf.aktion;
  if (!URLAUBSKONTO_AKTIONEN.includes(aktion)) return absage(400, `aktion: ${URLAUBSKONTO_AKTIONEN.join(", ")}.`);
  const am = jetzt.toISOString();
  const von = { personId: wer.personId ?? null, name: wer.name || null, rolle: wer.rolle };
  const neueId = () => `uk-${randomBytes(6).toString("hex")}`;
  const konten = istObjekt(m[KONTEN_FELD]) ? m[KONTEN_FELD] : {};

  if (aktion === "einstellung") {
    if (!leitung(darf)) return absage(403, "Die Urlaubsfristen legt die Leitung fest.");
    const e = rumpf.einstellung;
    const f = einstellungFehler(e);
    if (f) return absage(422, f);
    const alt = istObjekt(m.einstellungen) && istObjekt(m.einstellungen[EINSTELLUNG_FELD]) ? m.einstellungen[EINSTELLUNG_FELD] : null;
    const belegt = Object.values(konten).some((k) => istObjekt(k) && Array.isArray(k.ereignisse) && k.ereignisse.length);
    if (alt && alt.ab !== e.ab && belegt) return absage(409, "Das erste Fristenjahr lässt sich nicht mehr ändern, sobald Konten Einträge haben.");
    /* Bezugsjahr des bisherigen Urlaubsübertrags: beim ersten Einrichten das laufende Jahr, danach unverändert (Server). */
    const altbestandJahr = alt && Number.isInteger(alt.altbestandJahr) ? alt.altbestandJahr : Number(heute.slice(0, 4));
    /* Ein erstes Fristenjahr vor dem Bezugsjahr rechnet den bisherigen Übertrag nicht an (nur Prüfpunkt): abweisen. */
    if ((!alt || alt.ab !== e.ab) && e.ab < altbestandJahr) {
      const betroffen = (Array.isArray(m.personen) ? m.personen : []).filter((p) => istObjekt(p) && p.anonym !== true
        && typeof p.urlaubsuebertrag === "number" && p.urlaubsuebertrag !== 0 && !(typeof p.austritt === "string" && p.austritt < `${e.ab}-01-01`)).length;
      if (betroffen) return absage(422, `Fristen lassen sich erst ab ${altbestandJahr} führen: Bei ${betroffen} ${betroffen === 1 ? "Person" : "Personen"} ist ein `
        + `bisheriger Urlaubsübertrag hinterlegt, der sonst nicht angerechnet würde.`);
    }
    const neu = { ab: e.ab, altbestandJahr, ...(e.tilgung ? { tilgung: e.tilgung } : {}),
      ...(e.tilgung && e.tilgung !== TILGUNG_STANDARD ? { tilgungGrundlage: e.tilgungGrundlage.trim() } : {}), ...(e.hinweisVorlaufTage ? { hinweisVorlaufTage: e.hinweisVorlaufTage } : {}),
      ...(e.regeln ? { regeln: e.regeln } : {}), ...(e.halbeTage ? { halbeTage: { grundlage: e.halbeTage.grundlage.trim() } } : {}),
      verlauf: [...(alt && Array.isArray(alt.verlauf) ? alt.verlauf : []), { am, rolle: wer.rolle, vorher: alt ? { ...alt, verlauf: undefined } : null }] };
    return { mandant: { ...m, einstellungen: { ...(istObjekt(m.einstellungen) ? m.einstellungen : {}), [EINSTELLUNG_FELD]: neu } }, ereignisse: [] };
  }

  const wirksamEinstellung = einstellungVon(m);
  if (!wirksamEinstellung) return absage(409, "Der Betrieb führt noch keine Urlaubsfristen.");
  const personen = (Array.isArray(m.personen) ? m.personen : []).filter((p) => istObjekt(p) && p.anonym !== true);

  if (aktion === "jahreswechsel") {
    if (!darf("staff.edit")) return absage(403, "Den Jahresstand halten Leitung und Planung fest.");
    const jahr = Number(heute.slice(0, 4)) - 1;
    if (rumpf.jahr !== undefined && rumpf.jahr !== jahr) return absage(422, `Festgehalten wird nur der Stand zum 31.12.${jahr}.`);
    if (typeof fristen !== "function") return absage(500, "Rechnung fehlt.");
    const neu = { ...konten };
    const angelegt = [];
    for (const p of personen) {
      const k = Object.prototype.hasOwnProperty.call(konten, p.id) && istObjekt(konten[p.id]) ? konten[p.id] : { ereignisse: [] };
      const liste = Array.isArray(k.ereignisse) ? k.ereignisse : [];
      if (wirksameEreignisse(liste).some((e) => e.typ === "jahresstand" && e.jahr === jahr)) continue;   // höchstens einmal
      const r = fristen(m, p, `${jahr}-12-31`);
      if (!r || !r.jahre[jahr]) continue;
      const standPosten = Array.isArray(r.jahre[jahr].posten) ? r.jahre[jahr].posten : r.posten;
      if (!Array.isArray(standPosten)) continue;
      const ev = { id: neueId(), typ: "jahresstand", am, von, jahr,
        posten: standPosten.map((x) => ({ jahr: x.jahr, art: x.art, rest: x.rest })), rest: r.jahre[jahr].rest };
      neu[p.id] = { ...k, ereignisse: [...liste, ev] };
      angelegt.push({ personId: p.id, ...ev });
    }
    return { mandant: { ...m, [KONTEN_FELD]: neu }, ereignisse: angelegt };
  }

  /* aktion === "ereignis" */
  const pid = rumpf.personId;
  const person = personen.find((p) => String(p.id) === String(pid));
  if (!person) return absage(404, "Diese Person gibt es im Betrieb nicht.");
  const roh = rumpf.ereignis;
  if (!istObjekt(roh) || !Object.prototype.hasOwnProperty.call(FELDER, roh.typ)) return absage(422, "Unbekannter Ereignistyp.");
  const typ = roh.typ;
  const ev = { typ };
  for (const f of FELDER[typ]) if (roh[f] !== undefined) ev[f] = roh[f];
  const eigen = wer.personId !== null && wer.personId !== undefined && String(wer.personId) === String(person.id);

  /* Rechte je Typ. */
  if (typ === "verfall" && !VERFALL_FESTSTELLUNG_AN) return absage(409, "Die Feststellung eines Verfalls ist in dieser Version nicht freigegeben. Der Anspruch bleibt erhalten.");
  if (typ === "kenntnisnahme" && ev.weg === "app") { if (!eigen) return absage(403, "Die Kenntnisnahme in der App bestätigt nur die Person selbst."); }
  else if (NUR_LEITUNG.includes(typ)) { if (!leitung(darf)) return absage(403, "Das trägt die Leitung ein."); }
  else if (PLANUNG.includes(typ)) { if (!darf("staff.edit")) return absage(403, "Das tragen Leitung und Planung ein."); }
  else return absage(403, "Keine Berechtigung.");

  const fehler = EREIGNIS_FORMEN[typ](ev);
  if (fehler) return absage(422, fehler);
  for (const f of ["grund", "text", "nachweis", "begruendung", "kanal"]) if (typeof ev[f] === "string") ev[f] = ev[f].trim();

  /* Verfall: nie ohne die Voraussetzungen der Rechnung (Frist abgelaufen, Hinweis mit Kenntnisnahme, keine Prüfpunkte, höchstens die
     abgedeckten Tage). Die Rechnung kommt vom Aufrufer; fehlt sie, wird nichts festgestellt. */
  if (typ === "verfall") {
    if (typeof fristen !== "function") return absage(500, "Rechnung fehlt.");
    const rechnung = fristen(m, person, heute);
    if (!rechnung) return absage(409, "Der Betrieb führt für diese Person keine Urlaubsfristen. Der Anspruch bleibt erhalten.");
    const nein = verfallPruefen(rechnung, /** @type {any} */ (ev), heute);
    if (nein) return absage(409, `${nein} Der Anspruch bleibt erhalten.`);
  }

  const k = Object.prototype.hasOwnProperty.call(konten, person.id) && istObjekt(konten[person.id]) ? konten[person.id] : { ereignisse: [] };
  const liste = Array.isArray(k.ereignisse) ? k.ereignisse : [];
  const wirksam = wirksameEreignisse(liste);

  if (typ === "kenntnisnahme") {
    const h = wirksam.find((x) => x.typ === "hinweis" && String(x.id) === String(ev.hinweisId));
    if (!h) return absage(404, "Diesen Hinweis gibt es in diesem Konto nicht.");
    if (ev.weg === "app") { ev.datum = heute; delete ev.nachweis; }
    else {
      if (!ev.datum) ev.datum = heute;
      const hTag = tagVon(h.am);
      if (!hTag || ev.datum > heute || ev.datum < hTag) return absage(422, "Das Datum liegt vor dem Hinweis oder in der Zukunft.");
    }
    if (ev.weg === "app" && wirksam.some((x) => x.typ === "kenntnisnahme" && x.weg === "app" && String(x.hinweisId) === String(h.id)))
      return { mandant: m, ereignisse: [] };   // schon bestätigt: nichts doppelt
  }
  if (typ === "halbtag") {
    if (!wirksamEinstellung.halbeTage) return absage(409, "Halbe Urlaubstage sind für diesen Betrieb nicht eingeschaltet.");
    if ((person.eintritt && ev.datum < person.eintritt) || (person.austritt && ev.datum > person.austritt) || inLuecke(person, ev.datum))
      return absage(422, "Das Datum liegt außerhalb der Beschäftigung.");
    if (ev.datum < `${wirksamEinstellung.ab}-01-01` || Number(ev.datum.slice(0, 4)) > Number(heute.slice(0, 4)) + 1) return absage(422, "Datum ab dem ersten Fristenjahr bis Ende des Folgejahres.");
    if (monatAbgeschlossen(m, ev.datum)) return absage(409, `Der Monat ${ev.datum.slice(0, 7)} ist abgeschlossen. Ein halber Urlaubstag lässt sich dort nicht mehr eintragen.`);
    if (typeof fristen !== "function" || typeof arbeitstag !== "function") return absage(500, "Rechnung fehlt.");
    /* Nur an einem Tag, an dem sonst gearbeitet würde; nicht bestimmbar: Hinweis statt Abzug. */
    const lage = arbeitstag(m, person, ev.datum);
    if (lage === "frei") return absage(422, "Kein halber Tag möglich: An diesem Tag ist kein Dienst vorgesehen (auch Sonn- und Feiertage ohne Dienst) oder eine Abwesenheit eingetragen. Nichts wurde abgezogen.");
    if (lage !== "arbeit") return absage(422, "Ob an diesem Tag gearbeitet würde, ist nicht eindeutig. Bitte zuerst den Dienst im Plan oder die Arbeitszeitverteilung eintragen und dann erneut erfassen. Nichts wurde abgezogen.");
  }
  if (typ === "uebernahme" && wirksam.some((x) => x.typ === "uebernahme" && x.jahr === ev.jahr && x.art === ev.art))
    return absage(409, "Für dieses Anspruchsjahr und diese Art ist schon ein Bestand übernommen (doppelte Gutschrift). Zuerst stornieren.");
  if (typ === "storno") {
    const ziel = liste.find((x) => istObjekt(x) && String(x.id) === String(ev.bezug));
    if (!ziel) return absage(404, "Diesen Eintrag gibt es nicht.");
    if (!STORNIERBAR.includes(ziel.typ)) return absage(422, "Hinweise, Kenntnisnahmen und Jahresstände bleiben als Nachweis stehen.");
    if (!wirksam.includes(ziel)) return absage(409, "Der Eintrag ist schon aufgehoben.");
  }
  if (typ === "hinweis") ev.posten = ev.posten.map((x) => ({ jahr: x.jahr, art: x.art || null, tage: x.tage, fristEnde: x.fristEnde }));
  if (typ === "aufteilung") ev.tage = Object.fromEntries(Object.entries(ev.tage));

  const fertig = /** @type {any} */ ({ id: neueId(), ...ev, am, von });
  const mandant = { ...m, [KONTEN_FELD]: { ...konten, [person.id]: { ...k, ereignisse: [...liste, fertig] } } };
  if (typ === "halbtag") {
    /* Nur annehmen, wenn er und alle bisher angerechneten halben Tage aus dem Mehrurlaub gedeckt sind. */
    const ungedeckt = (x) => (fristen(x, person, `${ev.datum.slice(0, 4)}-12-31`)?.halbUngedeckt || []).length;
    if (ungedeckt(mandant) > ungedeckt(m)) return absage(422, "Kein halber Tag möglich: Dafür muss ein halber Tag tariflicher oder vertraglicher Mehrurlaub offen sein und darf an dem Tag kein Urlaub stehen.");
  }
  /* Ein Hinweis nutzt den bestehenden Mitteilungsweg an genau diese Person — kein Nachweis, die Kenntnisnahme bleibt ein
     eigener Schritt. Bei ausgeschalteten Resturlaub-Hinweisen (E-14) entsteht keine Mitteilung. */
  if (typ !== "hinweis" || resturlaubModus(m) === "aus") return { mandant, ereignisse: [fertig] };
  const nachrichtId = `n-urlaub-${fertig.id}`;
  fertig.nachrichtId = nachrichtId;
  const n = { ...servermitteilung({ id: nachrichtId, personId: String(person.id), art: "urlaubVerfaellt", titel: "Hinweis zum Resturlaub",
    text: "Zu deinem Urlaubskonto liegt ein Hinweis vor. Bitte lies ihn unter „Mein Resturlaub“ und bestätige ihn dort.",
    ziel: "meine", quelle: { art: "urlaubshinweis", hinweis: fertig.id } }), hinweisJahr: heute.slice(0, 4) };
  return { mandant: { ...mandant, nachrichten: [n, ...(Array.isArray(m.nachrichten) ? m.nachrichten : [])],
    personen: m.personen.map((p) => (p === person ? { ...p, urlaubshinweis: heute } : p)) }, ereignisse: [fertig], zustellen: [nachrichtId] };
}

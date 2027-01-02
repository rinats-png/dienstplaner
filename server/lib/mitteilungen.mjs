/* ==========================================================================
   MITTEILUNGEN — was in `nachrichten` stehen darf (Commit 4)

   Bis Oktober 2026 baute die Oberfläche jede Mitteilung selbst: Empfänger,
   Titel, Text, Zustellwege samt E-Mail-Adresse und vollständiger
   Push-Anmeldung — und stellte sie danach aus dem Browser zu. Der Server
   prüfte nur grob, wer was anlegen darf. Folgen: Beschäftigte konnten
   „Tauschangebote" mit freiem Text an beliebige Personen schicken, ein
   Notruf der Beschäftigten löste weder Mail noch Push aus, und den
   Zustellstatus setzte der Client.

   Jetzt gilt:
   - Notruf- und Tauschmitteilungen entstehen nur hier, auf dem Server, aus
     dem fachlichen Vorgang — einem neuen eigenen Notruf, einer neuen
     eigenen Meldung auf ein offenes Tauschgesuch. Was der Client dafür
     mitschickt, wird verworfen.
   - Andere Mitteilungen legen weiterhin die Rollen an, die den Vorgang
     auslösen (Planung, Leitung, Schichtverantwortung im Bereich) — mit
     Titel höchstens TITEL_MAX und Text höchstens TEXT_MAX Zeichen.
   - Zustellwege (`wege`) und Zustellstatus (`zugestellt`) schreibt kein
     Client. Der Status liegt je Mitteilung und Kanal in der Ablage
     (versand.mjs), nicht im Bestand.
   - An der Person wird höchstens ein Merker `pushSchluessel: true`
     geschrieben, nie die Push-Anmeldung selbst; die steht im Push-Register
     (versand.mjs). Ältere gespeicherte Anmeldungen bleiben bis zur
     nächsten Änderung der Person stehen, werden aber nicht mehr gelesen.

   Diese Datei ist rein: keine Ablage, kein Versand.
   ========================================================================== */

import { hatPartner, tauschPlanungEmpfaenger } from "./tausch-gegenseite.mjs";

/* Die Arten und ihre Vorgaben — dieselben wie ZUSTELLARTEN in src/App.jsx.
   Eine gemeinsame Quelle gibt es nicht (der Server lädt nichts aus src/);
   pruefungen/zustellung-rechte.test.js vergleicht beide Listen. */
export const ZUSTELLARTEN = {
  antragEntschieden: { mail: true, push: true, dringend: false },
  planGeaendert: { mail: true, push: true, dringend: true },
  /* E-13 (Betreiberentscheidung 03.12.2026): Planänderung einer Rolle ohne Planfreigaberecht — Mail und Push wie
     planGeaendert (kein Verlust ohne PWA, Review W10 M-4), aber nicht dringend; fester Titel und Text (alsVorlaeufig),
     damit sie keine unveröffentlichte Planung offenlegt. Nach außen geht nur der neutrale Hinweistitel (zustellregeln.mjs). */
  planVorlaeufig: { mail: true, push: true, dringend: false },
  /* E-13: Aufgabe für Rollen mit Planfreigaberecht, eine vorläufige Planänderung zu bestätigen (plan-vorlaeufig.mjs). Nur vom Server. */
  planBestaetigen: { mail: false, push: false, dringend: false },
  planFreigegeben: { mail: true, push: true, dringend: false },
  einspringen: { mail: true, push: true, dringend: true },
  offeneSchicht: { mail: false, push: true, dringend: false },
  tauschAngebot: { mail: false, push: true, dringend: false },
  urlaubVerfaellt: { mail: true, push: false, dringend: false },
  nachweisLaeuftAb: { mail: false, push: false, dringend: false },
  zeitFehlt: { mail: false, push: true, dringend: false },
  aushang: { mail: false, push: true, dringend: false },
  uebergabeFehlt: { mail: false, push: true, dringend: true },
  /* RB-4: Eingang einer Krankmeldung an Planung, Leitung und — wo sachlich erforderlich — die
     Schichtverantwortung (server/lib/krankmeldung.mjs, krankmeldungMitteilungen). Nur vom Server. */
  krankmeldungEingegangen: { mail: true, push: true, dringend: false },
  /* Review W10 L-27: Zusage auf ein Einsatzangebot, an die anbietende Planung (einsatz-zusagen.mjs). Nicht dringend,
     normales Versandlimit. Nur vom Server (Kennung n-einsatz-…). */
  einsatzZugesagt: { mail: true, push: true, dringend: false },
  /* A-6 (Betreiberentscheidung 03.12.2026): Die Arbeitnehmervertretung verlangt die Pausierung der Intelligence-Funktionen; an jede
     aktive Leitung des Betriebs (ki-steuerung.mjs, Kennung n-kipause-…). Nur vom Server; nach außen nur der neutrale Hinweistitel. */
  kiPauseVerlangt: { mail: true, push: true, dringend: false },
};

export const TITEL_MAX = 120;
export const TEXT_MAX = 500;

/* Die Arten eines Notrufs — dieselben wie NOTRUF_ARTEN in src/App.jsx. */
export const NOTRUF_ARTEN = {
  hilfe: "Hilfe angefordert",
  medizin: "Medizinischer Notfall",
  bedrohung: "Bedrohungslage",
  technik: "Technischer Ausfall",
};
const NOTRUF_EMPFAENGER = ["subplaner", "planer", "leitung"];

/** Notrufe je Person und Stunde, die Mitteilungen auslösen (Vorgabe 3;
    CENTRIC_NOTRUF_JE_STUNDE, 1 bis 100). */
export const notrufJeStunde = () => {
  const w = Number(process.env.CENTRIC_NOTRUF_JE_STUNDE);
  return Number.isInteger(w) && w >= 1 && w <= 100 ? w : 3;
};

/* Felder, die nur der Server setzt. */
const NUR_SERVER = ["wege", "zugestellt", "quelle"];

const gleichId = (a, b) => String(a) === String(b);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohne = (o, felder) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !felder.includes(k)));
const kuerzen = (t, n) => String(t ?? "").slice(0, n);

/** Ein echter Notruf: eine Mitteilung, die der Server aus einem Notruf
    erzeugt hat (`quelle.art === "notruf"` — `quelle` setzt nie ein Client,
    siehe NUR_SERVER). Nur Notrufe dürfen die Reserve des Betriebskontingents
    nehmen (Nachtrag 2, F1); „dringend“ allein (planGeaendert, einspringen,
    uebergabeFehlt aus der Planung) genügt dafür nicht. */
export const istNotruf = (n) => istObjekt(n) && istObjekt(n.quelle) && n.quelle.art === "notruf";

/** Entsteht diese Mitteilung nur auf dem Server? (RB-4: auch jede Mitteilung der Art
    `krankmeldungEingegangen` — kein Client, auch nicht die Planung, legt sie an.)
    PR #366 (Review N1): auch die vorhersagbaren Kennungen der Mitteilungen aus bestaetigungen.mjs („n-protokoll80-…",
    „n-schutzentfernt-…", „n-schutzkonflikt-…", „n-bestaetigung-…"). Vorher konnte ein Client eine Mitteilung mit
    einer solchen Kennung vorab anlegen und damit die Mitteilung an die Leitung unterdrücken (die Erzeuger überspringen
    vorhandene Kennungen) — etwa die zu einem bewusst bestätigten Rechtsverstoß — und am nächsten Abruf ablesen, ob es
    sie schon gibt. Der Server erzeugt sie erst nach dieser Vorfilterung.
    P18-5 (Review W6b L-2): ebenso „n-pub-…" (Mitteilungen der Veröffentlichung, plan-mitteilungen.mjs) — die Kennung ist
    reserviert; die Ersetzung einer gleichnamigen gespeicherten Mitteilung beim Veröffentlichen bleibt als zweite Schicht.
    Review W10 I-e: ebenso „n-einsatz-…" (Mitteilung einer Zusage an die Planung, einsatz-zusagen.mjs).
    W52-Review: ebenso „n-lohnrecht-…" und die Art lohnfreigabeRecht (Vergabe und Entzug des Einzelrechts, nur in der App).
    W52: ebenso „n-lohnstd-…" und die Art lohnStandardAngekuendigt (Vorankündigung des Lohn-Standards an die Leitungen,
    lohn-standard.mjs) — nur in der App; die Art steht bewusst nicht in ZUSTELLARTEN (keine Mail, kein Push).
    W57 (B-3 b): ebenso „n-b3uebergang-…" und die Art `zugangUebergang` (Hinweis ab Tag 61, b3-uebergang.mjs).
    Nr. 46: ebenso „n-pexport-…" und die Art `personalexportEingerichtet` (sk-exportmeldung.mjs, nur in der App).
    § 19: ebenso „n-support-…" und die Art `supportEinsicht` (supportzugriff.mjs, nur in der App).
    W12: ebenso „n-ausfall-…" (Mitteilungen der automatischen Ausfallkette, ausfallkette.mjs / ausfallkette-takt.mjs). */
export function nurVomServer(n) {
  return istObjekt(n) && (n.ziel === "notruf" || n.art === "tauschAngebot" || n.art === "krankmeldungEingegangen"
    || n.art === "planBestaetigen" || n.art === "kiPauseVerlangt" || n.art === "lohnStandardAngekuendigt" || n.art === "lohnfreigabeRecht"
    || n.art === "zugangUebergang" || n.art === "personalexportEingerichtet" || n.art === "supportEinsicht"
    || n.art === "vertragsereignis"
    || n.quelle !== undefined || /^n-(notruf|tausch|krank|protokoll80|schutzentfernt|schutzkonflikt|bestaetigung|pub|vorl|bestaetigt|einsatz|ausfall|kipause|lohnstd|lohnrecht|b3uebergang|pexport|support|vertrag)-/.test(String(n.id)));
}

/**
 * Was der Client an Mitteilungen schickt, bevor die Rolle entscheidet:
 * - neue Notruf-/Tauschmitteilungen: verworfen (der Server erzeugt sie);
 * - neue Mitteilungen der Art `planFreigegeben` ("Der Plan ist verbindlich"): nur von Rollen, die den Plan
 *   verbindlich freigeben dürfen (`planFreigegebenErlaubt`, RB-1), sonst verworfen; ohne die Angabe gilt: nicht erlaubt;
 * - neue andere: ohne wege/zugestellt/quelle, Titel und Text in den Grenzen
 *   (sonst Absage, wenn `grenzenPruefen`);
 * - bestehende: wege/zugestellt/quelle aus dem gespeicherten Stand; eine
 *   Mitteilung des Servers bleibt bis auf `gelesen` unverändert.
 * Fehlt `nachrichten` in der Übermittlung, bleibt sie unangetastet.
 * @returns {{mandant?: any, grund?: string, vorlaeufig?: Array<{id: string, personId: any, titel: any, text: any, tag: any}>}}
 */
/* E-13: Titel und Text einer vorläufigen Planänderung. Fest, damit weder Tag noch Dienst noch Zeit aus einem
   nicht veröffentlichten Plan in der Mitteilung stehen; Einzelheiten zeigt die Anwendung nach ihren Sichtregeln. */
export const VORLAEUFIG_TITEL = "Dienstplan geändert (vorläufig)";
/* Review W10 M-4: Die Änderung gilt schon — kein Eindruck, der Dienst sei noch nicht anzutreten. */
export const VORLAEUFIG_TEXT = "Die Schichtverantwortung hat deinen Dienst geändert. Die Änderung gilt bereits; die Planung bestätigt sie noch.";

/** E-13: Eine Planänderungsmitteilung als vorläufige Form (Art `planVorlaeufig`, fester Titel und Text, nie dringend).
    Person, Ziel, Tag (Entwurfsregel, zustellregeln.mjs) und Kennung bleiben. Auch für Server-Erzeuger (W7). */
export function alsVorlaeufig(n) {
  const v = { ...n, art: "planVorlaeufig", titel: VORLAEUFIG_TITEL, text: VORLAEUFIG_TEXT };
  delete v.dringend;
  return v;
}

export function mitteilungenVorfiltern(altM, neuM, { grenzenPruefen = true, planFreigegebenErlaubt = false,
  planGeaendertVerbindlich = false } = {}) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.nachrichten)) return { mandant: neuM };
  const alt = new Map((Array.isArray(altM && altM.nachrichten) ? altM.nachrichten : [])
    .filter(istObjekt).map((n) => [String(n.id), n]));
  const liste = [];
  /* E-13: herabgestufte planGeaendert mit ihrem ursprünglichen Inhalt — für die Bestätigungsaufgabe (plan-vorlaeufig.mjs). */
  const vorlaeufig = [];
  const original = (n) => ({ id: String(n.id), personId: n.personId, titel: n.titel, text: n.text, tag: n.tag });
  for (const n of neuM.nachrichten) {
    if (!istObjekt(n)) { liste.push(n); continue; }
    const vorher = alt.get(String(n.id));
    if (vorher) {
      if (vorher.quelle !== undefined) {
        liste.push(typeof n.gelesen === "boolean" ? { ...vorher, gelesen: n.gelesen } : vorher);
        continue;
      }
      const aus = ohne(n, NUR_SERVER);
      if (JSON.stringify(aus) === JSON.stringify(ohne(vorher, NUR_SERVER))) { liste.push(vorher); continue; }
      for (const f of NUR_SERVER) if (vorher[f] !== undefined) aus[f] = vorher[f];
      /* RB-1 und E-13 auch für gespeicherte Mitteilungen: keine nachträgliche Umwidmung zu planFreigegeben ohne Recht,
         keine zu planGeaendert ohne Planfreigaberecht, und eine vorläufige Mitteilung behält Titel und Text. */
      if (aus.art === "planFreigegeben" && vorher.art !== "planFreigegeben" && !planFreigegebenErlaubt) aus.art = vorher.art;
      if (!planGeaendertVerbindlich && ((aus.art === "planGeaendert" && vorher.art !== "planGeaendert")
        || vorher.art === "planVorlaeufig")) {
        if (aus.art === "planGeaendert" && vorher.art !== "planVorlaeufig") vorlaeufig.push(original(aus));
        liste.push(alsVorlaeufig(aus));
        continue;
      }
      liste.push(aus);
      continue;
    }
    if (nurVomServer(n)) continue;
    /* RB-1: Eine gefälschte "Plan freigegeben"-Mitteilung (Mail und Push an die Beschäftigten) darf nur schreiben,
       wer den Plan wirklich verbindlich freigeben darf; für alle anderen wird die neue Mitteilung verworfen. */
    if (n.art === "planFreigegeben" && !planFreigegebenErlaubt) continue;
    if (grenzenPruefen) {
      if (typeof n.titel !== "string" || !n.titel.trim() || n.titel.length > TITEL_MAX)
        return { grund: `Eine Mitteilung braucht einen Titel mit höchstens ${TITEL_MAX} Zeichen.` };
      if (n.text !== undefined && n.text !== null && (typeof n.text !== "string" || n.text.length > TEXT_MAX))
        return { grund: `Der Text einer Mitteilung hat höchstens ${TEXT_MAX} Zeichen.` };
    }
    /* E-13: Verbindlich und dringend („Dienst geändert“) nur mit Planfreigaberecht (darfPlanFreigeben). Alle anderen
       verlieren die Mitteilung nicht; sie wird vorläufig (nicht dringend, ohne Plandetails). Ohne Angabe: vorläufig. */
    if ((n.art === "planGeaendert" && !planGeaendertVerbindlich) || n.art === "planVorlaeufig") {
      if (n.art === "planGeaendert") vorlaeufig.push(original(n));
      liste.push(alsVorlaeufig(ohne(n, NUR_SERVER)));
      continue;
    }
    liste.push(ohne(n, NUR_SERVER));
  }
  return { mandant: { ...neuM, nachrichten: liste }, vorlaeufig };
}

/** Name einer Person für Texte. */
const name = (p) => (p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "") || "Jemand";

/** Eine Mitteilung des Servers (auch für RB-4: servermitteilung, genutzt in krankmeldung.mjs).
 * @param {{id: any, personId: any, art: any, titel: any, text: any, ziel: any, quelle: any, tag?: any}} o */
export const servermitteilung = (o) => mitteilung(o);
/** @param {{id: any, personId: any, art: any, titel: any, text: any, ziel: any, quelle: any, tag?: any}} o */
function mitteilung({ id, personId, art, titel, text, ziel, quelle, tag }) {
  const jetzt = new Date();
  return { id, personId, art, titel: kuerzen(titel, TITEL_MAX), text: kuerzen(text, TEXT_MAX), ziel,
    zeit: jetzt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), erstellt: jetzt.toISOString(), gelesen: false,
    dringend: !!(ZUSTELLARTEN[art] || {}).dringend, quelle,
    /* WP-30: der Tag, den die Mitteilung betrifft — für die Entwurfsregel (zustellregeln.mjs). */
    ...(typeof tag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tag) ? { tag } : {}) };
}

/** Wer einen Notruf bekommt: ausschließlich die im Notruf gespeicherten
    Empfänger, soweit sie Schichtverantwortung, Planung oder Leitung dieses
    Betriebs sind (und nicht die Person selbst). Bleibt keiner übrig, bekommt
    niemand eine Mitteilung — es gibt keine Ersatzempfänger (Commit 4a). Der
    Notruf selbst bleibt gespeichert und in der Anwendung sichtbar. Eine
    Rückfall-Alarmierung wäre eine eigene Produktentscheidung. */
export function notrufEmpfaenger(personen, notruf) {
  const liste = (Array.isArray(personen) ? personen : []).filter(istObjekt);
  const zulaessig = (p) => NOTRUF_EMPFAENGER.includes(p.rolle) && !gleichId(p.id, notruf.personId);
  const gewaehlt = new Set((Array.isArray(notruf.empfaenger) ? notruf.empfaenger : []).map(String));
  return liste.filter((p) => zulaessig(p) && gewaehlt.has(String(p.id)));
}

/**
 * Erzeugt die Mitteilungen, die aus den fachlichen Vorgängen dieser
 * Übermittlung folgen — nur aus Vorgängen der eigenen Person (`ich`):
 * - ein neuer eigener Notruf: je Empfänger eine Mitteilung „NOTRUF: …";
 * - eine neue eigene Meldung auf ein offenes fremdes Tauschgesuch: eine
 *   Mitteilung an die Person des Gesuchs.
 * Kennungen sind fest (n-notruf-<notruf>-<empfänger>, n-tausch-<gesuch>-<ich>):
 * Was es schon gibt, entsteht nicht noch einmal — auch nicht nach Ab- und
 * erneutem Anmelden auf dasselbe Gesuch.
 * Dazu: Eine neu geschriebene Push-Anmeldung an der eigenen Person wird zum
 * Merker `true`.
 * @returns {any} der Betrieb mit den neuen Mitteilungen vorn
 */
export function mitteilungenErzeugen(altM, neuM, ich) {
  if (!istObjekt(neuM)) return neuM;
  if (ich === null || ich === undefined) return neuM;
  let aus = neuM;
  /* Eine neu an die eigene Person geschriebene Push-Anmeldung wird zum
     Merker. Was schon gespeichert war, bleibt unverändert (ein Rundweg
     ändert nichts); solche älteren Anmeldungen liest niemand mehr — keine
     Sicht liefert sie fremd aus, der Versand nimmt das Push-Register. */
  const vorherIch = (Array.isArray(altM && altM.personen) ? altM.personen : []).find((p) => istObjekt(p) && gleichId(p.id, ich));
  const neuGesetzt = (p) => istObjekt(p) && gleichId(p.id, ich) && istObjekt(p.pushSchluessel)
    && JSON.stringify(p.pushSchluessel) !== JSON.stringify(vorherIch && vorherIch.pushSchluessel);
  if (Array.isArray(aus.personen) && aus.personen.some(neuGesetzt))
    aus = { ...aus, personen: aus.personen.map((p) => (neuGesetzt(p) ? { ...p, pushSchluessel: true } : p)) };

  const personen = (Array.isArray(altM && altM.personen) ? altM.personen : []).filter(istObjekt);
  const person = (id) => personen.find((p) => gleichId(p.id, id));
  const ichP = person(ich);
  if (!ichP) return aus;
  const vorhanden = new Set([...(Array.isArray(altM.nachrichten) ? altM.nachrichten : []),
    ...(Array.isArray(aus.nachrichten) ? aus.nachrichten : [])].filter(istObjekt).map((n) => String(n.id)));
  const neue = [];
  const dazu = (n) => { if (!vorhanden.has(n.id)) { vorhanden.add(n.id); neue.push(n); } };

  /* Notrufe. Nachtrag Opus-Review (B1): Mitteilungen (und damit Mail/Push)
     entstehen für höchstens notrufJeStunde() Notrufe je Person in der
     letzten Stunde — gezählt an den gespeicherten Notrufmitteilungen
     (Serverzeit `erstellt`). Ein Notruf darüber wird gespeichert und ist in
     der Anwendung sichtbar, löst aber keine weitere Benachrichtigung aus:
     Schutz gegen eine Flut, die das Betriebskontingent leert. */
  const alteNotrufe = new Set((Array.isArray(altM.notrufe) ? altM.notrufe : []).filter(istObjekt).map((n) => String(n.id)));
  const seit = Date.now() - 3600 * 1000;
  const frische = new Set((Array.isArray(altM.nachrichten) ? altM.nachrichten : [])
    .filter((x) => istObjekt(x) && istObjekt(x.quelle) && x.quelle.art === "notruf" && gleichId(x.quelle.von, ich)
      && Date.parse(x.erstellt || "") >= seit)
    .map((x) => String(x.quelle.id)));
  const jeStunde = notrufJeStunde();
  for (const n of Array.isArray(aus.notrufe) ? aus.notrufe : []) {
    if (!istObjekt(n) || alteNotrufe.has(String(n.id)) || !gleichId(n.personId, ich)) continue;
    if (!Object.prototype.hasOwnProperty.call(NOTRUF_ARTEN, n.art)) continue;
    const empfaenger = notrufEmpfaenger(personen, n);
    if (!empfaenger.length) continue;
    if (!frische.has(String(n.id)) && frische.size >= jeStunde) continue;
    frische.add(String(n.id));
    const zusatz = [n.dienst, n.ort, n.notiz].filter((x) => typeof x === "string" && x.trim()).join(" · ");
    for (const e of empfaenger)
      dazu(mitteilung({ id: `n-notruf-${n.id}-${e.id}`, personId: e.id, art: "einspringen",
        titel: `NOTRUF: ${NOTRUF_ARTEN[n.art]}`, text: `${name(ichP)}${zusatz ? ` · ${zusatz}` : ""}`,
        ziel: "notruf", quelle: { art: "notruf", id: n.id, von: ichP.id } }));
  }

  /* Meldungen auf Tauschgesuche */
  const alteAnfragen = new Map((Array.isArray(altM.anfragen) ? altM.anfragen : []).filter(istObjekt).map((a) => [String(a.id), a]));
  for (const a of Array.isArray(aus.anfragen) ? aus.anfragen : []) {
    const vorher = istObjekt(a) ? alteAnfragen.get(String(a.id)) : null;
    if (!vorher || vorher.typ !== "tausch" || vorher.status !== "offen" || vorher.partnerId) continue;
    if (gleichId(vorher.personId, ich) || !person(vorher.personId)) continue;
    const jetzt = (Array.isArray(a.interessenten) ? a.interessenten : []).some((x) => gleichId(x, ich));
    const frueher = (Array.isArray(vorher.interessenten) ? vorher.interessenten : []).some((x) => gleichId(x, ich));
    if (!jetzt || frueher) continue;
    const tag = typeof vorher.von === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vorher.von)
      ? `${vorher.von.slice(8, 10)}.${vorher.von.slice(5, 7)}.` : "";
    dazu(mitteilung({ id: `n-tausch-${vorher.id}-${ichP.id}`, personId: vorher.personId, art: "tauschAngebot",
      titel: "Meldung auf dein Tauschgesuch",
      text: `${name(ichP)} bietet an, den Dienst${tag ? ` am ${tag}` : ""} zu übernehmen.`,
      ziel: "tausch", quelle: { art: "tausch", id: vorher.id, von: ichP.id }, tag: vorher.von }));
  }

  /* Tausch mit festem Partner (tausch-gegenseite.mjs): die Anfrage an die Gegenseite und deren Antwort an die Person des Antrags. */
  for (const a of Array.isArray(aus.anfragen) ? aus.anfragen : []) {
    if (!istObjekt(a) || a.typ !== "tausch" || !hatPartner(a)) continue;
    const vorher = istObjekt(a) ? alteAnfragen.get(String(a.id)) : null;
    const tag = typeof a.von === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.von) ? `${a.von.slice(8, 10)}.${a.von.slice(5, 7)}.` : "";
    if (!vorher) {
      if (a.status !== "offen" || !gleichId(a.personId, ich) || gleichId(a.partnerId, ich) || !person(a.partnerId)) continue;
      dazu(mitteilung({ id: `n-tauschanfrage-${a.id}`, personId: a.partnerId, art: "tauschAngebot",
        titel: "Tauschanfrage an dich",
        text: `${name(ichP)} möchte${tag ? ` am ${tag}` : ""} mit dir Dienste tauschen. Bitte in der Tauschbörse zu- oder absagen.`,
        ziel: "tausch", quelle: { art: "tausch", id: a.id, von: ichP.id }, tag: a.von }));
      continue;
    }
    if (!hatPartner(vorher) || !gleichId(vorher.partnerId, ich) || !person(vorher.personId)) continue;
    const frueher = vorher.partnerAntwort;
    if ((frueher !== undefined && frueher !== "offen") || (a.partnerAntwort !== "zugestimmt" && a.partnerAntwort !== "abgelehnt")) continue;
    const ja = a.partnerAntwort === "zugestimmt";
    dazu(mitteilung({ id: `n-tauschantwort-${a.id}`, personId: vorher.personId, art: "tauschAngebot",
      titel: ja ? "Tausch: Zustimmung erhalten" : "Tausch: Absage erhalten",
      text: ja ? `${name(ichP)} stimmt dem Tausch${tag ? ` am ${tag}` : ""} zu. Die Planung entscheidet.`
        : `${name(ichP)} lehnt den Tausch${tag ? ` am ${tag}` : ""} ab.`,
      ziel: "tausch", quelle: { art: "tausch", id: a.id, von: ichP.id }, tag: a.von }));
    /* Auch die Planung erfährt es: nach der Zustimmung wartet der Antrag auf ihre Entscheidung (Anträge), eine Absage
       beendet ihn. Ohne diese Mitteilung läge ein zugestimmter Antrag unbemerkt in der Liste. */
    const antragPerson = person(vorher.personId);
    for (const e of tauschPlanungEmpfaenger(aus, vorher, ich))
      dazu(mitteilung({ id: `n-tauschplanung-${a.id}-${e.id}`, personId: e.id, art: "tauschAngebot",
        titel: ja ? "Tauschantrag: Gegenseite hat zugestimmt" : "Tauschantrag: Gegenseite hat abgelehnt",
        text: ja ? `${name(ichP)} hat dem Tausch mit ${name(antragPerson)}${tag ? ` am ${tag}` : ""} zugestimmt. Der Antrag wartet in den Anträgen auf die Entscheidung der Planung.`
          : `${name(ichP)} hat den Tausch mit ${name(antragPerson)}${tag ? ` am ${tag}` : ""} abgelehnt. Der Antrag ist beendet.`,
        ziel: "antraege", quelle: { art: "tausch", id: a.id, von: ichP.id }, tag: a.von }));
  }

  /* Zurückgezogener Tausch mit festem Partner: Die Person des Antrags nimmt ihn zurück (der Antrag entfällt oder steht auf
     „zurückgezogen“) — die Gegenseite erfährt es, damit sie nicht auf eine Anfrage wartet, die es nicht mehr gibt. Nur für den
     eigenen, noch offenen Antrag; ein entschiedener Antrag wird nicht zurückgezogen. */
  const neueNachId = new Map((Array.isArray(aus.anfragen) ? aus.anfragen : []).filter(istObjekt).map((a) => [String(a.id), a]));
  for (const vorher of alteAnfragen.values()) {
    if (vorher.typ !== "tausch" || vorher.status !== "offen" || !hatPartner(vorher)) continue;
    if (!gleichId(vorher.personId, ich) || gleichId(vorher.partnerId, ich) || !person(vorher.partnerId)) continue;
    const jetztA = neueNachId.get(String(vorher.id));
    if (jetztA && jetztA.status !== "zurueckgezogen") continue;
    const tag = typeof vorher.von === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vorher.von) ? `${vorher.von.slice(8, 10)}.${vorher.von.slice(5, 7)}.` : "";
    dazu(mitteilung({ id: `n-tauschzurueck-${vorher.id}`, personId: vorher.partnerId, art: "tauschAngebot",
      titel: "Tauschanfrage zurückgezogen",
      text: `${name(ichP)} hat die Tauschanfrage${tag ? ` für den ${tag}` : ""} an dich zurückgezogen. Du musst nichts tun.`,
      ziel: "tausch", quelle: { art: "tausch", id: vorher.id, von: ichP.id }, tag: vorher.von }));
    /* Hat die Gegenseite schon zugestimmt, wartet der Antrag aus Sicht der Planung auf ihre Entscheidung (Mitteilung
       „Gegenseite hat zugestimmt“): auch die Rücknahme erfährt sie, sonst bliebe diese Mitteilung ohne Gegenstück. */
    if (vorher.partnerAntwort !== "zugestimmt") continue;
    const antragPerson = person(vorher.personId);
    for (const e of tauschPlanungEmpfaenger(aus, vorher, ich))
      dazu(mitteilung({ id: `n-tauschplanungzurueck-${vorher.id}-${e.id}`, personId: e.id, art: "tauschAngebot",
        titel: "Tauschantrag zurückgezogen",
        text: `${name(antragPerson)} hat den Tauschantrag${tag ? ` für den ${tag}` : ""} mit ${name(person(vorher.partnerId))} nach der Zustimmung der Gegenseite zurückgezogen. In den Anträgen ist nichts mehr zu entscheiden.`,
        ziel: "antraege", quelle: { art: "tausch", id: vorher.id, von: ichP.id }, tag: vorher.von }));
  }

  if (!neue.length) return aus;
  return { ...aus, nachrichten: [...neue, ...(Array.isArray(aus.nachrichten) ? aus.nachrichten
    : Array.isArray(altM.nachrichten) ? altM.nachrichten : [])] };
}

/** Die Kennungen der Mitteilungen des Servers, die in `neuM` neu sind —
    die stellt der Server nach dem Speichern selbst zu. */
export function neueServermitteilungen(altM, neuM) {
  const alt = new Set((Array.isArray(altM && altM.nachrichten) ? altM.nachrichten : []).filter(istObjekt).map((n) => String(n.id)));
  return (Array.isArray(neuM && neuM.nachrichten) ? neuM.nachrichten : [])
    .filter((n) => istObjekt(n) && n.quelle !== undefined && !alt.has(String(n.id))).map((n) => String(n.id));
}

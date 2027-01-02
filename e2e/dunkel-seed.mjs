/* W69 (Koordinator 04.12.2026): synthetischer Seed der isolierten Testumgebung für die heute dunkel gebauten Oberflächen
   (e2e/dunkel-testumgebung.mjs, Spec e2e/dunkel-flaechen.spec.mjs). Nur erfundene Daten. Ein Raum, zwei Betriebe:

   Betrieb A (m-a, zwei Leitungen, Paket „klinik“ mit dem Modul „geteilter Dienst“, Entwurfsmodell seit 2026-09-01 aktiviert):
     1. Monatsabschluss 2026-10 mit zwei Stempelkorrekturen ohne zweite Person (R9: eine eigene Korrektur der Leitung, eine über
        einen Leitungscode ohne Person) — erzeugt mit den Serverfunktionen korrekturAnhaengen/abschliessen, nicht von Hand.
     3. Ein gemeinsamer Zugangscode ohne Person (B3-2): Tag 75 von 60, fällig; dazu die Mitteilung des Übergangslaufs an die
        Leitungen (uebergangMeldungen, wie der Aufräumtakt sie schreibt — der ist im Testserver aus).
     5. Geteilter Dienst am 2026-11-10 mit zweitem Stempelpaar zur Prüfung (GETEILT_PRUEFEN, über erfassungZweiterAbschnitt)
        und am 2026-11-11 ein gültiges, bestätigtes zweites Paar (Gegenprobe: kein Prüffall).
   Betrieb B (m-b, eine Leitung, ohne Entwurfsmodell; Gegenprobe für 3):
     2. Zwei Vergaben des Lohnfreigaberechts warten auf die Betreiberfreigabe: eine frische (ohne eigenen Kontakt) und eine
        verfallene (seit 2026-10-01, über 30 Tage). Die Generation des Widerrufbuchs liest der Seed aus derselben Zustandsablage
        wie der Server (CENTRIC_ZUSTAND), damit die Vergaben nicht als widerrufen gelten.
     Ein gemeinsamer Code ohne Person: ohne aktivierten Übergang keine Karte.
   Kindprozess VOR dem Serverstart (`node e2e/dunkel-seed.mjs <codedatei>`), nur in einen frischen Wegwerf-Datenordner
   (seedZielPruefen). Die Codes gehen nur in die Codedatei und werden nie ausgegeben. */
import { writeFileSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { seedZielPruefen } from "./planer-freigabe.mjs";
import { planerCode } from "./planer-seed.mjs";

export const DUNKEL_RAUM = "e2e-dunkel";
/** Monat des Abschlusses mit Selbstfreigaben (Vormonat des Abnahmetags 2026-11-14). */
export const DUNKEL_ABSCHLUSS_YM = "2026-10";
/** Tage des geteilten Dienstes (Abnahmemonat): Prüffall und bestätigte Gegenprobe. */
export const GETEILT_PRUEF_TAG = "2026-11-10";
export const GETEILT_OK_TAG = "2026-11-11";
/** Aktivierung des Entwurfsmodells in Betrieb A (B3-2): am Abnahmetag Tag 75 von 60. */
export const ENTWURF_AKTIVIERT = "2026-09-01T08:00:00.000Z";
/** Vergaben des Lohnfreigaberechts in Betrieb B: wartend (frisch) und verfallen. */
export const LF_WARTET = { person: "pf1", kennung: `lf-${"a1".repeat(12)}`, seit: "2026-11-10T08:00:00.000Z" };
export const LF_VERFALLEN = { person: "pf2", kennung: `lf-${"b2".repeat(12)}`, seit: "2026-10-01T08:00:00.000Z" };
/** W72: wartende Vergabe MIT bestätigtem Eigenkontakt und altem persönlichem Zugang samt Faktor — die Freigabe gelingt. */
export const LF_FREIGABE = { person: "pf3", kennung: `lf-${"c3".repeat(12)}`, seit: "2026-11-12T08:00:00.000Z" };
/** Eigene, bestätigte Kontoadresse von pf3 (erfunden; keine Freemail-, keine Leitungs- und keine Vertragsdomain). */
export const PF3_ADRESSE = "pf3-probe@example.org";
const ALT = "2026-09-01T08:00:00.000Z";

/** Zugänge: Schlüssel → [Person (null = gemeinsamer Code), Rolle, Betrieb-Index]. */
export const DUNKEL_ZUGAENGE = Object.freeze({
  leitung: ["l1", "leitung", 0], leitung2: ["l3", "leitung", 0], planer: ["pl1", "planer", 0], mitarbeiter: ["a1", "mitarbeiter", 0],
  betriebsrat: ["b1", "betriebsrat", 0], gemeinsamA: [null, "planer", 0], leitungB: ["lB", "leitung", 1], gemeinsamB: [null, "planer", 1],
  /* Betreibercodes dieses Raums (die Freigabeansicht liest den Bestand des eigenen Raums; /einrichten legt in einem belegten Raum keinen
     Betreibercode an): einer für die Oberfläche, einer richtet in der Spec den zweiten Faktor ein. */
  betreiber: [null, "betreiber", 0], betreiberFaktor: [null, "betreiber", 0],
});

/* W73 P6 (3): eigener Raum, den bis zum Test niemand liest (der erste GET /api/bestand unter Wirkung schriebe den Wirkungsbeginn
   als „erste Beobachtung“ fest). Die Leitung schreibt dort zuerst; der Nachweis muss „Name (Rolle)“ aus der Sitzung nennen. */
export const W73_RAUM = "e2e-dunkel-w73";
export const W73_LEITUNG = Object.freeze({ schluessel: "w73leitung", person: "lw", name: "E2E w73leitung" });
/** Bestand des W73-Raums — deterministisch, damit die Spec ohne Lesen (ohne Beobachtung) denselben Stand schreiben kann. */
export function w73Bestand(baueLeerenBetrieb, personenAngleichen) {
  const g = baueLeerenBetrieb({ name: "Probehaus Wirkung", branche: "pflege", email: "e2e-w73@example.invalid", land: "HE", raum: "e2e" });
  const m = g.mandanten[0];
  m.id = "m-w73"; m.status = "aktiv"; m.name = "Probehaus Wirkung"; m.seit = "2026-09-01"; delete m.laeuftAb;
  m.personen = [{ id: W73_LEITUNG.person, vorname: "Probeperson", nachname: "Wirkungsleitung", rolle: "leitung", status: "aktiv",
    eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 39, bereich: "ALLE", qualifikationen: [] }];
  g.version = 9;
  delete g.session;
  return personenAngleichen(g);
}
const AM = "2026-11-05T09:00:00.000Z";
const person = (id, vorname, nachname, rolle, e1, extra = {}) => ({ id, vorname, nachname, rolle, status: "aktiv", eintritt: "2020-01-01",
  zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 39, bereich: "ALLE", qualifikationen: [], ...extra });
const stempel = (tag, s, e) => {
  const iso = (hm) => new Date(`${tag}T${hm}:00+01:00`).toISOString();
  return { start: s, startAm: iso(s), ende: e, endeAm: iso(e) };
};

/**
 * Der ganze Raum (rein bis auf die übergebenen Serverfunktionen). @param {(o: any) => any} baueLeerenBetrieb
 * @param {{ korrekturAnhaengen: Function, abschliessen: Function, gleicheIdentitaet: Function, erfassungZweiterAbschnitt: Function,
 *   uebergangMeldungen: Function, buchGeneration: string }} f
 */
export function dunkelBestand(baueLeerenBetrieb, f) {
  const g = baueLeerenBetrieb({ name: "Testhaus Lindenweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  /* ---------- Betrieb A ---------- */
  let a = g.mandanten[0];
  a.id = "m-a"; a.status = "aktiv"; a.name = "Testhaus Lindenweg";
  const e1 = a.einheiten[0].id;
  a.pakete = ["klinik"];
  a.dienstarten = [...a.dienstarten, { id: "G", name: "Geteilt", kurz: "G", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } }];
  a.personen = [
    person("l1", "Testperson", "Lindenleitung", "leitung", e1, { personalnummer: "4711" }),
    person("l3", "Testperson", "Zweitleitung", "leitung", e1, { personalnummer: "9999" }),
    person("pl1", "Testperson", "Planung", "planer", e1, { personalnummer: "3001" }),
    person("a1", "Testperson", "Ahornblatt", "mitarbeiter", e1, { personalnummer: "0815" }),
    person("b1", "Testperson", "Betriebsrat", "betriebsrat", e1, { personalnummer: "5005" }),
  ];
  a.einstellungen = { ...a.einstellungen, branchenmodule: { geteilterdienst: { an: true } }, entwurfsmodell: { aktiv: true, am: ENTWURF_AKTIVIERT } };
  /* 1. Zwei Stempeltage im Oktober, beide korrigiert ohne zweite Person; danach Abschluss durch l1. */
  a.einstempeln = { "l1|2026-10-28": stempel("2026-10-28", "06:00", "13:00"), "a1|2026-10-27": stempel("2026-10-27", "06:00", "13:00") };
  a.erfassung = { "l1|2026-10-28": { start: "06:00", ende: "13:00", bestaetigt: false }, "a1|2026-10-27": { start: "06:00", ende: "13:00", bestaetigt: false } };
  const jetzt = new Date(AM);
  /* W78 F4: Korrekturen in eigener Sache sind gesperrt; bestehende bleiben unverändert und zählen weiter. Die Testumgebung zeigt
     darum Altbestand: erzeugt über korrekturAnhaengen durch die zweite Leitung (l3), dann mit handelnder Person und Kennzeichen
     wie vor W78 (selbstfreigabe bzw. selbstfreigabeMoeglich). */
  const L3 = { personId: "l3", name: "Testperson Zweitleitung", rolle: "leitung" };
  const altbestand = (m, k, patch) => {
    const e = m.einstempeln[k];
    return { ...m, einstempeln: { ...m.einstempeln, [k]: { ...e, korrekturen: [...e.korrekturen.slice(0, -1), { ...e.korrekturen.at(-1), ...patch }] } } };
  };
  const k1 = f.korrekturAnhaengen(a, { personId: "l1", datum: "2026-10-28", start: "06:00", ende: "14:00", pause: 30, grund: "Zeit laut Dienstbuch korrigiert" },
    L3, jetzt, "k-1", { gleicheIdentitaet: f.gleicheIdentitaet(a, "l3", "l1") });
  if ("status" in k1) throw new Error(`Seed: Korrektur 1 (${k1.grund})`);
  const m1 = altbestand(k1.mandant, "l1|2026-10-28", { wer: { personId: "l1", name: "Testperson Lindenleitung", rolle: "leitung" }, selbstfreigabe: true });
  const k2 = f.korrekturAnhaengen(m1, { personId: "a1", datum: "2026-10-27", start: "06:00", ende: "14:00", pause: 30, grund: "Zeit laut Dienstbuch korrigiert" },
    L3, jetzt, "k-2", { gleicheIdentitaet: f.gleicheIdentitaet(m1, "l3", "a1") });
  if ("status" in k2) throw new Error(`Seed: Korrektur 2 (${k2.grund})`);
  const m2 = altbestand(k2.mandant, "a1|2026-10-27", { wer: { personId: null, name: "Leitungscode", rolle: "leitung" }, selbstfreigabeMoeglich: true });
  const ab = f.abschliessen(m2, { monat: DUNKEL_ABSCHLUSS_YM, trotzPrueffaellen: true }, { personId: "l1", name: "Testperson Lindenleitung", rolle: "leitung" },
    jetzt, "ma-1", "2026-11-05");
  if ("status" in ab) throw new Error(`Seed: Abschluss (${ab.grund})`);
  a = ab.mandant;
  /* 5. Geteilter Dienst: Prüffall (zweites Paar mit Kennzeichen) und gültige Gegenprobe. */
  const pruefAlt = stempel(GETEILT_PRUEF_TAG, "06:00", "10:00");
  const okAlt = stempel(GETEILT_OK_TAG, "06:00", "10:00");
  const a2Pruef = { ...stempel(GETEILT_PRUEF_TAG, "15:00", "19:00"), markierungen: ["GERAETEZEIT_ABWEICHEND"] };
  const a2Ok = stempel(GETEILT_OK_TAG, "15:00", "19:00");
  const ePruef = f.erfassungZweiterAbschnitt({ start: "06:00", ende: "10:00", bestaetigt: true }, pruefAlt, a2Pruef);
  const eOk = f.erfassungZweiterAbschnitt({ start: "06:00", ende: "10:00", bestaetigt: true }, okAlt, a2Ok);
  if (!ePruef || ePruef.bestaetigt !== false || !String(ePruef.grund).startsWith("GETEILT_PRUEFEN")) throw new Error("Seed: geteilter Prüffall entsteht nicht");
  if (!eOk || eOk.bestaetigt !== true) throw new Error("Seed: gültiges zweites Paar wird nicht bestätigt");
  a.abweichungen = { ...(a.abweichungen || {}), [`a1|${GETEILT_PRUEF_TAG}`]: "G", [`a1|${GETEILT_OK_TAG}`]: "G" };
  a.einstempeln = { ...a.einstempeln, [`a1|${GETEILT_PRUEF_TAG}`]: { ...pruefAlt, abschnitt2: a2Pruef }, [`a1|${GETEILT_OK_TAG}`]: { ...okAlt, abschnitt2: a2Ok } };
  a.erfassung = { ...a.erfassung, [`a1|${GETEILT_PRUEF_TAG}`]: ePruef, [`a1|${GETEILT_OK_TAG}`]: eOk };
  /* 3. Mitteilung des Übergangslaufs (Tag 61 ff.) an die Leitungen, mit Marke wie im Lauf. */
  a.nachrichten = [...(Array.isArray(a.nachrichten) ? a.nachrichten : []), ...f.uebergangMeldungen(a, "2026-11-14")];
  a.einstellungen = { ...a.einstellungen, entwurfsmodell: { ...a.einstellungen.entwurfsmodell, uebergangGemeldet: { am: "2026-11-14T02:00:00.000Z", fuer: ENTWURF_AKTIVIERT } } };

  /* ---------- Betrieb B ---------- */
  const gb = baueLeerenBetrieb({ name: "Probehaus Ulmenhof", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  const b = gb.mandanten[0];
  b.id = "m-b"; b.status = "aktiv"; b.name = "Probehaus Ulmenhof";
  const eb = b.einheiten[0].id;
  const recht = ({ kennung, seit }) => ({ am: seit, von: "lB", rolle: "planer", kennung, buch: f.buchGeneration,
    betreiberFreigabe: { status: "ausstehend", seit } });
  b.personen = [
    person("lB", "Probeperson", "Ulmenleitung", "leitung", eb),
    person(LF_WARTET.person, "Probeperson", "Wartend", "planer", eb, { angelegtAm: ALT, lohnfreigabe: recht(LF_WARTET) }),
    person(LF_VERFALLEN.person, "Probeperson", "Verfallen", "planer", eb, { angelegtAm: ALT, lohnfreigabe: recht(LF_VERFALLEN) }),
    person(LF_FREIGABE.person, "Probeperson", "Freigabe", "planer", eb, { angelegtAm: ALT, lohnfreigabe: recht(LF_FREIGABE) }),
  ];
  g.mandanten = [a, b];
  g.version = 9;
  return g;
}

/* ------------------------------ Kindprozess ------------------------------ */
async function seedSchreiben() {
  /* W73: Der Seed schreibt wie ein Bestand von vor dem Einschalten der Planwirkung — sonst schriebe schon er den Wirkungsbeginn
     samt Nachweis („E2E-Seed“) fest, und weder die erste Beobachtung noch der erste Schreibvorgang der Leitung käme zum Zug.
     Nur in diesem Kindprozess; der Server bekommt die Schalter unverändert. */
  delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
  delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
  const ziel = seedZielPruefen(process.env, { tmpdir, realpath: (p) => realpathSync(p), liste: (p) => readdirSync(p) });
  if (!ziel.ok) throw new Error(`Seed nur in einen frischen Wegwerf-Datenordner des Seeds (${ziel.grund}).`);
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const { korrekturAnhaengen } = await import("../server/lib/stempelintegritaet.mjs");
  const { abschliessen } = await import("../server/lib/monatsabschluss.mjs");
  const { gleicheIdentitaet } = await import("../server/lib/lohnfreigabe-vergabe.mjs");
  const { erfassungZweiterAbschnitt } = await import("../server/lib/modul-stempelabschnitt.mjs");
  const { uebergangMeldungen } = await import("../server/lib/b3-uebergang.mjs");
  const LZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
  await LZ.widerrufbuchLaden();
  const stand = LZ.buchStand();
  if (!stand || !stand.generation) throw new Error("Widerrufbuch der Wegwerf-Zustandsablage nicht nutzbar");
  const store = getStore({ name: "centric", consistency: "strong" });
  const g = G.personenAngleichen(dunkelBestand(baueLeerenBetrieb, { korrekturAnhaengen, abschliessen, gleicheIdentitaet, erfassungZweiterAbschnitt,
    uebergangMeldungen, buchGeneration: stand.generation }));
  await B.bestandSchreiben(store, DUNKEL_RAUM, g, { durch: "E2E-Seed (synthetisch)" });
  /** @type {Record<string, string>} */
  const codes = {};
  for (const [k, [pid, rolle, betrieb]] of Object.entries(DUNKEL_ZUGAENGE)) {
    const code = planerCode();
    await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E ${k}`, bestand: DUNKEL_RAUM, rolle, person: pid, betrieb, mandantId: g.mandanten[betrieb].id,
      demo: false, gruppe: null, hinweis: null, angelegt: pid ? AM : "2026-09-02T08:00:00.000Z" });
    codes[k] = code;
  }
  /* W73: Raum für den Nachweis des Wirkungsbeginns (ohne Wirkung geschrieben; Wirkung hat nur der Server). */
  await B.bestandSchreiben(store, W73_RAUM, w73Bestand(baueLeerenBetrieb, G.personenAngleichen), { durch: "E2E-Seed (synthetisch)" });
  {
    const c = planerCode();
    await kontoSchreiben(store, ablageSchluessel(c), { name: W73_LEITUNG.name, bestand: W73_RAUM, rolle: "leitung", person: W73_LEITUNG.person,
      betrieb: 0, mandantId: "m-w73", demo: false, gruppe: null, hinweis: null, angelegt: AM });
    codes[W73_LEITUNG.schluessel] = c;
  }
  /* W72: pf3 — persönlicher Code mit eingerichtetem Faktor (beides seit ALT) und ein eigenes Konto mit bestätigter Adresse (seit ALT),
     aktive Mitgliedschaft in Betrieb B. Der Code von pf3 wird nicht gebraucht und nicht ausgegeben. */
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const AC = await import("../server/lib/accounts.mjs");
  const pf3 = ablageSchluessel(planerCode());
  await kontoSchreiben(store, pf3, { name: "E2E pf3", bestand: DUNKEL_RAUM, rolle: "planer", person: LF_FREIGABE.person, betrieb: 1,
    mandantId: g.mandanten[1].id, demo: false, gruppe: null, hinweis: null, angelegt: ALT });
  const fid = BZ.rollenZweifaktorId(pf3);
  await store.setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`e2e-${fid}`), fid), generation: 1, aktiviert: ALT });
  const acc = await AC.accountAnlegen(store, { email: PF3_ADRESSE, status: "aktiv", emailVerifiziertAm: ALT });
  if (!acc.ok) throw new Error(`Seed: Konto von pf3 (${acc.grund})`);
  await store.setJSON(AC.accountSchluessel(PF3_ADRESSE), { ...acc.account, erstellt: ALT, aktualisiert: ALT });
  const mg = await AC.mitgliedschaftAnlegen(store, { accountId: acc.account.id, raum: DUNKEL_RAUM, betrieb: 1, mandantId: g.mandanten[1].id,
    person: LF_FREIGABE.person, rolle: "planer", status: "aktiv" });
  if (!mg.ok) throw new Error(`Seed: Mitgliedschaft von pf3 (${mg.grund})`);
  return codes;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [codedatei] = process.argv.slice(2);
  seedSchreiben().then((codes) => { writeFileSync(codedatei, JSON.stringify(codes), { mode: 0o600 }); }, (x) => {
    process.stderr.write(`E2E-Seed gescheitert: ${String(x && x.message ? x.message : x).split("\n")[0].slice(0, 300)}\n`);
    process.exitCode = 1;
  });
}

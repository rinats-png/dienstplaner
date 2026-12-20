/* ==========================================================================
   RECHTEPRÜFUNG

   Prüft die serverseitige Rechteschicht gegen einen laufenden Server. Bis
   August 2026 gab es keine Tests; angefangen wird an der Stelle, an der ein
   Fehler am teuersten ist.

   Aufruf (frischer Server mit Wegwerfablage):
     node pruefungen/serverlauf.mjs rechte
   Oder gegen einen laufenden Server: CENTRIC_BASIS=… CENTRIC_ADMIN=… npm run pruefung:rechte

   Der Server braucht CENTRIC_ADMIN, weil die Prüfung ihre Zugänge selbst
   anlegt. Sie schreibt in den Raum "probe2" — nicht gegen einen echten
   Betrieb laufen lassen.
   ========================================================================== */

import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";

const BASIS = process.env.CENTRIC_BASIS || "http://localhost:5173";
/* Stand der Zustimmung beim Selbststart: der freigegebene aus dem Code; solange keiner freigegeben ist, ein Teststand, der nur von
   einem Prüfserver mit offener Anlage angenommen wird (CENTRIC_PRUEF_ANLAGE=offen in serverlauf.mjs). Reine Prüfvariable
   CENTRIC_PRUEF_RECHTSTEXT_STAND: wirkt nicht im Server. */
const STAND_PRUEFUNG = FREIGEGEBENER_STAND ?? (process.env.CENTRIC_PRUEF_RECHTSTEXT_STAND || "R3-test");
const GEHEIM = process.env.CENTRIC_ADMIN || "testgeheim";
const RAUM = "probe2";
/* Herkunftsadresse für die Bremse — wie in den anderen Prüfläufen. Ohne
   sie zählen alle Läufe von einem Rechner auf dieselbe Kennung. */
const HERKUNFT = process.env.CENTRIC_HERKUNFT || null;
const herkunft = () => (HERKUNFT ? { "x-forwarded-for": HERKUNFT } : {});

/** Legt einen Zugang an und gibt den Code zurück. */
async function zugangAnlegen(rolle, person) {
  const a = await fetch(`${BASIS}/einrichten`, { method: "POST",
    headers: { "content-type": "application/json", ...herkunft() },
    body: JSON.stringify({ verwaltung: GEHEIM, name: "Probebetrieb", bestand: RAUM,
      rolle, person, betrieb: 0 }) });
  const d = await a.json();
  if (!d.zugangscode) throw new Error(`Zugang ${rolle} nicht angelegt: ${JSON.stringify(d)}`);
  return d.zugangscode;
}

/* Die Rolle kommt aus der Person im Betrieb (siehe wirksameRolle) — der
   Betriebsratscode gehört deshalb zu Person 2, die dort Betriebsrat ist. */
/* Seit Oktober 2026 gibt es Codes für Kundenrollen nur für einen
   eingerichteten Raum, und einrichten darf ihn nur der Betreiber
   (/api/bestand-anlegen). Sein Code entsteht deshalb zuerst; die übrigen
   unten, sobald der Raum steht. */
const CODE_BETREIBER = await zugangAnlegen("betreiber", null);

/* SI-P6 (Kundenraumschutz): Für einen bestehenden Kundenraum legt der Betreiber keine neuen Codes an. Erlaubt ist
   nur die Ersteinrichtung — das Fenster schließt, sobald sich eine Kundin oder ein Kunde im Raum anmeldet. Alle
   Kundencodes für „probe2“ entstehen deshalb gleich nach dem Einrichten des Raums als Vorrat, in der Reihenfolge
   ihres Gebrauchs; zugang() gibt sie danach aus. Jeder Block bekommt weiterhin einen eigenen, frischen Code. Wer
   hier einen Block mit neuem Code ergänzt, trägt ihn in VORRAT_BEDARF nach (sonst bricht zugang() mit Hinweis ab). */
/* A-3 (E-D1, Befund F-0): Ein Leitungscode ohne Person öffnet in einem neuen Betrieb keinen Zugang mehr — „probe2“
   entsteht über /api/bestand-anlegen und ist damit neu (server/lib/erstleitung.mjs, Regime-Marke). Die Leitungscodes
   gehören deshalb zur Leitungsperson 3 des Grundbestands (und des Scherbentests M1). */
const VORRAT_BEDARF = [
  ["leitung", 3], ["betriebsrat", 2], ["mitarbeiter", 0],      // Grundcodes (CODES)
  ["mitarbeiter", 0],                                           // S1 Stempeluhr
  ["leitung", 3],                                               // M1 Monatsscherben
  ["subplaner", "p1"],                                          // S4
  ["mitarbeiter", 0],                                           // S5
  /* S24-25: /einrichten prüft Existenz, Aktivstatus und Rolle. p2 startet als „planer“ (unterhalb von „leitung“,
     daher in M1 herabstufbar) und wird in M1 zu „mitarbeiter“ — so prüfen S6/S10/S11 weiterhin, dass wirksameRolle
     einen vorab ausgestellten höheren Code auf „mitarbeiter“ begrenzt. */
  ["planer", "p2"],                                             // S6 (vor Herabstufung in M1)
  ["mitarbeiter", 0],                                           // S8
  ["planer", "p2"],                                             // S10/S11 (vor Herabstufung in M1)
  ["mitarbeiter", "p3"],                                        // S11
];
const vorrat = new Map();
const vorratSchluessel = (rolle, person) => `${rolle}|${person === null ? "" : String(person)}`;
async function vorratAnlegen() {
  for (const [rolle, person] of VORRAT_BEDARF) {
    const k = vorratSchluessel(rolle, person);
    if (!vorrat.has(k)) vorrat.set(k, []);
    vorrat.get(k).push(await zugangAnlegen(rolle, person));
  }
}
/** Ein Kundencode für „probe2“ aus dem Vorrat (siehe oben). */
async function zugang(rolle, person) {
  const liste = vorrat.get(vorratSchluessel(rolle, person));
  if (!liste || !liste.length)
    throw new Error(`Kein Code „${rolle}“/${person} im Vorrat — VORRAT_BEDARF ergänzen (SI-P6: nach der ersten Kundenanmeldung legt der Betreiber keine neuen an).`);
  return liste.shift();
}

const anmelden = async (code) => {
  const a = await fetch(`${BASIS}/api/anmelden`, { method: "POST",
    headers: { "content-type": "application/json", ...herkunft() }, body: JSON.stringify({ zugangscode: code }) });
  const d = await a.json();
  if (!d.token) throw new Error(`Anmeldung fehlgeschlagen: ${JSON.stringify(d)}`);
  return d.token;
};
const lies = async (t) => {
  const a = await fetch(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${t}` } });
  return { status: a.status, ...(await a.json()) };
};
const schreib = async (t, bestand, etag) => {
  const a = await fetch(`${BASIS}/api/bestand`, { method: "PUT",
    headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
    body: JSON.stringify({ bestand, etag, durch: "Test" }) });
  return { status: a.status, ...(await a.json()) };
};

const ergebnisse = [];
const pruef = (name, bedingung, detail) => {
  ergebnisse.push({ name, ok: !!bedingung, detail });
  console.log(`${bedingung ? "  BESTANDEN" : "  FEHLGESCHLAGEN"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

/* --- Grundbestand: richtet der Betreiber ein --- */
const start = {
  version: 5, stand: 1,
  session: { mandantId: "m1", personId: 0, rolle: "kunde" },
  betreiber: { firma: "CENTRIC Software", iban: "DE00 1111 2222 3333" },
  rechnungen: [{ nr: "R-1", betrag: 199 }],
  tarife: [{ id: "pro", preis: 159 }],
  mandanten: [{
    id: "m1", name: "Probebetrieb", einheitLabel: "Wohnbereich",
    personen: [
      { id: 0, vorname: "Andrea", nachname: "Kern", rolle: "mitarbeiter", bereich: "e1",
        email: "andrea@probe.de", anschrift: "Musterweg 1", geburtstag: "1985-03-02",
        notfallkontakt: "Ehemann 0170-1234", wochenstunden: 38.5 },
      { id: 1, vorname: "Miriam", nachname: "Vogt", rolle: "mitarbeiter", bereich: "e1",
        email: "miriam@probe.de", anschrift: "Lindenallee 3", geburtstag: "1990-11-17",
        notfallkontakt: "Schwester 0171-9999", wochenstunden: 30 },
      { id: 2, vorname: "Britta", nachname: "Rat", rolle: "betriebsrat", bereich: "e1",
        email: "britta@probe.de", wochenstunden: 20 },
      { id: 3, vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", wochenstunden: 40 },
      /* S24-25: personengebundene Vorrats-Codes brauchen aktive Personen mit passender Startrolle (p2 wird in M1 herabgestuft). */
      { id: "p1", vorname: "Paula", nachname: "Kern", rolle: "subplaner", bereich: "e1", wochenstunden: 35 },
      { id: "p2", vorname: "Vera", nachname: "Vogt", rolle: "planer", bereich: "ALLE", wochenstunden: 30 },
      { id: "p3", vorname: "Pia", nachname: "Lenz", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 30 },
    ],
    abwesenheiten: [
      { id: "a1", personId: 1, art: "krank", von: "2026-08-10", bis: "2026-08-14",
        grund: "Bandscheibenvorfall", nachweis: "AU vom 10.08." },
    ],
    anfragen: [], nachrichten: [],
    /* S2: Stempel und Ist-Zeiten aus der Erstbefüllung (Import). Über das
       allgemeine Speichern legt seit WP-06 niemand mehr Stempel an. */
    erfassung: {
      "0|2026-09-01": { start: "06:01", ende: "14:05", bestaetigt: true, grund: "" },
      "1|2026-09-01": { start: "05:58", ende: "14:00", bestaetigt: true, grund: "Übergabe länger" },
    },
    einstempeln: {
      "0|2026-09-01": { start: "06:01", ende: "14:05", ortStart: "Am Einsatzort (12 m)", innerhalbStart: true },
      "1|2026-09-01": { start: "05:58", ortStart: "Abweichend, 3,2 km entfernt", innerhalbStart: false },
    },
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    einheiten: [{ id: "e1", name: "Wohnbereich 1" }],
  }],
};
const tBetreiberStart = await anmelden(CODE_BETREIBER);
const wAnlegen = await fetch(`${BASIS}/api/bestand-anlegen`, { method: "POST",
  headers: { authorization: `Bearer ${tBetreiberStart}`, "content-type": "application/json" },
  body: JSON.stringify({ bestand: RAUM, inhalt: start }) });
pruef("Betreiber richtet den Raum ein", wAnlegen.status === 200, `Status ${wAnlegen.status}`);
await vorratAnlegen();
const CODES = {
  leitung: await zugang("leitung", 3),
  betriebsrat: await zugang("betriebsrat", 2),
  mitarbeiter: await zugang("mitarbeiter", 0),
};
const tL = await anmelden(CODES.leitung);
const r0 = await lies(tL);
const w0 = await schreib(tL, r0.bestand, r0.etag);
pruef("Leitung darf schreiben", w0.status === 200, `Status ${w0.status}`);

/* --- Befund 1a: Betriebsrat darf nicht schreiben --- */
const tB = await anmelden(CODES.betriebsrat);
const rB = await lies(tB);
pruef("Betriebsrat darf lesen", rB.status === 200 && !!rB.bestand, `Status ${rB.status}`);
pruef("Server meldet Schreibumfang 'nein'", rB.schreiben === "nein", `schreiben=${rB.schreiben}`);
const wB = await schreib(tB, { ...rB.bestand, mandanten: [] }, rB.etag);
pruef("Betriebsrat kann den Betrieb NICHT leeren", wB.status === 403, `Status ${wB.status}`);

/* --- Befund 1b: der Klassiker — Bestand mit {} überschreiben --- */
const tM = await anmelden(CODES.mitarbeiter);
const rM = await lies(tM);
const wLeer = await schreib(tM, {}, rM.etag);
const nachLeer = await lies(tL);
pruef("Beschäftigte können den Betrieb NICHT leeren",
  Array.isArray(nachLeer.bestand.mandanten) && nachLeer.bestand.mandanten.length === 1,
  `mandanten=${(nachLeer.bestand.mandanten || []).length}, PUT-Status ${wLeer.status}`);

/* --- Befund 1c: Leseschutz für fremde Stammdaten --- */
const fremde = rM.bestand.mandanten[0].personen.find((p) => p.id === 1);
const eigene = rM.bestand.mandanten[0].personen.find((p) => p.id === 0);
pruef("Fremde Anschrift wird nicht ausgeliefert", fremde.anschrift === undefined,
  `anschrift=${JSON.stringify(fremde.anschrift)}`);
pruef("Fremdes Geburtsdatum wird nicht ausgeliefert", fremde.geburtstag === undefined);
pruef("Fremder Notfallkontakt wird nicht ausgeliefert", fremde.notfallkontakt === undefined);
pruef("Eigene Daten bleiben vollständig", eigene.anschrift === "Musterweg 1");
const abw = rM.bestand.mandanten[0].abwesenheiten[0];
pruef("Krankheitsgrund Dritter wird nicht ausgeliefert (Art. 9 DSGVO)",
  abw.grund === undefined && abw.nachweis === undefined && abw.art === "abwesend",
  `art=${abw.art}, grund=${JSON.stringify(abw.grund)}`);
pruef("Betreiberdaten verlassen den Server nicht",
  rM.bestand.betreiber === undefined && rM.bestand.rechnungen === undefined);

/* --- Befund 1d: Beschäftigte dürfen eigene Anträge stellen … --- */
const mitAntrag = JSON.parse(JSON.stringify(rM.bestand));
mitAntrag.mandanten[0].anfragen.push({ id: "an1", personId: 0, art: "urlaub", von: "2026-09-01" });
const wAntrag = await schreib(tM, mitAntrag, rM.etag);
const nachAntrag = await lies(tL);
pruef("Beschäftigte können einen eigenen Antrag stellen",
  wAntrag.status === 200 && nachAntrag.bestand.mandanten[0].anfragen.length === 1,
  `Status ${wAntrag.status}, Anträge ${nachAntrag.bestand.mandanten[0].anfragen.length}`);

/* --- … aber nicht sich selbst befördern oder Kollegen ändern --- */
const r2 = await lies(tM);
const boese = JSON.parse(JSON.stringify(r2.bestand));
boese.mandanten[0].personen = boese.mandanten[0].personen.map((p) =>
  p.id === 0 ? { ...p, rolle: "leitung", wochenstunden: 10 }
             : { ...p, nachname: "GEHACKT", email: "angreifer@example.com" });
boese.mandanten[0].dienstarten = [];
const wBoese = await schreib(tM, boese, r2.etag);
const danach = await lies(tL);
const mP = danach.bestand.mandanten[0];
pruef("Selbstbeförderung schlägt fehl", mP.personen[0].rolle === "mitarbeiter",
  `rolle=${mP.personen[0].rolle}`);
pruef("Eigene Wochenstunden bleiben unverändert", mP.personen[0].wochenstunden === 38.5,
  `wochenstunden=${mP.personen[0].wochenstunden}`);
pruef("Kollegin bleibt unverändert", mP.personen[1].nachname === "Vogt",
  `nachname=${mP.personen[1].nachname}`);
pruef("Kollegin behält ihre Adresse", mP.personen[1].email === "miriam@probe.de",
  `email=${mP.personen[1].email}`);
pruef("Krankheitsgrund wurde nicht durch das Lesen gelöscht",
  mP.abwesenheiten[0].grund === "Bandscheibenvorfall",
  `grund=${JSON.stringify(mP.abwesenheiten[0].grund)}`);
pruef("Dienstarten wurden nicht gelöscht", mP.dienstarten.length === 1,
  `dienstarten=${mP.dienstarten.length}`);
/* Seit 1e.3 liest die Leitung die Betreiberdaten nicht mehr — nachgesehen
   wird als Betreiber. */
const danachBetreiber = await lies(tBetreiberStart);
pruef("Betreiberdaten überlebten den Schreibvorgang",
  danachBetreiber.bestand.betreiber && danachBetreiber.bestand.betreiber.iban === "DE00 1111 2222 3333");
pruef("… und die Leitung bekommt sie nicht ausgeliefert", danach.bestand.betreiber === undefined);

/* --- Befund 3: Zugang sperren --- */
const sperr = await fetch(`${BASIS}/api/zugang-sperren`, { method: "POST",
  headers: { authorization: `Bearer ${tL}`, "content-type": "application/json" },
  body: JSON.stringify({ code: CODES.mitarbeiter }) });
const sperrD = await sperr.json();
pruef("Leitung kann einen Zugang sperren", sperr.status === 200 && sperrD.gesperrt === 1,
  JSON.stringify(sperrD));
const nachSperre = await fetch(`${BASIS}/api/anmelden`, { method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ zugangscode: CODES.mitarbeiter }) });
pruef("Gesperrter Code lässt keine Anmeldung mehr zu", nachSperre.status === 403,
  `Status ${nachSperre.status}`);
const altToken = await lies(tM);
pruef("Laufende Sitzung des gesperrten Zugangs ist beendet", altToken.status === 401,
  `Status ${altToken.status}`);
const sperrB = await fetch(`${BASIS}/api/zugang-sperren`, { method: "POST",
  headers: { authorization: `Bearer ${tB}`, "content-type": "application/json" },
  body: JSON.stringify({ code: CODES.leitung }) });
pruef("Betriebsrat darf keine Zugänge sperren", sperrB.status === 403, `Status ${sperrB.status}`);

/* --- Befund 2: kein freier Mailversand ---
   Bis Commit 4 nahm /zustellung/senden Aufträge mit Betreff und Text an —
   auch vom Betriebsrat — und prüfte nur, ob die personId im Betrieb steht.
   Seit Commit 4 nur Kennungen gespeicherter Mitteilungen, und der
   Betriebsrat stößt keinen Versand an (Einzelheiten: zustellung-rechte.mjs). */
const sendeAlt = (t) => fetch(`${BASIS}/zustellung/senden`, { method: "POST",
  headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
  body: JSON.stringify({ auftraege: [
    { id: "x1", personId: 0, betreff: "Intern", text: "Regulär" },
    { id: "x2", mail: "opfer@example.com", betreff: "Spam", text: "Fremd" },
  ] }) });
pruef("Freie Aufträge mit Betreff und Text werden nicht mehr angenommen", (await sendeAlt(tL)).status === 400);
const sendB = await fetch(`${BASIS}/zustellung/senden`, { method: "POST",
  headers: { authorization: `Bearer ${tB}`, "content-type": "application/json" },
  body: JSON.stringify({ nachrichten: ["x1"] }) });
pruef("Betriebsrat stößt keinen Versand an", sendB.status === 403, `Status ${sendB.status}`);



/* --- S1: Die Stempeluhr entscheidet auf dem Server ---
   Gestempelt wird heute: Seit Commit 1d.1 nimmt /api/stempeln keine
   künftigen und keine älteren Tage mehr an (zeiterfassung.mjs). */
{
  const heute = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const tS = await anmelden(await zugang("mitarbeiter", 0));
  /* Standort für den Wohnbereich hinterlegen (als Leitung) */
  const rL2 = await lies(tL);
  const bb = JSON.parse(JSON.stringify(rL2.bestand));
  bb.mandanten[0].standorte = [{ id: "st1", name: "Haupthaus",
    lat: 50.1109, lon: 8.6821, radius: 150 }];
  bb.mandanten[0].einheiten = [{ id: "e1", name: "Wohnbereich 1", standortId: "st1" }];
  bb.mandanten[0].personen = bb.mandanten[0].personen.map((p) => p.id === 0
    ? { ...p, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] } : p);
  /* Seit Geo V1 prüft der Server nur bei eingeschaltetem Betriebsschalter
     (Vorgabe aus, schalten darf die Leitung) und mit Genauigkeit der Messung. */
  bb.mandanten[0].einstellungen = { ...(bb.mandanten[0].einstellungen || {}), geoPruefung: true, geoPruefungBestaetigt: true };
  await schreib(tL, bb, rL2.etag);

  const stempel = async (art, lat, lon) => {
    const a = await fetch(`${BASIS}/api/stempeln`, { method: "POST",
      headers: { authorization: `Bearer ${tS}`, "content-type": "application/json" },
      body: JSON.stringify({ datum: heute, art, lat, lon, accuracy: 10 }) });
    return { status: a.status, ...(await a.json()) };
  };

  const amOrt = await stempel("start", 50.1110, 8.6822);
  pruef("Am Einsatzort wird als innerhalb erkannt",
    amOrt.status === 200 && amOrt.innerhalb === true && amOrt.geprueft === true,
    JSON.stringify({ innerhalb: amOrt.innerhalb, ort: amOrt.ort }));

  /* Ausstempeln aus Berlin, mit einem mitgeschickten Urteil „innerhalb".
     Seit Commit 1d.3 lässt sich am selben Tag nicht ein zweites Mal
     einstempeln — beide Prüfungen laufen deshalb über das Ausstempeln. */
  const gelogen = await fetch(`${BASIS}/api/stempeln`, { method: "POST",
    headers: { authorization: `Bearer ${tS}`, "content-type": "application/json" },
    body: JSON.stringify({ datum: heute, art: "ende",
      lat: 52.5200, lon: 13.4050, accuracy: 10, innerhalb: true, ort: "Am Einsatzort (0 m)" }) });
  const gelogenD = await gelogen.json();
  pruef("Weit entfernt wird als abweichend erkannt",
    gelogen.status === 200 && gelogenD.innerhalbEnde !== true && gelogenD.innerhalb === false,
    JSON.stringify({ innerhalb: gelogenD.innerhalb, ort: gelogenD.ort }));

  /* Der eigentliche Punkt: Der Client kann das Urteil nicht mitliefern. */
  pruef("Ein mitgeschicktes Urteil wird ignoriert",
    gelogenD.innerhalb === false,
    `innerhalb=${gelogenD.innerhalb} trotz innerhalb:true im Rumpf`);

  /* Und die Zeit kommt vom Server, nicht vom Gerät. */
  pruef("Die Uhrzeit stammt vom Server",
    typeof amOrt.zeit === "string" && /^\d{2}:\d{2}$/.test(amOrt.zeit),
    `zeit=${amOrt.zeit}`);

  /* Die Stempel stammen aus der Erstbefüllung (oben). Anlegen oder ändern
     über das allgemeine Speichern kann auch die Leitung nicht (WP-06). */
  const rL3 = await lies(tL);
  const bb2 = JSON.parse(JSON.stringify(rL3.bestand));
  bb2.mandanten[0].einstempeln = { ...bb2.mandanten[0].einstempeln,
    "1|2026-09-01": { ...bb2.mandanten[0].einstempeln["1|2026-09-01"], ortStart: "Am Einsatzort (5 m)", innerhalbStart: true },
    "0|2026-09-02": { start: "06:00", ende: "14:00" } };
  const wS2 = await schreib(tL, bb2, rL3.etag);
  pruef("S2: Leitung ändert oder erfindet keine Stempel über das Speichern (403)", wS2.status === 403,
    `Status ${wS2.status}`);

  /* Die Sitzung der Stempeluhr (tS) und der vorhandene Betriebsratscode:
     weitere Zugänge anzulegen, träfe die Bremse. */
  const tMs = tS;
  const tBs = await anmelden(CODES.betriebsrat);
  const eM = (await lies(tMs)).bestand.mandanten[0].einstempeln || {};
  pruef("S2: Mitarbeiter sieht den eigenen Stempel", !!eM["0|2026-09-01"] && eM["0|2026-09-01"].start === "06:01",
    JSON.stringify(Object.keys(eM)));
  pruef("S2: Mitarbeiter sieht den Stempel einer Kollegin nicht",
    eM["1|2026-09-01"] === undefined && !JSON.stringify(eM).includes("3,2 km"), JSON.stringify(Object.keys(eM)));
  const eB = (await lies(tBs)).bestand.mandanten[0].einstempeln || {};
  pruef("S2: Betriebsrat erhält keine Roh-Stempel", Object.keys(eB).length === 0, JSON.stringify(Object.keys(eB)));
  const eL = (await lies(tL)).bestand.mandanten[0].einstempeln || {};
  pruef("S2: Leitung sieht weiterhin alle Stempel", !!eL["0|2026-09-01"] && !!eL["1|2026-09-01"],
    JSON.stringify(Object.keys(eL)));

  const fM = (await lies(tMs)).bestand.mandanten[0].erfassung || {};
  pruef("S2: Mitarbeiter sieht die eigene Erfassung", !!fM["0|2026-09-01"] && fM["0|2026-09-01"].ende === "14:05",
    JSON.stringify(Object.keys(fM)));
  pruef("S2: Mitarbeiter sieht die Erfassung einer Kollegin nicht",
    fM["1|2026-09-01"] === undefined && !JSON.stringify(fM).includes("Übergabe"), JSON.stringify(Object.keys(fM)));
  const fB = (await lies(tBs)).bestand.mandanten[0].erfassung || {};
  pruef("S2: Betriebsrat erhält keine personenbezogene Erfassung", Object.keys(fB).length === 0, JSON.stringify(Object.keys(fB)));
  const fL = (await lies(tL)).bestand.mandanten[0].erfassung || {};
  pruef("S2: Leitung sieht die Erfassung unverändert", !!fL["0|2026-09-01"] && !!fL["1|2026-09-01"],
    JSON.stringify(Object.keys(fL)));

  /* Speichert eine beschäftigte Person ihre gefilterte Sicht zurück, darf
     das fremde Stempel und fremde Erfassung nicht löschen. */
  const rMs = await lies(tMs);
  const wM = await schreib(tMs, rMs.bestand, rMs.etag);
  const nachher = (await lies(tL)).bestand.mandanten[0].einstempeln || {};
  const fNachher = (await lies(tL)).bestand.mandanten[0].erfassung || {};
  pruef("S2: Speichern einer gefilterten Sicht löscht keine fremde Erfassung",
    wM.status === 200 && !!fNachher["1|2026-09-01"] && fNachher["1|2026-09-01"].grund === "Übergabe länger",
    `Status ${wM.status}, ${JSON.stringify(Object.keys(fNachher))}`);
  pruef("S2: Speichern einer gefilterten Sicht löscht keine fremden Stempel",
    wM.status === 200 && !!nachher["1|2026-09-01"] && !!nachher["0|2026-09-01"],
    `Status ${wM.status}, ${JSON.stringify(Object.keys(nachher))}`);
}


/* ==========================================================================
   M1 — Monatsscherben am laufenden Dienst
   ========================================================================== */
{
  const raumBasis = { version: 6, stand: 1,
    session: { mandantId: "m1", personId: "p1", rolle: "kunde" },
    mandanten: [{ id: "m1", name: "Scherbentest", einheitLabel: "Wohnbereich",
      einheiten: [{ id: "e1", name: "WB 1" }, { id: "e2", name: "WB 2" }],
      /* Mit Zeiten: Die Selbstplanung (S11) prüft den Eintrag auch auf dem Server und braucht Beginn und Ende. */
      dienstarten: [{ id: "F", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "S", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
      personen: [
        { id: "p1", nachname: "Kern", rolle: "subplaner",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p2", nachname: "Vogt", rolle: "mitarbeiter",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
        { id: "p3", nachname: "Lenz", rolle: "mitarbeiter",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        /* Person 0 und 1 bleiben im Betrieb: Wer entfernt und wieder eingetragen wird, verliert seine Codes (S1),
           und S5 ff. melden sich mit den vorab angelegten Codes an. */
        { id: 0, nachname: "Kern", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: 1, nachname: "Vogt", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        /* Die Leitungsperson der Leitungscodes (A-3, siehe VORRAT_BEDARF) bleibt im Betrieb. */
        { id: 3, nachname: "Leitung", rolle: "leitung", bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abweichungen: {}, erfassung: {}, einstempeln: {},
      anfragen: [], nachrichten: [] }] };

  const tS1 = await anmelden(await zugang("leitung", 3));
  /* Stempel sind Belege (WP-06): Auch ein vollständig neu geschriebener
     Bestand übernimmt sie unverändert — ohne sie wäre das ein Löschen (403). */
  {
    const vorher = (await lies(tS1)).bestand.mandanten[0];
    raumBasis.mandanten[0].einstempeln = vorher.einstempeln || {};
    raumBasis.mandanten[0].erfassung = Object.fromEntries(Object.entries(vorher.erfassung || {})
      .filter(([k]) => k in (vorher.einstempeln || {})));
  }
  /* B-9-1: ohne ETag wird auf vorhandenem Bestand nicht geschrieben. */
  const w = await schreib(tS1, raumBasis, (await lies(tS1)).etag);
  pruef("Ein Bestand lässt sich zerlegt schreiben", w.status === 200, `Status ${w.status}`);

  const gelesen = await lies(tS1);
  pruef("Zerlegt geschrieben, vollständig gelesen",
    gelesen.status === 200 && gelesen.bestand.mandanten[0].personen.length === 6);
  pruef("Der Stand ist eine fortlaufende Zahl",
    /^\d+$/.test(String(gelesen.etag)), `etag=${gelesen.etag}`);

  /* --- Zwei Planer, zwei Monate: keine Kollision mehr --- */
  const standVorher = gelesen.etag;
  const planerA = JSON.parse(JSON.stringify(gelesen.bestand));
  planerA.mandanten[0].abweichungen["p1|2026-08-10"] = "F";
  const planerB = JSON.parse(JSON.stringify(gelesen.bestand));
  planerB.mandanten[0].abweichungen["p2|2026-09-15"] = "S";

  const wA = await schreib(tS1, planerA, standVorher);
  pruef("Planer A schreibt den August", wA.status === 200, `Status ${wA.status}`);

  /* Planer B schickt denselben, inzwischen veralteten Stand mit. */
  const wB = await schreib(tS1, planerB, standVorher);
  pruef("Planer B schreibt den September gegen einen veralteten Stand",
    wB.status === 200,
    wB.status === 200 ? "" : `Status ${wB.status} · Streit: ${JSON.stringify(wB.monate)}`
      + ` · Kern betroffen: ${wB.kernBetroffen}`);

  const danach2 = await lies(tS1);
  const abw = danach2.bestand.mandanten[0].abweichungen;
  pruef("Beide Eintragungen sind erhalten",
    abw["p1|2026-08-10"] === "F" && abw["p2|2026-09-15"] === "S",
    JSON.stringify(abw));

  /* --- Derselbe Monat bleibt ein Konflikt, mit Angabe des Monats --- */
  const standJetzt = danach2.etag;
  const c1 = JSON.parse(JSON.stringify(danach2.bestand));
  c1.mandanten[0].abweichungen["p1|2026-10-05"] = "F";
  await schreib(tS1, c1, standJetzt);
  const c2 = JSON.parse(JSON.stringify(danach2.bestand));
  c2.mandanten[0].abweichungen["p2|2026-10-06"] = "S";
  const wKonflikt = await schreib(tS1, c2, standJetzt);
  pruef("Derselbe Monat gibt weiterhin einen Konflikt",
    wKonflikt.status === 409, `Status ${wKonflikt.status}`);
  pruef("Die Konfliktmeldung nennt den Monat",
    Array.isArray(wKonflikt.monate) && wKonflikt.monate.includes("2026-10"),
    JSON.stringify(wKonflikt.monate));
}

/* Code der Person p1 (S4, wiederverwendet in S11). */
let CODE_P1 = null;

/* --- S4: Die Schichtverantwortung schreibt nur den eigenen Bereich --- */
{
  /* Der Code bleibt für S11 (RB-2): dort trägt p1 die Rolle Planung — kein weiterer Code, die Bremse für
     /einrichten (20 je 10 Minuten) bleibt unberührt. */
  CODE_P1 = await zugang("subplaner", "p1");
  const tSub = await anmelden(CODE_P1);
  const r = await lies(tSub);
  pruef("Schichtverantwortung darf lesen", r.status === 200, `Status ${r.status}`);

  /* Eigener Bereich: p1 gehört zu e1 */
  const eigen = JSON.parse(JSON.stringify(r.bestand));
  eigen.mandanten[0].abweichungen["p1|2026-11-03"] = "F";
  const wEigen = await schreib(tSub, eigen, r.etag);
  pruef("Im eigenen Bereich darf sie planen", wEigen.status === 200,
    `Status ${wEigen.status} ${wEigen.text || ""}`);

  /* Fremder Bereich: p2 gehört zu e2 */
  const r2b = await lies(tSub);
  const fremd = JSON.parse(JSON.stringify(r2b.bestand));
  fremd.mandanten[0].abweichungen["p2|2026-11-04"] = "S";
  const wFremd = await schreib(tSub, fremd, r2b.etag);
  pruef("Im fremden Bereich nicht", wFremd.status === 403,
    `Status ${wFremd.status} — ${wFremd.text || ""}`);

  /* Stammdaten sind der Leitung vorbehalten */
  const r3 = await lies(tSub);
  const stamm = JSON.parse(JSON.stringify(r3.bestand));
  stamm.mandanten[0].dienstarten.push({ id: "N", kurz: "N" });
  const wStamm = await schreib(tSub, stamm, r3.etag);
  pruef("Dienstarten darf sie nicht anlegen", wStamm.status === 403,
    `Status ${wStamm.status} — ${wStamm.text || ""}`);

  /* Anträge fremder Bereiche entscheidet die Leitung. Bis Oktober 2026
     stand hier als „eigener Bereich" der Antrag der Schichtverantwortung
     selbst (p1) — sie genehmigte sich den eigenen Urlaub. Jetzt gehört der
     Antrag p3, einer Beschäftigten in e1; der eigene wird abgewiesen. */
  const rL4 = await lies(tL);
  const bL4 = JSON.parse(JSON.stringify(rL4.bestand));
  if (!bL4.mandanten[0].personen.some((p) => p.id === "p3"))
    bL4.mandanten[0].personen = [...bL4.mandanten[0].personen,
      { id: "p3", nachname: "Lenz", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }];
  bL4.mandanten[0].anfragen = [...(bL4.mandanten[0].anfragen || []),
    { id: "s4-fremd", personId: "p2", art: "urlaub", von: "2026-11-20", bis: "2026-11-20", status: "offen" },
    { id: "s4-eigen", personId: "p3", art: "urlaub", von: "2026-11-21", bis: "2026-11-21", status: "offen" },
    { id: "s4-selbst", personId: "p1", art: "urlaub", von: "2026-11-22", bis: "2026-11-22", status: "offen" }];
  await schreib(tL, bL4, rL4.etag);
  const r4 = await lies(tSub);
  const g = JSON.parse(JSON.stringify(r4.bestand));
  /* Seit 1e.2 sieht die Schichtverantwortung den fremden Antrag nicht —
     der Angriff schleust ihn genehmigt ein. */
  const s4fremd = (await lies(tL)).bestand.mandanten[0].anfragen.find((a) => a.id === "s4-fremd");
  pruef("Den Antrag aus dem fremden Bereich sieht sie nicht", !g.mandanten[0].anfragen.some((a) => a.id === "s4-fremd"));
  g.mandanten[0].anfragen.push({ ...s4fremd, status: "genehmigt" });
  const wFremdA = await schreib(tSub, g, r4.etag);
  pruef("Einen Antrag aus dem fremden Bereich darf sie nicht entscheiden", wFremdA.status === 403,
    `Status ${wFremdA.status} — ${wFremdA.text || ""}`);
  const r5 = await lies(tSub);
  const h = JSON.parse(JSON.stringify(r5.bestand));
  h.mandanten[0].anfragen = h.mandanten[0].anfragen.map((a) => a.id === "s4-eigen" ? { ...a, status: "genehmigt" } : a);
  const wEigenA = await schreib(tSub, h, r5.etag);
  pruef("Einen Antrag aus dem eigenen Bereich schon", wEigenA.status === 200,
    `Status ${wEigenA.status} — ${wEigenA.text || ""}`);
  const r6 = await lies(tSub);
  const s6 = JSON.parse(JSON.stringify(r6.bestand));
  s6.mandanten[0].anfragen = s6.mandanten[0].anfragen.map((a) => a.id === "s4-selbst" ? { ...a, status: "genehmigt" } : a);
  const wSelbst = await schreib(tSub, s6, r6.etag);
  pruef("Den eigenen Antrag genehmigt sie sich nicht selbst", wSelbst.status === 403,
    `Status ${wSelbst.status} — ${wSelbst.text || ""}`);
}

/* --- S5: Beschäftigte schreiben nur ihre eigenen Einträge ---

   Bis September 2026 nahm der Server die „eigenen Felder" im Ganzen an —
   ein Beschäftigten-Token konnte die Zeiterfassung jeder anderen Person
   überschreiben und fremde Anträge mit Status „genehmigt" anlegen. */
{
  /* Tage relativ zum Berliner Heute: S1 stempelt Person 0 HEUTE; ein fester „künftiger" Tag (bis 30.11.2026:
     „2026-12-01") fiel am 01.12.2026 auf den gestempelten Tag, und die Stempel-Integrität wies das Speichern zu Recht
     ab (403 STEMPEL_UNVERAENDERLICH). Deshalb hier nur Tage ab morgen. */
  const heuteS5 = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const tagS5 = (n) => { const d = new Date(`${heuteS5}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const [KUENFTIG, URLAUB_F, URLAUB_E, WUNSCH, AUSSCHR] = [tagS5(7), tagS5(8), tagS5(9), tagS5(10), tagS5(16)];
  const tM0 = await anmelden(await zugang("mitarbeiter", 0));
  const r = await lies(tM0);
  const b = JSON.parse(JSON.stringify(r.bestand));
  const m = b.mandanten[0];
  m.erfassung = { ...(m.erfassung || {}), [`1|${KUENFTIG}`]: { von: "06:00", bis: "23:00" },
    [`0|${KUENFTIG}`]: { von: "06:00", bis: "14:00" } };
  m.anfragen = [...(m.anfragen || []),
    { id: "s5-fremd", personId: 1, art: "urlaub", von: URLAUB_F, bis: URLAUB_F, status: "genehmigt" },
    { id: "s5-eigen", personId: 0, art: "urlaub", von: URLAUB_E, bis: URLAUB_E, status: "genehmigt" }];
  m.wuensche = [...(m.wuensche || []), { id: "s5-w1", personId: 1, datum: WUNSCH, art: "moechte" },
    { id: "s5-w0", personId: 0, datum: WUNSCH, art: "moechte" }];
  const w = await schreib(tM0, b, r.etag);
  pruef("Beschäftigte dürfen ihre eigenen Einträge schreiben", w.status === 200, `Status ${w.status}`);

  const n = (await lies(tL)).bestand.mandanten[0];
  /* Seit Commit 1d.1: eine rohe eigene Zeit für einen künftigen Tag, mit
     fremden Feldern, ist keine zulässige Selbstauskunft (zeiterfassung.mjs). */
  pruef("Eigene Rohzeit für einen künftigen Tag ist verworfen", !(n.erfassung || {})[`0|${KUENFTIG}`]);
  pruef("Fremde Zeiterfassung ist nicht gespeichert", !(n.erfassung || {})[`1|${KUENFTIG}`]);
  pruef("Fremder Antrag ist verworfen", !(n.anfragen || []).some((a) => a.id === "s5-fremd"));
  const eigen = (n.anfragen || []).find((a) => a.id === "s5-eigen");
  pruef("Eigener Antrag ist angelegt", !!eigen);
  pruef("… aber nicht selbst genehmigt", eigen && eigen.status === "offen", eigen && eigen.status);
  pruef("Eigener Wunsch gespeichert, fremder nicht",
    (n.wuensche || []).some((x) => x.id === "s5-w0") && !(n.wuensche || []).some((x) => x.id === "s5-w1"));

  /* Bewerbung auf eine offene Schicht muss weiterhin ankommen. */
  const rL = await lies(tL);
  const bL = JSON.parse(JSON.stringify(rL.bestand));
  bL.mandanten[0].ausschreibungen = [{ id: "s5-as", datum: AUSSCHR, dienstId: "F", status: "offen", bewerbungen: [] }];
  await schreib(tL, bL, rL.etag);
  const r2 = await lies(tM0);
  const b2 = JSON.parse(JSON.stringify(r2.bestand));
  b2.mandanten[0].ausschreibungen = b2.mandanten[0].ausschreibungen.map((a) => a.id !== "s5-as" ? a
    : { ...a, status: "vergeben", bewerbungen: [{ personId: 0, zeit: "x" }, { personId: 1, zeit: "y" }] });
  const w2 = await schreib(tM0, b2, r2.etag);
  const as = ((await lies(tL)).bestand.mandanten[0].ausschreibungen || []).find((a) => a.id === "s5-as");
  pruef("Eigene Bewerbung kommt an", w2.status === 200 && as && as.bewerbungen.some((x) => x.personId === 0));
  pruef("Fremde Bewerbung und Status der Ausschreibung nicht",
    as && !as.bewerbungen.some((x) => x.personId === 1) && as.status === "offen", as && as.status);
}

/* --- S6: Die Person bestimmt die Rolle, nicht der Code --- */
{
  /* p2 ist im Betrieb „mitarbeiter" (herabgestuft in M1). Ein vorab ausgestellter
     Code „planer" für sie gibt trotzdem nur den Umfang einer Beschäftigten;
     ein neuer Code „leitung" für sie wird von /einrichten (S24-25) abgewiesen (409). */
  const tX = await anmelden(await zugang("planer", "p2"));
  const rX = await lies(tX);
  pruef(`Code „planer" für eine beschäftigte Person: Rolle kommt aus dem Betrieb`,
    rX.rolle === "mitarbeiter" && rX.schreiben === "eigenes", `rolle=${rX.rolle} schreiben=${rX.schreiben}`);
  pruef("… und sieht keine privaten Felder anderer",
    !(rX.bestand.mandanten[0].personen.find((p) => p.id === "p1") || {}).anschrift);
  const bX = JSON.parse(JSON.stringify(rX.bestand));
  bX.mandanten[0].dienstarten = [...(bX.mandanten[0].dienstarten || []), { id: "S6", kurz: "S6" }];
  const wX = await schreib(tX, bX, rX.etag);
  const nachX = (await lies(tL)).bestand.mandanten[0].dienstarten || [];
  pruef("… und kann keine Dienstart anlegen", !nachX.some((d) => d.id === "S6"), `Status ${wX.status}`);
  const vX = await fetch(`${BASIS}/api/vollausgabe`, { headers: { authorization: `Bearer ${tX}` } });
  pruef("… und keine Vollausgabe ziehen", vX.status === 403, `Status ${vX.status}`);

  /* Ein neuer Code „leitung“ für die beschäftigte Person p2 wird von /einrichten abgewiesen (409, s24-25-starten-einrichten.test.js;
     kein zusätzlicher /einrichten-Aufruf hier, um die globale 20/10-min-Bremse in rechte.mjs nicht auszulösen). */

  /* Ein Code ohne Person bleibt bei der Rolle des Codes. */
  const rL = await lies(tL);
  pruef(`Code „leitung" ohne Person bleibt Leitung`, rL.rolle === "leitung" && rL.schreiben === "voll");
}

/* --- S7: Beschäftigten-Codes brauchen eine Person --- */
{
  for (const rolle of ["mitarbeiter", "subplaner"]) {
    const a = await fetch(`${BASIS}/einrichten`, { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verwaltung: GEHEIM, name: "Probebetrieb", bestand: RAUM, rolle, person: null, betrieb: 0 }) });
    const d = await a.json();
    pruef(`Code „${rolle}" ohne Person wird nicht ausgestellt`, a.status === 400 && !d.zugangscode, `Status ${a.status}`);
  }
}

/* Ein Betreiberzugang, den sich S8 und S9 teilen — jeder weitere
   Zugang zählt gegen die Bremse. */
let tBetreiber = null;

/* --- S8: Negativprüfungen aus der Sicherheitscheckliste ---

   Token-Manipulation, abgemeldete Sitzung, Rollen gegen Betreiber- und
   Leitungsendpunkte, Rumpfgrenzen, Löschkonzept. Jede geschlossene Lücke
   bekommt hier ihren Regressionstest. */
{
  const kopf = (t) => ({ authorization: `Bearer ${t}`, "content-type": "application/json" });
  const post = (pf, t, body) => fetch(`${BASIS}/api/${pf}`, { method: "POST", headers: kopf(t), body });

  const schrott = await fetch(`${BASIS}/api/bestand`, { headers: kopf("a".repeat(43)) });
  pruef("Erfundenes Sitzungsmerkmal wird abgewiesen", schrott.status === 401, `Status ${schrott.status}`);

  /* Ein früherer Block zieht alle Codes des Betriebs zurück — hier
     deshalb ein frischer. */
  const codeM8 = await zugang("mitarbeiter", 0);
  const tAb = await anmelden(codeM8);
  await post("abmelden", tAb, "{}");
  const nachAb = await fetch(`${BASIS}/api/bestand`, { headers: kopf(tAb) });
  pruef("Nach dem Abmelden ist das Merkmal wertlos", nachAb.status === 401, `Status ${nachAb.status}`);

  const tM8 = await anmelden(codeM8);
  for (const [pf, body] of [["zugaenge", '{"bestand":"x","eintraege":[{"rolle":"leitung"}]}'],
    ["bestand-anlegen", '{"bestand":"x","inhalt":{"mandanten":[]}}'],
    ["raum-loeschen", '{"bestand":"probe2","bestaetigung":"probe2"}'],
    ["wiederherstellen", '{"marke":"2026-01-01-00-00-00"}'],
    ["sicherungsschluessel", '{"tage":30}'],
    ["zugang-sperren", '{"alleDesBetriebs":true}']]) {
    const a = await post(pf, tM8, body);
    pruef(`Beschäftigte gegen /api/${pf}: abgewiesen`, a.status === 403, `Status ${a.status}`);
  }
  const tL8 = tL;
  for (const pf of ["zugaenge", "bestand-anlegen", "raum-loeschen"]) {
    const a = await post(pf, tL8, '{"bestand":"probe2","bestaetigung":"probe2","eintraege":[],"inhalt":{}}');
    pruef(`Leitung gegen Betreiberendpunkt /api/${pf}: abgewiesen`, a.status === 403, `Status ${a.status}`);
  }

  const kaputt = await post("bestand", tL8, "{ dies ist kein json");
  pruef("Kaputtes JSON gibt 400, keinen Serverfehler", kaputt.status === 400, `Status ${kaputt.status}`);
  const riesig = await fetch(`${BASIS}/api/bestand`, { method: "PUT", headers: kopf(tL8),
    body: JSON.stringify({ bestand: { notiz: "x".repeat(6 * 1024 * 1024 + 10) }, etag: null }) });
  pruef("Ein Rumpf über sechs Megabyte gibt 413", riesig.status === 413, `Status ${riesig.status}`);

  /* Löschkonzept: Ein Betreiber löscht einen Raum vollständig. */
  const tBetr = await anmelden(CODE_BETREIBER);
  tBetreiber = tBetr;
  /* W14: Vorschau holen und genau mit ihrer Bestätigung löschen. */
  const raumWeg = async (t, raum) => {
    const v = await (await fetch(`${BASIS}/api/raum-loeschen-vorschau?bestand=${raum}`, { headers: kopf(t) })).json().catch(() => ({}));
    return post("raum-loeschen", t, JSON.stringify({ bestand: raum, bestaetigung: v.bestaetigung, vorschau: v.stand }));
  };
  const raum = `probe-loesch-${Date.now().toString(36)}`;
  const anlegen = await post("bestand-anlegen", tBetr, JSON.stringify({ bestand: raum,
    inhalt: { version: 5, stand: 1, mandanten: [{ id: "m1", name: "Wegwerf", personen: [], dienstarten: [], einheiten: [] }] } }));
  pruef("Betreiber legt einen Wegwerfraum an", anlegen.status === 200, `Status ${anlegen.status}`);
  const ohne = await post("raum-loeschen", tBetr, JSON.stringify({ bestand: raum }));
  pruef("Löschen ohne wiederholten Namen wird abgewiesen", ohne.status === 400, `Status ${ohne.status}`);
  const eigen = await post("raum-loeschen", tBetr, JSON.stringify({ bestand: "probe2", bestaetigung: "probe2" }));
  pruef("Der eigene Raum lässt sich nicht löschen", eigen.status === 400, `Status ${eigen.status}`);
  const blind = await post("raum-loeschen", tBetr, JSON.stringify({ bestand: raum, bestaetigung: raum }));
  pruef("Löschen ohne Vorschau wird abgewiesen", blind.status === 409, `Status ${blind.status}`);
  const weg = await raumWeg(tBetr, raum);
  const wegD = await weg.json().catch(() => ({}));
  pruef("Wegwerfraum gelöscht", weg.status === 200 && wegD.geloescht >= 1, `Status ${weg.status}, ${wegD.geloescht} Einträge`);
  const wieder = await post("bestand-anlegen", tBetr, JSON.stringify({ bestand: raum,
    inhalt: { version: 5, stand: 1, mandanten: [{ id: "m1", name: "Wegwerf", personen: [], dienstarten: [], einheiten: [] }] } }));
  pruef("Danach ist der Raum frei", wieder.status === 200, `Status ${wieder.status}`);
  await raumWeg(tBetr, raum);

  /* Ein Selbststart verschwindet mit seinem Raum auch aus der Nachfassliste.

     Bis hierher blieb der Vermerk stehen: Die Konsole zeigte einen
     gelöschten Testbetrieb weiter unter „Selbststarts", mit Zugangszahl
     und Ablaufdatum, als gäbe es ihn noch. */
  /* SELBSTSTART-1 (Option B): Die öffentliche Anlage (POST /starten) ist ohne freigegebenen Rechtstextstand geschlossen, auch bei
     CENTRIC_SELBSTSTART=true — so läuft jedes Bild und jeder Server ohne Vorlauf. Dann ist das Soll: 403, und es entsteht nichts
     (keine neue Zeile in der Nachfassliste). Der Abschnitt zum Löschen eines Selbststarts braucht einen Selbststart; er läuft nur,
     wenn der Server die Anlage anbietet (lokaler Prüfserver mit Vorlauf, CENTRIC_PRUEF_ANLAGE=offen in serverlauf.mjs). Sonst
     steht er als ÜBERSPRUNGEN im Protokoll; abgedeckt ist er serverseitig durch pruefungen/selbststart-vollstaendig.test.js (F)
     und pruefungen/selbststart-abbruch.test.js. */
  const lageVor = await (await fetch(`${BASIS}/lage?tage=7`, { headers: kopf(tBetr) })).json();
  const selbst = await fetch(`${BASIS}/starten`, { method: "POST",
    headers: { "content-type": "application/json", ...herkunft() },
    body: JSON.stringify({ name: "Wegwerf Selbststart", branche: "sonstige", land: "HE",
      einwilligung: { stand: STAND_PRUEFUNG, texte: ["agb", "datenschutz"] } }) });
  const selbstD = await selbst.json().catch(() => ({}));
  const anlageOffen = selbst.status === 200 && !!selbstD.raum;
  if (!anlageOffen) {
    /* Geschlossen (403) ist nur das Soll, solange im Code nichts freigegeben ist. Ist ein Stand freigegeben, muss der Selbststart
       mit genau diesem Stand gelingen: 400/409 (Zustimmung abgelehnt, Stand passt nicht) und jedes andere Ergebnis sind Fehler. */
    pruef("Selbststart ohne Rechtstextfreigabe: geschlossen (403), es entsteht nichts",
      FREIGEGEBENER_STAND === null && selbst.status === 403 && !selbstD.raum,
      FREIGEGEBENER_STAND === null ? `Status ${selbst.status}`
        : `Stand ${FREIGEGEBENER_STAND} ist freigegeben, der Selbststart sollte gelingen; Status ${selbst.status} ${selbstD.code || selbstD.fehler || ""}`);
    const lageNach = await (await fetch(`${BASIS}/lage?tage=7`, { headers: kopf(tBetr) })).json();
    pruef("Die Nachfassliste ist unverändert", (lageNach.selbststarts || []).length === (lageVor.selbststarts || []).length);
    console.log("  ÜBERSPRUNGEN  Selbststart löschen (Anlage geschlossen; serverseitig durch selbststart-vollstaendig.test.js F gedeckt)");
  }

  /* Eine zweite Betreibersitzung in einem eigenen Raum: Die Bremse zählt
     je Raum der Sitzung zehn Aufrufe in zehn Minuten, und „probe2" hat
     davon schon einige verbraucht. */
  const betr2 = await (await fetch(`${BASIS}/einrichten`, { method: "POST",
    headers: { "content-type": "application/json", ...herkunft() },
    body: JSON.stringify({ verwaltung: GEHEIM, name: "Zweite Konsole", bestand: "probe-betr2",
      rolle: "betreiber", person: null, betrieb: 0 }) })).json();
  const tBetr2 = await anmelden(betr2.zugangscode);
  if (anlageOffen) {
    const lage1 = await (await fetch(`${BASIS}/lage?tage=7`, { headers: kopf(tBetr) })).json();
    pruef("Er steht in der Nachfassliste", (lage1.selbststarts || []).some((s) => s.raum === selbstD.raum));
    /* W60 (Review Opus): Gegenprobe zur Reihenfolge in daten.mjs — solange der t-Raum belegt ist, antwortet der Server 409
       („belegt“) und nicht 400 (Vorsilbe). Erst dadurch beweist die 400 unten, dass der Raum frei ist. */
    const selbstBelegt = await post("bestand-anlegen", tBetr2, JSON.stringify({ bestand: selbstD.raum,
      inhalt: { version: 5, stand: 1, mandanten: [{ id: "m-frei", name: "Frei" }] } }));
    pruef("Solange belegt: 409 vor der Kennungsprüfung", selbstBelegt.status === 409, `Status ${selbstBelegt.status}`);
    const selbstWeg = await raumWeg(tBetr2, selbstD.raum);
    const selbstWegD = await selbstWeg.json().catch(() => ({}));
    pruef("Der Testbetrieb lässt sich als Raum löschen", selbstWeg.status === 200 && selbstWegD.geloescht >= 1,
      `Status ${selbstWeg.status}, ${selbstWegD.geloescht} Einträge`);
    const lage2 = await (await fetch(`${BASIS}/lage?tage=7`, { headers: kopf(tBetr) })).json();
    pruef("Danach fehlt er in der Nachfassliste", !(lage2.selbststarts || []).some((s) => s.raum === selbstD.raum));
    const selbstCode = (selbstD.zugaenge || [])[0]?.code;
    const selbstAnm = await fetch(`${BASIS}/api/anmelden`, { method: "POST",
      headers: { "content-type": "application/json", ...herkunft() },
      body: JSON.stringify({ zugangscode: selbstCode }) });
    pruef("Seine Zugangscodes führen ins Leere", selbstAnm.status === 401, `Status ${selbstAnm.status}`);
    const selbstFrei = await post("bestand-anlegen", tBetr2, JSON.stringify({ bestand: selbstD.raum,
      inhalt: { version: 5, stand: 1, mandanten: [{ id: "m-frei", name: "Frei" }] } }));
    /* W60: Seit S-7/Review W14 I-1 (8c1d9652, raumkennung.mjs) nimmt der Server die Vorsilbe „t-“ von außen nie an (400). Der
       Server prüft „belegt“ (409) VOR der Kennung: 400 mit dem Grund der Vorsilbe heißt also, der Raum ist frei. */
    const selbstFreiD = await selbstFrei.json().catch(() => ({}));
    pruef("Und der Raum ist wieder frei (nicht belegt; „t-“ bleibt dem Selbststart vorbehalten)",
      selbstFrei.status === 400 && /Vorsilbe „t-“/.test(String(selbstFreiD.fehler || "")),
      `Status ${selbstFrei.status} ${selbstFreiD.fehler || ""}`);
    await raumWeg(tBetr2, selbstD.raum);

  }

  /* Sperren über die öffentliche Demo-Kennung und die gekürzte Kennung —
     wer darf das, und über welche Räume hinweg?

     Die Leitung eines Hauses darf nicht die Demozugänge eines anderen
     Raums abschalten, auch wenn sie deren Kennung von der Startseite
     kennt. Der Betreiber darf es — über beide Kennungen. */
  const demoAnlegen = async (betrieb) => (await (await fetch(`${BASIS}/einrichten`, { method: "POST",
    headers: { "content-type": "application/json", ...herkunft() },
    body: JSON.stringify({ verwaltung: GEHEIM, name: "Fremder Demobetrieb", bestand: "demo-fremd",
      rolle: "leitung", betrieb, demo: true, gruppe: "Prüfung" }) })).json());
  /* Codes gibt es nur für einen eingerichteten Raum (seit Oktober 2026). */
  /* „demo-“ entsteht nur mit der Vorlage „demo“ (die drei Demo-Kennungen). */
  await post("bestand-anlegen", tBetr2, JSON.stringify({ bestand: "demo-fremd", vorlage: "demo",
    inhalt: { version: 5, stand: 1, mandanten: [{ id: "m-nordwacht", name: "F0" }, { id: "m-lindenhof", name: "F1" },
      { id: "m-steinbach", name: "F2" }] } }));
  const dA = await demoAnlegen(0);
  const dB = await demoAnlegen(1);
  pruef("Zwei Demozugänge in einem fremden Raum angelegt", !!dA.zugangscode && !!dB.zugangscode,
    dA.fehler || dB.fehler || "");
  const demosL = (await (await fetch(`${BASIS}/api/demos`, { headers: herkunft() })).json()).demos || [];
  const fremdA = demosL.find((d) => d.bestand === "demo-fremd" && d.betrieb === 0);
  const fremdB = demosL.find((d) => d.bestand === "demo-fremd" && d.betrieb === 1);
  pruef("Beide stehen in der öffentlichen Liste", !!fremdA && !!fremdB);
  const leitungFremd = await post("zugang-sperren", tL, JSON.stringify({ id: fremdA?.id }));
  const leitungFremdD = await leitungFremd.json().catch(() => ({}));
  pruef("Leitung sperrt keinen Demozugang eines fremden Raums",
    leitungFremd.status === 200 && leitungFremdD.gesperrt === 0, JSON.stringify(leitungFremdD));
  const betreiberId = await post("zugang-sperren", tBetr2, JSON.stringify({ id: fremdA?.id }));
  const betreiberIdD = await betreiberId.json().catch(() => ({}));
  pruef("Betreiber sperrt ihn über die Demo-Kennung",
    betreiberId.status === 200 && betreiberIdD.gesperrt === 1, JSON.stringify(betreiberIdD));
  const ue = await (await fetch(`${BASIS}/einrichten/uebersicht?bestand=demo-fremd`,
    { headers: { authorization: `Bearer ${GEHEIM}`, ...herkunft() } })).json();
  const ueB = (ue.zugaenge || []).find((z) => z.id === fremdB?.id);
  pruef("Die Übersicht kennt den zweiten mit gekürzter Kennung", !!ueB && /^[0-9a-f]{8}$/i.test(ueB.kennung),
    ueB?.kennung);
  const kurzLeer = await post("zugang-sperren", tBetr2, JSON.stringify({ kennung: "" }));
  pruef("Eine leere Kennung trifft nichts", kurzLeer.status === 400, `Status ${kurzLeer.status}`);
  const kurzKurz = await post("zugang-sperren", tBetr2, JSON.stringify({ kennung: (ueB?.kennung || "").slice(0, 4) }));
  pruef("Eine zu kurze Kennung trifft nichts", kurzKurz.status === 400, `Status ${kurzKurz.status}`);
  const betreiberKurz = await post("zugang-sperren", tBetr2, JSON.stringify({ kennung: ueB?.kennung }));
  const betreiberKurzD = await betreiberKurz.json().catch(() => ({}));
  pruef("Betreiber sperrt über die gekürzte Kennung",
    betreiberKurz.status === 200 && betreiberKurzD.gesperrt === 1, JSON.stringify(betreiberKurzD));
  const demosNach = (await (await fetch(`${BASIS}/api/demos`, { headers: herkunft() })).json()).demos || [];
  pruef("Beide fehlen danach in der öffentlichen Liste",
    !demosNach.some((d) => d.bestand === "demo-fremd"));

  /* --- Die Zugangsübersicht über die Sitzung ---

     Dieselbe Übersicht wie /einrichten/uebersicht, nur für die Konsole:
     Betreibersitzung statt Verwalterschlüssel. Die Vertrauensebenen
     bleiben getrennt — ein Sitzungsmerkmal öffnet /einrichten nicht, ein
     Verwalterschlüssel öffnet /api nicht. */
  const ueGet = (t, raum = "demo-fremd") => fetch(`${BASIS}/api/zugaenge-uebersicht?bestand=${raum}`,
    { headers: t ? kopf(t) : { ...herkunft() } });
  const ueOhne = await ueGet(null);
  pruef("Übersicht ohne Sitzung: 401", ueOhne.status === 401, `Status ${ueOhne.status}`);
  const ueL = await ueGet(tL);
  pruef("Übersicht als Leitung: 403", ueL.status === 403, `Status ${ueL.status}`);
  const ueM = await ueGet(tM8);
  pruef("Übersicht als Beschäftigte: 403", ueM.status === 403, `Status ${ueM.status}`);
  const ueBRaum = await ueGet(tBetr2, "../etc");
  pruef("Übersicht mit unzulässigem Raumnamen: 400", ueBRaum.status === 400, `Status ${ueBRaum.status}`);
  const ueBetr = await ueGet(tBetr2);
  const ueBD = await ueBetr.json().catch(() => ({}));
  pruef("Übersicht als Betreiber: 200", ueBetr.status === 200 && Array.isArray(ueBD.zugaenge), `Status ${ueBetr.status}`);
  const ueText = JSON.stringify(ueBD);
  pruef("Übersicht nennt weder Code noch Prüfsumme",
    !ueText.includes(dA.zugangscode) && !ueText.includes(dB.zugangscode) && !ueText.includes(betr2.zugangscode)
      && !/[0-9a-f]{64}/i.test(ueText) && !/zugangscode|pruefsumme|schluessel/i.test(ueText));
  const ueA = (ueBD.zugaenge || []).find((z) => z.id === fremdA?.id);
  pruef("Kennung und Demo-ID werden geliefert",
    !!ueA && /^[0-9a-f]{8}$/i.test(ueA.kennung) && ueA.gesperrt === true && ueA.rolle === "leitung",
    JSON.stringify(ueA));
  pruef("Übersicht führt die Selbststarts mit", Array.isArray(ueBD.selbststarts));

  /* Der eigene Zugang: markiert in der Übersicht des eigenen Raums, und
     über die Kennung nicht sperrbar. Eine dritte Betreibersitzung in
     einem eigenen Raum — die Bremse zählt je Raum. */
  const betr3 = await (await fetch(`${BASIS}/einrichten`, { method: "POST",
    headers: { "content-type": "application/json", ...herkunft() },
    body: JSON.stringify({ verwaltung: GEHEIM, name: "Dritte Konsole", bestand: "probe-betr3",
      rolle: "betreiber", person: null, betrieb: 0 }) })).json();
  const tBetr3 = await anmelden(betr3.zugangscode);
  const ueEigen = await (await ueGet(tBetr3, "probe-betr3")).json();
  const meinEintrag = (ueEigen.zugaenge || []).find((z) => z.eigen === true);
  pruef("Der eigene Zugang ist als eigen markiert",
    !!meinEintrag && meinEintrag.rolle === "betreiber"
      && (ueEigen.zugaenge || []).filter((z) => z.eigen).length === 1, JSON.stringify(meinEintrag));
  pruef("Ohne Raumangabe gilt der Raum der Sitzung",
    (await (await fetch(`${BASIS}/api/zugaenge-uebersicht`, { headers: kopf(tBetr3) })).json()).bestand === "probe-betr3");
  const selbstSperren = await post("zugang-sperren", tBetr3, JSON.stringify({ kennung: meinEintrag?.kennung }));
  pruef("Der eigene Zugang lässt sich über die Kennung nicht sperren", selbstSperren.status === 400,
    `Status ${selbstSperren.status}`);
  const nochDa = await ueGet(tBetr3);
  pruef("Die eigene Sitzung lebt danach noch", nochDa.status === 200, `Status ${nochDa.status}`);

  /* Die andere Tür bleibt zu: /einrichten/uebersicht nimmt keine Sitzung. */
  const einrichtenMitSitzung = await fetch(`${BASIS}/einrichten/uebersicht?bestand=demo-fremd`,
    { headers: kopf(tBetr3) });
  pruef("/einrichten/uebersicht weist eine Betreibersitzung ab", einrichtenMitSitzung.status === 401,
    `Status ${einrichtenMitSitzung.status}`);
  const apiMitSchluessel = await fetch(`${BASIS}/api/zugaenge-uebersicht?bestand=demo-fremd`,
    { headers: { authorization: `Bearer ${GEHEIM}`, ...herkunft() } });
  pruef("/api/zugaenge-uebersicht weist den Verwalterschlüssel ab", apiMitSchluessel.status === 401,
    `Status ${apiMitSchluessel.status}`);
}

/* Der Code der beschäftigten Person p2 — S10 legt ihn an, S11 nutzt ihn
   wieder: Das Anlegen von Zugängen ist gebremst. */
let CODE_P2 = null;

/* --- S10: Die eigene Person pflegen, aber nicht befördern ---

   Bis September 2026 kam an der eigenen Person alles durch, was nicht
   ausdrücklich ausgeschlossen war — auch Qualifikationen und deren
   Nachweise. Damit ließ sich das Qualifikations-Gate aushebeln, an dem
   die ganze Anwendung hängt. */
{
  /* Der Grundbestand wurde von S3 ersetzt; dort ist p2 die beschäftigte
     Person. Ihr vorab (vor Herabstufung in M1) ausgestellter Code gilt wirksam als „mitarbeiter“. */
  CODE_P2 = await zugang("planer", "p2");
  const tM10 = await anmelden(CODE_P2);
  const r = await lies(tM10);
  const b = JSON.parse(JSON.stringify(r.bestand));
  b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id !== "p2" ? p : {
    ...p,
    telefon: "0170 123456",
    verfuegbarkeit: { mo: true },
    qualifikationen: ["q1", "q2"],
    qualNachweise: [{ qualId: "q1", ablauf: "2099-12-31", datei: "selbst.pdf" }],
    einschraenkungen: { keineNacht: false },
    personalnummer: "GEFAELSCHT",
    funktion: "Pflegedienstleitung",
  }));
  const w = await schreib(tM10, b, r.etag);
  pruef("Beschäftigte dürfen ihre eigene Person schreiben", w.status === 200, `Status ${w.status}`);

  const nach = (await lies(tL)).bestand.mandanten[0].personen.find((p) => p.id === "p2");
  pruef("Telefonnummer kommt an", nach.telefon === "0170 123456", nach.telefon);
  pruef("Verfügbarkeit kommt an", !!nach.verfuegbarkeit);
  pruef("Qualifikationen kann sich niemand selbst eintragen",
    !(nach.qualifikationen || []).includes("q1"), JSON.stringify(nach.qualifikationen));
  pruef("Nachweise auch nicht", !(nach.qualNachweise || []).length,
    JSON.stringify(nach.qualNachweise));
  pruef("Einschränkungen bleiben Sache des Betriebs",
    JSON.stringify(nach.einschraenkungen || {}) !== JSON.stringify({ keineNacht: false })
    || nach.einschraenkungen === undefined, JSON.stringify(nach.einschraenkungen));
  pruef("Personalnummer und Funktion bleiben unangetastet",
    nach.personalnummer !== "GEFAELSCHT" && nach.funktion !== "Pflegedienstleitung",
    `${nach.personalnummer} / ${nach.funktion}`);
}

/* --- S11: Krankmeldung, Selbstplanung und Notruf von Beschäftigten ---

   Die Oberfläche bot alle drei an; der Server verwarf sie bis Oktober 2026
   und antwortete trotzdem mit „ok". Hier läuft der echte Weg: schreiben,
   neu laden, aus Sicht der Leitung und einer Kollegin lesen. */
{
  const tL11 = await anmelden(CODES.leitung);
  const r0 = await lies(tL11);
  const b0 = JSON.parse(JSON.stringify(r0.bestand));
  const m0 = b0.mandanten[0];
  if (!m0.personen.some((p) => p.id === "p3"))
    m0.personen.push({ id: "p3", nachname: "Lind", rolle: "mitarbeiter",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] });
  /* RB-2: p1 (Schichtverantwortung aus S4, danach nicht mehr gebraucht) wird Planung — die endgültige
     Bestätigung braucht eine Person im Betrieb mit Rolle Planung oder Leitung. */
  const p1 = m0.personen.find((p) => p.id === "p1");
  if (p1) p1.rolle = "planer";
  m0.abwesenheiten = m0.abwesenheiten || [];
  m0.notrufe = m0.notrufe || [];
  m0.selbstplanung = [{ id: "sp11", monat: "2026-11", status: "offen", eintraege: [
    { personId: "p3", datum: "2026-11-02", dienstId: "F", zeit: "t" }] }];
  const w0 = await schreib(tL11, b0, r0.etag);
  pruef("S11: Grundbestand mit zweiter Beschäftigter und offener Runde", w0.status === 200, `Status ${w0.status}`);

  const tP2 = await anmelden(CODE_P2);
  const tP3 = await anmelden(await zugang("mitarbeiter", "p3"));
  const r1 = await lies(tP2);
  const b1 = JSON.parse(JSON.stringify(r1.bestand));
  const m1 = b1.mandanten[0];
  m1.abwesenheiten.push({ id: "k11", personId: "p2", art: "krank", von: "2026-11-05",
    bis: "2026-11-06", notiz: "Fieber", diagnose: "J11" });
  m1.selbstplanung.find((r) => r.id === "sp11").eintraege.push(
    { personId: "p2", datum: "2026-11-03", dienstId: "S", zeit: "t2" });
  m1.notrufe.unshift({ id: "nr11", personId: "p2", art: "hilfe", notiz: "Hilfe",
    zeit: "2026-10-18T09:00:00Z", datum: "2026-10-18", empfaenger: ["p1"], bestaetigt: "gefälscht" });
  const w1 = await schreib(tP2, b1, r1.etag);
  pruef("S11: Beschäftigte schreiben Krankmeldung, Selbstplanung und Notruf", w1.status === 200, `Status ${w1.status}`);

  /* RB-2 (Betreiberentscheidung 2026-11-11): Die Meldung ist zuerst ein eingegangener Fall; wirksam wird sie
     mit der endgültigen Bestätigung durch Planung oder Leitung (Kennung der Abwesenheit: a-km-k11). */
  const vorBestaetigung = (await lies(tL11)).bestand.mandanten[0];
  const fall = (vorBestaetigung.krankmeldungen || []).find((f) => f.id === "km-k11");
  pruef("S11: die Krankmeldung ist eingegangen, mit Anmerkung, ohne Diagnose, noch keine Abwesenheit",
    fall && fall.notiz === "Fieber" && fall.status === "eingegangen" && fall.diagnose === undefined
      && !(vorBestaetigung.abwesenheiten || []).some((a) => a.id === "k11" || a.id === "a-km-k11"), JSON.stringify(fall));
  /* p1 ist jetzt Planung; ihr Code aus S4 gilt mit der Rolle aus der Personalliste (wirksameRolle). */
  const tPl11 = await anmelden(CODE_P1);
  const eb = await fetch(`${BASIS}/api/krankmeldung`, { method: "POST",
    headers: { authorization: `Bearer ${tPl11}`, "content-type": "application/json", ...herkunft() },
    body: JSON.stringify({ aktion: "endgueltig", id: "km-k11" }) });
  pruef("S11: die Planung bestätigt endgültig", eb.status === 200, `Status ${eb.status}`);

  const leitung = (await lies(tL11)).bestand.mandanten[0];
  const k = (leitung.abwesenheiten || []).find((a) => a.id === "a-km-k11");
  pruef("S11: die Krankmeldung ist gespeichert, mit Anmerkung, ohne Diagnose",
    k && k.notiz === "Fieber" && k.art === "krank" && k.diagnose === undefined, JSON.stringify(k));
  const sp = (leitung.selbstplanung || []).find((r) => r.id === "sp11");
  pruef("S11: der Selbstplanungs-Eintrag ist gespeichert, der fremde bleibt",
    sp && sp.eintraege.some((e) => e.personId === "p2" && e.dienstId === "S")
      && sp.eintraege.some((e) => e.personId === "p3"), JSON.stringify(sp && sp.eintraege));
  const nr = (leitung.notrufe || []).find((n) => n.id === "nr11");
  pruef("S11: der Notruf ist gespeichert und unbestätigt",
    nr && nr.bestaetigt === null && nr.art === "hilfe", JSON.stringify(nr));

  const selbst = (await lies(tP2)).bestand.mandanten[0];
  pruef("S11: nach dem Neuladen sieht die Person alle drei",
    selbst.abwesenheiten.some((a) => a.id === "a-km-k11") && selbst.notrufe.some((n) => n.id === "nr11")
      && selbst.selbstplanung[0].eintraege.some((e) => e.personId === "p2"));

  const kollegin = (await lies(tP3)).bestand.mandanten[0];
  const kk = kollegin.abwesenheiten.find((a) => a.id === "a-km-k11");
  pruef("S11: die Kollegin sieht nur „abwesend“ ohne Anmerkung",
    kk && kk.art === "abwesend" && kk.notiz === undefined, JSON.stringify(kk));
  pruef("S11: die Kollegin sieht den Notruf nicht", !kollegin.notrufe.some((n) => n.id === "nr11"));
  pruef("S11: die Kollegin sieht im Selbstplanungs-Eintrag keine Person",
    kollegin.selbstplanung[0].eintraege.every((e) => e.personId === undefined || e.personId === "p3"),
    JSON.stringify(kollegin.selbstplanung[0].eintraege));

  /* Die Kollegin schreibt ihre gekürzte Sicht zurück — es geht nichts verloren. */
  const r3 = await lies(tP3);
  const w3 = await schreib(tP3, r3.bestand, r3.etag);
  const danach = (await lies(tL11)).bestand.mandanten[0];
  pruef("S11: Zurückschreiben der gekürzten Sicht verliert nichts",
    w3.status === 200 && danach.abwesenheiten.find((a) => a.id === "a-km-k11")?.notiz === "Fieber"
      && danach.notrufe.some((n) => n.id === "nr11")
      && danach.selbstplanung[0].eintraege.some((e) => e.personId === "p2"),
    `Status ${w3.status}`);
}

/* --- S9: Herkunft, Grenzen, Protokoll ---

   Aus dem Master-Handbuch: Origin-Prüfung für zustandsändernde Anfragen
   (CSRF), harte Obergrenzen gegen Datenwucher, und ein Protokoll, das
   beantwortet, wer etwas getan hat. */
{
  const kopf = (t, mehr = {}) => ({ authorization: `Bearer ${t}`,
    "content-type": "application/json", ...herkunft(), ...mehr });
  const tL9 = await anmelden(CODES.leitung);
  const r9 = await lies(tL9);

  const fremd = await fetch(`${BASIS}/api/bestand`, { method: "PUT",
    headers: kopf(tL9, { origin: "https://boeser-nachbar.example" }),
    body: JSON.stringify({ bestand: r9.bestand, etag: r9.etag, durch: "Test" }) });
  pruef("Schreiben mit fremdem Origin wird abgewiesen", fremd.status === 403, `Status ${fremd.status}`);

  const eigenerOrigin = new URL(BASIS).origin;
  const eigen = await fetch(`${BASIS}/api/bestand`, { method: "PUT",
    headers: kopf(tL9, { origin: eigenerOrigin }),
    body: JSON.stringify({ bestand: r9.bestand, etag: r9.etag, durch: "Test" }) });
  pruef("Schreiben mit eigenem Origin geht durch", eigen.status === 200, `Status ${eigen.status}`);

  const lesenFremd = await fetch(`${BASIS}/api/bestand`,
    { headers: kopf(tL9, { origin: "https://boeser-nachbar.example" }) });
  pruef("Lesen bleibt vom Origin unberührt", lesenFremd.status === 200, `Status ${lesenFremd.status}`);

  /* Obergrenzen: ein uferloses Feld und eine uferlose Liste. */
  const r10 = await lies(tL9);
  const lang = JSON.parse(JSON.stringify(r10.bestand));
  lang.mandanten[0].notizen = "x".repeat(150_000);
  const wLang = await schreib(tL9, lang, r10.etag);
  pruef("Ein Feld mit 150.000 Zeichen wird abgewiesen", wLang.status === 422, `Status ${wLang.status}`);

  const r11 = await lies(tL9);
  const viele = JSON.parse(JSON.stringify(r11.bestand));
  /* Die bisherigen Dienstarten bleiben: Eine noch verwendete zu löschen weist
     der Server schon vorher ab (Nachprüfung WP-11, N1) — geprüft wird hier die Obergrenze. */
  viele.mandanten[0].dienstarten = [...viele.mandanten[0].dienstarten, ...Array.from({ length: 501 },
    (_, i) => ({ id: `d${i}`, name: `D${i}`, kurz: "D", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }))];
  const wViele = await schreib(tL9, viele, r11.etag);
  pruef("501 Dienstarten werden abgewiesen", wViele.status === 422, `Status ${wViele.status}`);

  const r12 = await lies(tL9);
  const knapp = JSON.parse(JSON.stringify(r12.bestand));
  knapp.mandanten[0].notizen = "x".repeat(50_000);
  const wKnapp = await schreib(tL9, knapp, r12.etag);
  pruef("Ein Feld unter der Grenze geht durch", wKnapp.status === 200, `Status ${wKnapp.status}`);

  /* Protokoll: Wer war es, auf welchem Weg? */
  const tBetr9 = tBetreiber;
  const lage = await fetch(`${BASIS}/lage?tage=1`, { headers: kopf(tBetr9) })
    .then((a) => a.json()).catch(() => ({}));
  const schreibzeilen = (lage.letzte || []).filter((z) => z.art === "schreiben");
  pruef("Das Protokoll führt Schreibvorgänge", schreibzeilen.length > 0, `${schreibzeilen.length} Zeilen`);
  pruef("… mit Rolle und Weg", schreibzeilen.some((z) => z.rolle && z.weg === "bestand"),
    JSON.stringify(schreibzeilen[0] || {}).slice(0, 160));
  pruef("… und ohne Zugangscode oder Merkmal im Klartext",
    !JSON.stringify(lage.letzte || []).includes(tL9)
    && !JSON.stringify(lage.letzte || []).includes(CODES.leitung));
}

const bestanden = ergebnisse.filter((r) => r.ok).length;
console.log(`\n${bestanden} von ${ergebnisse.length} Prüfungen bestanden.`);
if (bestanden !== ergebnisse.length) {
  console.log("Fehlgeschlagen:");
  for (const r of ergebnisse.filter((x) => !x.ok)) console.log(`  - ${r.name} (${r.detail})`);
  process.exit(1);
}

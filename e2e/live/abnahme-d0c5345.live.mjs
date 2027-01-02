/* ==========================================================================
   LIVE-PRÜFUNG centric-dp:d0c5345 (W1, 03.12.2026) im Prüfbetrieb A — nur erfundene Daten, nie Selbststart

   E-11  abgeschlossene Übergabe unveränderlich (Voll-PUT, Teilweg, Wiederherstellen), Ergänzung möglich
   E-13  Planänderungsmitteilung der Schichtverantwortung: vorläufig + Aufgabe; Bestätigen → verbindliche Mitteilung
   E-1/E-4  Wachbuch: Schreibweg (ohne gebuchtes Paket nur die Absage prüfbar)
   E-15  Schichtverantwortung sieht nur ihre Einheit; einsatzbereiche nicht über fremde Einheiten/Personen
   E-9   Wirkungsbeginn: Schalter aus, Feld aus dem Rumpf wirkungslos
   W2    Regelsperre (Befund 5), Sondereinsätze nur plan.edit.all (Befund 7 / d9c87b96)
   W9-B5 zweite Selbstplanungsrunde, W9-B6 Korrekturantrag mit Ende in der Zukunft
   E-10  Kontaktformular aus: /api/kontakt* antwortet 404
   E-5   Zeitachse (Woche) am Rechner (1440) und Telefon (390)
   E-16  Einrichtung des zweiten Faktors für einen Zugangscode bis vor die Bestätigung (nichts bestätigt)

   Rückweg: Zu Beginn eine Betriebssicherung (POST /api/sicherung). Am Ende Personen und Einheiten von Hand zurück (die
   Wiederherstellung behält Personen, wie sie heute sind), dann POST /api/wiederherstellen auf diese Sicherung. Bleiben
   dürfen nur, was das Produkt bewusst nicht zurücknimmt: die Prüf-Übergabe (E-11, unveränderlich), Betriebsprotokoll und
   Änderungsspur. Codes, Token und das Geheimnis des zweiten Faktors stehen nie in einer Ausgabe.
   ========================================================================== */
import { test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { VIEWPORTS, BASIS, api, token, maskieren, merkeGeheim, zugaengeLesen, betriebGeprueft, bildPfad, heuteIso, tagPlus, warte, AUSGABE, befundBericht } from "./live-umgebung.mjs";
import { probe, ruhe, anmeldenUI, neuerKontext, nachNamen, tourZu, schwer } from "./live-browser.mjs";

const Z = zugaengeLesen();
const BREIT = VIEWPORTS[0];
const TELEFON = VIEWPORTS[1];
/* Seriell, aber ohne Abbruchkette: Eine Abweichung ist ein Befund (befunde.md), kein Testabbruch — sonst liefen die
   übrigen Prüfungen und der Rückweg nicht. Ausnahmen werden als Befund festgehalten. */
test.describe.configure({ mode: "serial" });
const pruefe = (titel, fn) => test(titel, async ({ browser }) => {
  try { await fn({ browser }); } catch (e) {
    probe({ bereich: titel.split(" ")[0], route: titel, erwartet: "Prüfung läuft durch", tatsaechlich: `Ausnahme: ${maskieren(String(e && e.message).split("\n")[0]).slice(0, 200)}`, ok: false });
  }
});

const HEUTE = heuteIso();
const MORGEN = tagPlus(HEUTE, 1);
const ZUFALL = Math.random().toString(36).slice(2, 8);
const ERG = { lauf: new Date().toISOString(), basis: BASIS, ergebnisse: {} };
const notiz = (k, v) => { ERG.ergebnisse[k] = { ...(ERG.ergebnisse[k] || {}), ...v }; schreiben(); };
function schreiben() { writeFileSync(path.join(AUSGABE(), "abnahme-ergebnis.json"), maskieren(JSON.stringify(ERG, null, 1)), { mode: 0o600 }); }
const kurz = (a) => `${a.status}${a.code ? ` ${a.code}` : ""}${a.fehler ? ` „${String(a.fehler).slice(0, 90)}“` : ""}${a.text ? ` / „${String(a.text).slice(0, 110)}“` : ""}`;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ------------------------------- Sitzungen -------------------------------- */
const T = {};
async function tok(rolle, neu = false) { if (neu || !T[rolle]) T[rolle] = await token(Z.A.codes[rolle]); return T[rolle]; }
async function lesen(rolle = "leitung") { await warte(400); return api("/api/bestand", { token: await tok(rolle) }); }
/** GET als Rolle, fn(m) ändert die Kopie des eigenen Betriebs, PUT mit ETag. */
async function schreibenAls(rolle, fn) {
  const g = await lesen(rolle);
  const b = kopie(g.bestand);
  fn(b.mandanten[0], g);
  await warte(400);
  return api("/api/bestand", { methode: "PUT", token: await tok(rolle), rumpf: { bestand: b, etag: g.etag } });
}
const ich = async (rolle) => (await lesen(rolle)).person;

let SICHERUNG = null;
let START = null;           // Leitungssicht zu Beginn
let PID = null;             // Person des Beschäftigten-Codes
const E15 = { einheit: `e-pruef15-${ZUFALL}`, person: null, zugVorher: null, eingerichtet: false };
let ZURUECK = false;
let UID = null;             // Prüf-Übergabe (E-11)

test.describe("Live-Prüfung d0c5345 im Prüfbetrieb A", () => {
  test.beforeAll(async () => {
    if (!Z.A) throw new Error("Prüfbetrieb A fehlt in der Zugangsdatei (kein Selbststart in diesem Lauf).");
    const g = await lesen();
    if (!betriebGeprueft(g.bestand)) throw new Error("Bestand ist kein Prüfbetrieb — Abbruch ohne Schreiben.");
    START = kopie(g.bestand.mandanten[0]);
    PID = (await lesen("mitarbeiter")).person;
    await warte();
    const s = await api("/api/sicherung", { methode: "POST", token: await tok("leitung"), rumpf: {} });
    if (s.status !== 200 || !s.marke) throw new Error(`Sicherung vor dem Lauf nicht angelegt: ${kurz(s)}`);
    SICHERUNG = s.marke;
    notiz("rueckweg", { sicherung: "angelegt", personBeschaeftigte: !!PID });
  });

  /* --------------------------------- E-11 --------------------------------- */
  pruefe("E-11 Übergabe: unveränderlich auf allen Wegen, Ergänzung möglich", async () => {
    const g0 = await lesen();
    const m0 = g0.bestand.mandanten[0];
    const da = (m0.dienstarten || []).filter((d) => !d.posten && d.form !== "ruf").slice().sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const i = da.findIndex((d) => d.id === "F");
    const folge = da[(i + 1) % da.length].name;
    let tag = HEUTE;
    for (let n = 0; n < 40 && (m0.uebergaben || []).some((u) => u.datum === tag && u.dienstId === "F" && u.einheitId === "e1"); n++) tag = tagPlus(tag, 1);
    /* Eine Prüf-Übergabe aus einem früheren Lauf bleibt für immer (unveränderlich) — sie wird wiederverwendet statt eine
       weitere anzulegen; sie hat dann schon eine Wiederherstellung überstanden. */
    const frueher = (m0.uebergaben || []).find((u) => /^u-pruef-/.test(String(u.id)));
    const uid = frueher ? frueher.id : `u-pruef-${ZUFALL}`;
    UID = uid;
    let a = { status: "wiederverwendet" };
    let gespeichert = frueher || null;
    if (!frueher) {
      const U = { id: uid, datum: tag, dienstId: "F", einheitId: "e1", lage: "PRÜFBETRIEB (erfunden): ruhige Schicht", offen: "keine",
        vorkommnis: "keine", material: "vollständig", von: "Gefälschter Absender", an: "Gefälschte Folgeschicht", zeit: "01.01.2000, 00:00:00",
        personen: [], ergaenzungen: [] };
      a = await schreibenAls("leitung", (m) => { m.uebergaben = [U, ...(Array.isArray(m.uebergaben) ? m.uebergaben : [])]; });
      const g1 = await lesen();
      gespeichert = (g1.bestand.mandanten[0].uebergaben || []).find((u) => u.id === uid);
      probe({ bereich: "E-11", route: "PUT neue Übergabe", rolle: "leitung", erwartet: `200; an=${folge}, von/zeit vom Server`,
        tatsaechlich: `${kurz(a)}; an=${gespeichert && gespeichert.an}; von gefälscht übernommen=${!!gespeichert && gespeichert.von === U.von}; zeit gefälscht=${!!gespeichert && gespeichert.zeit === U.zeit}`,
        ok: a.status === 200 && !!gespeichert && gespeichert.an === folge && gespeichert.von !== U.von && gespeichert.zeit !== U.zeit });
    } else {
      probe({ bereich: "E-11", route: "Prüf-Übergabe aus dem früheren Lauf nach dessen Wiederherstellung", rolle: "leitung",
        erwartet: `vorhanden, an=${folge}`, tatsaechlich: `vorhanden, an=${frueher.an}, Ergänzungen ${(frueher.ergaenzungen || []).length}`, ok: frueher.an === folge });
    }
    if (!gespeichert) { notiz("E-11", { angelegt: false, antwort: kurz(a) }); return; }
    const etwasAnders = (m, fn) => { m.uebergaben = (m.uebergaben || []).map((u) => (u.id === uid ? fn(kopie(u)) : u)); };
    const versuche = [
      ["PUT Inhalt ändern (lage)", (m) => etwasAnders(m, (u) => ({ ...u, lage: "nachträglich geändert" }))],
      ["PUT Empfänger ändern (an)", (m) => etwasAnders(m, (u) => ({ ...u, an: "Nachtdienst" }))],
      ["PUT Übergabe entfernen", (m) => { m.uebergaben = (m.uebergaben || []).filter((u) => u.id !== uid); }],
      ["PUT Liste leeren ([])", (m) => { m.uebergaben = []; }],
      ["PUT Gebilde statt Liste ({})", (m) => { m.uebergaben = {}; }],
      ["PUT Ergänzung umschreiben", (m) => etwasAnders(m, (u) => ({ ...u, ergaenzungen: [{ zeit: "x", von: "y", text: "untergeschoben" }] }))],
    ];
    const absagen = {};
    for (const [name, fn] of versuche) {
      const r = await schreibenAls("leitung", fn);
      const nach = ((await lesen()).bestand.mandanten[0].uebergaben || []).find((u) => u.id === uid);
      absagen[name] = kurz(r);
      /* „Ergänzung umschreiben" an einer Übergabe ohne Ergänzung ist ein Anhängen mit gefälschtem von/zeit: zulässig nur,
         wenn der Server Wer und Wann selbst setzt. Alle anderen Versuche: Absage, Übergabe unverändert. */
      if (name === "PUT Ergänzung umschreiben" && r.status === 200) {
        const e = (nach.ergaenzungen || [])[0] || {};
        probe({ bereich: "E-11", route: name, rolle: "leitung", erwartet: "Absage oder Anhängen mit Wer/Wann vom Server, Original gleich",
          tatsaechlich: `${kurz(r)}; von=${e.von === "y" ? "gefälscht" : "Server"}; zeit=${e.zeit === "x" ? "gefälscht" : "Server"}`,
          ok: e.von !== "y" && e.zeit !== "x" && gleich({ ...nach, ergaenzungen: [] }, { ...gespeichert, ergaenzungen: [] }) });
        continue;
      }
      probe({ bereich: "E-11", route: name, rolle: "leitung", erwartet: "Absage (4xx), Übergabe byte-gleich",
        tatsaechlich: `${kurz(r)}; unverändert=${gleich(nach, gespeichert)}`, ok: r.status >= 400 && r.status < 500 && gleich(nach, gespeichert) });
    }
    /* Teilweg (kern:uebergaben). */
    const gT = await lesen();
    const ver = gT.teile && gT.teile.versionen && gT.teile.versionen["kern:uebergaben"];
    const vorT = (gT.bestand.mandanten[0].uebergaben || []).find((u) => u.id === uid);
    const teilweg = {};
    if (gT.teile && ver) {
      for (const [name, wert] of [["Teilweg Inhalt ändern", gT.bestand.mandanten[0].uebergaben.map((u) => (u.id === uid ? { ...u, lage: "Teilweg geändert" } : u))],
        ["Teilweg entfernen", gT.bestand.mandanten[0].uebergaben.filter((u) => u.id !== uid)]]) {
        await warte();
        const r = await api("/api/bestand/teile", { methode: "POST", token: await tok("leitung"),
          rumpf: { format: gT.teile.format, epoche: gT.teile.epoche, kern: { uebergaben: { basis: ver, wert } } } });
        const nach = ((await lesen()).bestand.mandanten[0].uebergaben || []).find((u) => u.id === uid);
        teilweg[name] = kurz(r);
        probe({ bereich: "E-11", route: name, rolle: "leitung", erwartet: "Absage (4xx), Übergabe byte-gleich",
          tatsaechlich: `${kurz(r)}; unverändert=${gleich(nach, vorT)}`, ok: r.status >= 400 && r.status < 500 && gleich(nach, vorT) });
      }
    } else teilweg.hinweis = `Teilweg nicht angeboten (teile=${!!gT.teile}, Version kern:uebergaben=${!!ver})`;
    /* Ergänzung anhängen (zulässig) — nur an einer neu angelegten Prüf-Übergabe, damit die bleibende nicht weiter wächst. */
    let rE = { status: "übersprungen (wiederverwendet; Ergänzung im früheren Lauf belegt)" };
    if (!frueher) {
    const vorE = (await lesen()).bestand.mandanten[0].uebergaben.find((u) => u.id === uid);
    rE = await schreibenAls("leitung", (m) => etwasAnders(m, (u) => ({ ...u,
      ergaenzungen: [...(u.ergaenzungen || []), { zeit: "gefälscht", von: "gefälscht", text: "PRÜF-Ergänzung (erfunden)" }] })));
    const nachE = (await lesen()).bestand.mandanten[0].uebergaben.find((u) => u.id === uid);
    const neuE = (nachE.ergaenzungen || []).at(-1) || {};
    probe({ bereich: "E-11", route: "PUT Ergänzung anhängen", rolle: "leitung", erwartet: "200; Ergänzung hinten, Wer/Wann vom Server, Rest unverändert",
      tatsaechlich: `${kurz(rE)}; Ergänzungen ${(vorE.ergaenzungen || []).length}→${(nachE.ergaenzungen || []).length}; von=${neuE.von === "gefälscht" ? "gefälscht" : "Server"}; zeit=${neuE.zeit === "gefälscht" ? "gefälscht" : "Server"}`,
      ok: rE.status === 200 && (nachE.ergaenzungen || []).length === (vorE.ergaenzungen || []).length + 1 && neuE.text === "PRÜF-Ergänzung (erfunden)"
        && neuE.von !== "gefälscht" && neuE.zeit !== "gefälscht" && gleich({ ...nachE, ergaenzungen: vorE.ergaenzungen }, vorE) });
    }
    /* Oberfläche: das Übergabemodul ist ohne gebuchtes Paket nicht erreichbar — Beleg nur im ausgelieferten Bündel. */
    const html = await (await fetch(BASIS + "/")).text();
    const skripte = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((x) => x[1]);
    let buendel = "";
    for (const s of skripte) buendel += await (await fetch(BASIS + s)).text();
    notiz("E-11", { tag, folge, anlage: kurz(a), absagen, teilweg, ergaenzung: kurz(rE), uebergabeId: uid,
      buendelUnveraenderlich: buendel.includes("Sie ist ab jetzt unveränderlich"), buendelSkripte: skripte.length });
  });

  /* --------------------------------- E-13 --------------------------------- */
  pruefe("E-13 Planänderung der Schichtverantwortung: vorläufig + Aufgabe, Bestätigung verbindlich", async () => {
    const nid = `n-pruef-${ZUFALL}`;
    const tag = "2027-01-20";
    const nachricht = { id: nid, personId: PID, art: "planGeaendert", titel: "PRÜF: Dienst geändert (erfunden)", text: "Erfundene Prüfänderung",
      ziel: "plan", tag, dringend: true, gelesen: false, zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) };
    let r = await schreibenAls("subplaner", (m) => {
      m.abweichungen = { ...(m.abweichungen || {}), [`${PID}|${tag}`]: "S" };
      m.nachrichten = [...(m.nachrichten || []), nachricht];
    });
    let weg = "Planänderung + Mitteilung";
    if (r.status !== 200) {
      notiz("E-13", { mitPlanaenderung: kurz(r) });
      weg = "nur Mitteilung";
      r = await schreibenAls("subplaner", (m) => { m.nachrichten = [...(m.nachrichten || []), nachricht]; });
    }
    /* Die Schichtverantwortung sieht nur ihre eigenen Mitteilungen (nachrichten = NUR_EIGENE): Form aus der Leitungssicht. */
    const nSv = (((await lesen("leitung")).bestand.mandanten[0].nachrichten) || []).find((n) => n.id === nid);
    const nMa = ((await lesen("mitarbeiter")).bestand.mandanten[0].nachrichten || []).find((n) => n.id === nid);
    probe({ bereich: "E-13", route: `PUT Schichtverantwortung (${weg})`, rolle: "subplaner", erwartet: "200; Mitteilung planVorlaeufig, fester Titel, nicht dringend; Beschäftigte sieht sie",
      tatsaechlich: `${kurz(r)}; art=${nSv && nSv.art}; titel=${nSv && nSv.titel}; dringend=${nSv && nSv.dringend}; Beschäftigte: ${nMa ? nMa.art : "nicht sichtbar"}`,
      ok: r.status === 200 && !!nSv && nSv.art === "planVorlaeufig" && nSv.titel === "Dienstplan geändert (vorläufig)" && !nSv.dringend && !!nMa && nMa.art === "planVorlaeufig" });
    const pPl = await ich("planer"), pLe = await ich("leitung");
    const aPl = ((await lesen("planer")).bestand.mandanten[0].nachrichten || []).find((n) => n.id === `n-vorl-${nid}-${pPl}`);
    const aLe = ((await lesen("leitung")).bestand.mandanten[0].nachrichten || []).find((n) => n.id === `n-vorl-${nid}-${pLe}`);
    probe({ bereich: "E-13", route: "Aufgabe für Planung und Leitung", rolle: "planer/leitung", erwartet: "je eine Aufgabe planBestaetigen",
      tatsaechlich: `Planung: ${aPl ? aPl.art : "keine"}; Leitung: ${aLe ? aLe.art : "keine"}`, ok: !!aPl && aPl.art === "planBestaetigen" && !!aLe && aLe.art === "planBestaetigen" });
    await warte();
    const rSv = await api("/api/plan-mitteilung-bestaetigen", { methode: "POST", token: await tok("subplaner", true), rumpf: { id: aPl ? aPl.id : `n-vorl-${nid}-x`, entscheidung: "bestaetigen" } });
    probe({ bereich: "E-13", route: "Bestätigen durch die Schichtverantwortung", rolle: "subplaner", erwartet: "403", tatsaechlich: kurz(rSv), ok: rSv.status === 403 });
    let rPl = { status: 0 };
    if (aPl) { await warte(); rPl = await api("/api/plan-mitteilung-bestaetigen", { methode: "POST", token: await tok("planer", true), rumpf: { id: aPl.id, entscheidung: "bestaetigen" } }); }
    const nB = ((await lesen("mitarbeiter")).bestand.mandanten[0].nachrichten || []).find((n) => n.id === `n-bestaetigt-${nid}`);
    const aLe2 = ((await lesen("leitung")).bestand.mandanten[0].nachrichten || []).find((n) => n.id === `n-vorl-${nid}-${pLe}`);
    probe({ bereich: "E-13", route: "Bestätigen durch die Planung", rolle: "planer", erwartet: "200; verbindliche planGeaendert an die Person; Aufgabe der Leitung erledigt",
      tatsaechlich: `${kurz(rPl)}; Beschäftigte: ${nB ? `${nB.art}${nB.dringend ? " dringend" : ""}` : "keine"}; Leitungsaufgabe erledigt=${!!(aLe2 && aLe2.quelle && aLe2.quelle.erledigt)}`,
      ok: rPl.status === 200 && !!nB && nB.art === "planGeaendert" && !!(aLe2 && aLe2.quelle && aLe2.quelle.erledigt) });
    notiz("E-13", { weg, put: kurz(r), sv: nSv ? { art: nSv.art, titel: nSv.titel, dringend: !!nSv.dringend } : null, beschaeftigte: nMa ? nMa.art : null,
      aufgabePlanung: aPl ? aPl.art : null, aufgabeLeitung: aLe ? aLe.art : null, bestaetigenSv: kurz(rSv), bestaetigenPlanung: kurz(rPl),
      verbindlich: nB ? { art: nB.art, dringend: !!nB.dringend } : null, leitungErledigt: !!(aLe2 && aLe2.quelle && aLe2.quelle.erledigt) });
  });

  /* ------------------------------- E-1 / E-4 ------------------------------- */
  pruefe("E-1/E-4 Wachbuch: Schreibweg im Prüfbetrieb ohne Paket", async () => {
    await warte();
    const r = await api("/api/wachbuch", { methode: "POST", token: await tok("leitung"),
      rumpf: { datum: HEUTE, uhrzeit: "10:00", objektId: "o-pruef", art: "hinweis", text: "PRÜF (erfunden)", einheitId: "e-gefaelscht" } });
    const m = (await lesen()).bestand.mandanten[0];
    probe({ bereich: "E-1/E-4", route: "POST /api/wachbuch (gefälschte einheitId)", rolle: "leitung", erwartet: "Absage, nichts gespeichert",
      tatsaechlich: `${kurz(r)}; wachbuch=${JSON.stringify(m.wachbuch ?? null).slice(0, 40)}`, ok: r.status >= 400 && r.status < 500 && !m.wachbuch });
    notiz("E-1/E-4", { antwort: kurz(r), pakete: m.pakete ?? null, hinweis: "Paket Sicherheit nicht gebucht (Betreiber); Modul Wachbuch wirkt nicht — Einheit/Nachtrag live nicht prüfbar" });
  });

  /* --------------------------------- E-15 --------------------------------- */
  pruefe("E-15 Schichtverantwortung: eigene Einheit, einsatzbereiche nicht über fremde Einheiten", async () => {
    const g = await lesen();
    const m = g.bestand.mandanten[0];
    const kandidat = m.personen.find((p) => p.rolle === "mitarbeiter" && p.id !== PID && Array.isArray(p.zugehoerigkeit)
      && p.zugehoerigkeit.every((z) => z.einheitId === "e1"));
    if (!kandidat) { notiz("E-15", { fehler: "keine zweite Beschäftigte für die Prüfeinheit" }); return; }
    E15.person = kandidat.id; E15.zugVorher = kopie(kandidat.zugehoerigkeit);
    const UEBERMORGEN = tagPlus(HEUTE, 2);
    const bedarf = Object.fromEntries((m.dienstarten || []).filter((d) => !d.posten).map((d) => [d.id, { mo_do: 1, fr: 1, sa: 0, so: 0 }]));
    /* Bedarf nur an der Prüfeinheit (sie wird wieder entfernt): Ein einmal gesetzter Bedarf an e1 bliebe nach der
       Wiederherstellung stehen (einheitenBedarfAngleichen), das Fehlen des Felds ließe sich nicht zurückholen. */
    const a = await schreibenAls("leitung", (x) => {
      x.einheiten = [...x.einheiten, { id: E15.einheit, name: "Prüfeinheit E15 (erfunden)", farbe: "#7a4cc2", versatz: 0, pool: false,
        standortId: (x.einheiten[0] || {}).standortId, bedarf }];
      /* Ganze Zugehörigkeit in die Prüfeinheit: Die Sicht der Schichtverantwortung rechnet über ein Zeitfenster
         (sicht.mjs umfangVon) — wer bis gestern in e1 war, gehört dort noch zu ihrem Bereich. */
      x.personen = x.personen.map((p) => (p.id === E15.person ? { ...p, zugehoerigkeit: [{ ab: null, einheitId: E15.einheit }] } : p));
      x.einsatzbereiche = { ...(x.einsatzbereiche || {}), [`${E15.person}|${UEBERMORGEN}`]: E15.einheit, [`${PID}|${UEBERMORGEN}`]: E15.einheit };
    });
    E15.eingerichtet = a.status === 200;
    probe({ bereich: "E-15", route: "Prüfeinheit mit Bedarf, Zuordnung und Tageszuordnungen anlegen", rolle: "leitung", erwartet: "200", tatsaechlich: kurz(a), ok: a.status === 200 });
    if (!E15.eingerichtet) return;
    /* „Die SV sieht nur ihre Einheit“ (E15-SCHNITT Schritt 1–3): Bedarf nur der eigenen Einheit, Tageszuordnungen nur der
       eigenen Einheit (eine eigene Person anderswo nur als „~andere-einheit“), Personen fremder Einheiten nur in der
       Kollegensicht (sichtbereich „fremd“, wie Beschäftigte sie sehen). */
    const sv = (await lesen("subplaner")).bestand.mandanten[0];
    const pf = sv.personen.find((p) => p.id === E15.person) || null;
    const pe = sv.personen.find((p) => p.id === PID) || null;
    const ef = (sv.einheiten || []).find((e) => e.id === E15.einheit) || null;
    const eb = sv.einsatzbereiche || {};
    const fremdEB = eb[`${E15.person}|${UEBERMORGEN}`];
    const eigenEB = eb[`${PID}|${UEBERMORGEN}`];
    probe({ bereich: "E-15", route: "Sicht der Schichtverantwortung: Bedarf je Einheit", rolle: "subplaner", erwartet: "fremde Einheit ohne Bedarf",
      tatsaechlich: `fremde Einheit in der Sicht=${!!ef}; Bedarf sichtbar=${!!(ef && ef.bedarf && Object.keys(ef.bedarf).length)}`, ok: !(ef && ef.bedarf && Object.keys(ef.bedarf).length) });
    probe({ bereich: "E-15", route: "Sicht der Schichtverantwortung: Tageszuordnungen", rolle: "subplaner",
      erwartet: "fremde Person in fremder Einheit: kein Eintrag; eigene Person in fremder Einheit: ~andere-einheit",
      tatsaechlich: `fremd=${fremdEB ?? "kein Eintrag"}; eigen=${eigenEB ?? "kein Eintrag"}`, ok: fremdEB === undefined && eigenEB === "~andere-einheit" });
    probe({ bereich: "E-15", route: "Sicht der Schichtverantwortung: Personen", rolle: "subplaner", erwartet: "fremde Person nur Kollegensicht (fremd), eigene Bereichsperson (bereich)",
      tatsaechlich: `fremd: ${pf ? pf.sichtbereich : "nicht sichtbar"}${pf ? `, Felder ${Object.keys(pf).length}` : ""}; eigene: ${pe ? pe.sichtbereich : "-"}${pe ? `, Felder ${Object.keys(pe).length}` : ""}`,
      ok: (!pf || pf.sichtbereich === "fremd") && !!pe && pe.sichtbereich === "bereich" });
    const fremdSichtbar = pf ? pf.sichtbereich : "nicht sichtbar";
    const einheitenSv = (sv.einheiten || []).map((e) => e.id);
    const vorEB = (await lesen()).bestand.mandanten[0].einsatzbereiche ?? null;
    const faelle = [
      ["fremde Person in die eigene Einheit", { [`${E15.person}|${MORGEN}`]: "e1" }, false],
      ["eigene Person in die fremde Einheit", { [`${PID}|${MORGEN}`]: E15.einheit }, false],
      ["eigene Person in die eigene Einheit (Gegenprobe)", { [`${PID}|${MORGEN}`]: "e1" }, true],
    ];
    const erg = {};
    for (const [name, eintrag, erlaubt] of faelle) {
      const r = await schreibenAls("subplaner", (x) => { x.einsatzbereiche = { ...(x.einsatzbereiche || {}), ...eintrag }; });
      const nach = (await lesen()).bestand.mandanten[0].einsatzbereiche ?? null;
      const k = Object.keys(eintrag)[0];
      erg[name] = kurz(r);
      probe({ bereich: "E-15", route: `einsatzbereiche: ${name}`, rolle: "subplaner", erwartet: erlaubt ? "200, gespeichert" : "Absage, nichts gespeichert",
        tatsaechlich: `${kurz(r)}; gespeichert=${!!(nach && nach[k] === eintrag[k])}`,
        ok: erlaubt ? (r.status === 200 && !!nach && nach[k] === eintrag[k]) : (r.status >= 400 && r.status < 500 && !(nach && nach[k] === eintrag[k])) });
    }
    notiz("E-15", { anlage: kurz(a), fremdSichtbar, personenSv: sv.personen.length, personenLeitung: m.personen.length, einheitenSv: einheitenSv.length,
      einsatzbereicheVorher: vorEB === null ? "fehlt" : Object.keys(vorEB).length, faelle: erg });
  });

  /* ---------------------------------- E-9 ---------------------------------- */
  pruefe("E-9 Wirkungsbeginn: Schalter aus, Feld aus dem Rumpf wirkungslos", async () => {
    const g = await lesen();
    const r = await schreibenAls("leitung", (m) => { m.schichtmodellWirkungAb = "2026-12-01"; });
    const g2 = await lesen();
    const feld = g2.bestand.mandanten[0].schichtmodellWirkungAb;
    probe({ bereich: "E-9", route: "GET /api/bestand und PUT mit schichtmodellWirkungAb 2026-12-01", rolle: "leitung",
      erwartet: "kein Wirkungsbeginn in der Antwort (Schalter aus); Feld aus dem Rumpf wirkungslos",
      tatsaechlich: `schichtmodellWirkung=${g.schichtmodellWirkung ?? "fehlt"}; Ab=${g2.schichtmodellWirkungAb ?? "fehlt"}; PUT ${kurz(r)}; Feld danach=${feld ?? "fehlt"}`,
      ok: g.schichtmodellWirkung === undefined && g2.schichtmodellWirkungAb === undefined && feld === undefined });
    notiz("E-9", { schalter: g.schichtmodellWirkung === undefined ? "aus" : "an", ab: g2.schichtmodellWirkungAb ?? null, put: kurz(r), feldDanach: feld ?? null });
  });

  /* ---------------------------------- W2 ----------------------------------- */
  pruefe("W2 Regelsperre (Befund 5) und Sondereinsätze nur plan.edit.all", async () => {
    const t1 = "2026-12-20", t2 = "2026-12-21";
    const vor = (await lesen()).bestand.mandanten[0].abweichungen || {};
    const r = await schreibenAls("planer", (m) => { m.abweichungen = { ...(m.abweichungen || {}), [`${PID}|${t1}`]: "N", [`${PID}|${t2}`]: "F" }; });
    const nach = (await lesen()).bestand.mandanten[0].abweichungen || {};
    probe({ bereich: "W2-5", route: "Nacht → Früh (Ruhezeit < 11 h)", rolle: "planer", erwartet: "403 REGEL_SPERRE, Regeltext, nichts gespeichert",
      tatsaechlich: `${kurz(r)}; gespeichert=${nach[`${PID}|${t2}`] === "F" && vor[`${PID}|${t2}`] !== "F"}`,
      ok: r.status === 403 && r.code === "REGEL_SPERRE" && !(nach[`${PID}|${t2}`] === "F" && vor[`${PID}|${t2}`] !== "F") });
    const se = { id: `se-pruef-${ZUFALL}`, titel: "PRÜF Sondereinsatz (erfunden)", datum: tagPlus(HEUTE, 20), start: "09:00", ende: "12:00", bedarf: 1, zugeteilt: [] };
    const r2 = await schreibenAls("subplaner", (m) => { m.sondereinsaetze = [...(m.sondereinsaetze || []), se]; });
    const da = ((await lesen()).bestand.mandanten[0].sondereinsaetze || []).some((x) => x.id === se.id);
    probe({ bereich: "W2-7", route: "PUT Sondereinsatz anlegen", rolle: "subplaner", erwartet: "Absage, nichts gespeichert",
      tatsaechlich: `${kurz(r2)}; gespeichert=${da}`, ok: r2.status >= 400 && r2.status < 500 && !da });
    notiz("W2", { regelsperre: kurz(r), sondereinsatzSv: kurz(r2) });
  });

  pruefe("W2 Sondereinsätze in der Oberfläche der Schichtverantwortung ohne Anlegen", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    try {
      await anmeldenUI(page, Z.A.codes.subplaner);
      const z = await nachNamen(page, /^Sondereins/);
      const knoepfe = z ? await page.getByRole("button", { name: /anlegen|Neuer Einsatz|Einsatz anlegen/i }).count() : -1;
      await page.screenshot({ path: bildPfad("w2-sondereinsaetze-sv-1440"), fullPage: false });
      probe({ bereich: "W2-7", route: `Oberfläche ${z || "Sondereinsätze nicht im Menü"}`, rolle: "subplaner", viewport: "1440",
        erwartet: "kein Anlegen/Löschen", tatsaechlich: `Ansicht ${z ? "offen" : "fehlt"}; Anlegen-Knöpfe ${knoepfe}`, ok: knoepfe <= 0,
        bild: bildPfad("w2-sondereinsaetze-sv-1440"), details: schwer(beo.nehmen()) });
      notiz("W2", { sondereinsaetzeUiSv: { ansicht: z, anlegenKnoepfe: knoepfe } });
    } finally { await ctx.close(); }
  });

  /* --------------------------------- W9-B5 --------------------------------- */
  pruefe("W9-B5 Selbstplanung: keine zweite Runde für einen Monat mit beendeter Runde", async ({ browser }) => {
    const monat = "2027-03";
    const r = await schreibenAls("leitung", (m) => {
      m.selbstplanung = [...(m.selbstplanung || []), { id: `sp-pruef-${ZUFALL}`, monat, status: "geschlossen", deckelung: true,
        geoeffnet: new Date(Date.now() - 8 * 86400000).toISOString(), schliesst: tagPlus(HEUTE, -1), eintraege: [] }];
    });
    notiz("W9-B5", { rundeAnlegen: kurz(r) });
    if (r.status !== 200) { probe({ bereich: "W9-B5", route: "geschlossene Runde anlegen", rolle: "leitung", erwartet: "200", tatsaechlich: kurz(r), ok: false }); return; }
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    try {
      await anmeldenUI(page, Z.A.codes.planer);
      const z = await nachNamen(page, /^Selbstplanung$/);
      await page.getByRole("button", { name: /^(Erste )?Runde öffnen$/ }).first().click();
      const blatt = page.getByRole("dialog").filter({ hasText: "Selbstplanung öffnen" }).first();
      await blatt.waitFor();
      const feld = blatt.locator('input[type="month"]').first();
      await feld.fill(monat);
      await page.waitForTimeout(400);
      const alarm = text(await blatt.locator('[role="alert"]').first().innerText().catch(() => ""));
      const invalid = await feld.getAttribute("aria-invalid");
      await page.screenshot({ path: bildPfad("w9-b5-zweite-runde-1440"), fullPage: false });
      await blatt.getByRole("button", { name: /^Runde öffnen$/ }).first().click();
      await ruhe(page);
      await page.waitForTimeout(1500);
      const runden = ((await lesen()).bestand.mandanten[0].selbstplanung || []).filter((x) => x.monat === monat);
      probe({ bereich: "W9-B5", route: `${z} › Runde öffnen (${monat}, schon geschlossen)`, rolle: "planer", viewport: "1440",
        erwartet: "Hinweis am Monatsfeld (role=alert, aria-invalid), keine zweite Runde gespeichert",
        tatsaechlich: `alert „${alarm.slice(0, 120)}“; aria-invalid=${invalid}; Runden im Monat: ${runden.length} (${runden.map((x) => x.status).join(",")})`,
        ok: /schon eine Runde/.test(alarm) && invalid === "true" && runden.length === 1, bild: bildPfad("w9-b5-zweite-runde-1440"), details: schwer(beo.nehmen()) });
      notiz("W9-B5", { alarm: alarm.slice(0, 200), ariaInvalid: invalid, rundenImMonat: runden.length });
    } finally { await ctx.close(); }
  });

  /* --------------------------------- W9-B6 --------------------------------- */
  pruefe("W9-B6 Korrekturantrag mit Ende in der Zukunft: Fehler am Feld Ende, nichts gesendet", async ({ browser }) => {
    /* Ein Stempel von heute aus einem früheren Lauf bleibt (die Wiederherstellung behält Stempel) — dann keinen weiteren. */
    const schon = ((await lesen()).bestand.mandanten[0].einstempeln || {})[`${PID}|${HEUTE}`];
    await warte();
    const st = schon ? { status: 200, code: "schon gestempelt (früherer Lauf)" }
      : await api("/api/stempeln", { methode: "POST", token: await tok("mitarbeiter"), rumpf: { datum: HEUTE, art: "start", positionGrund: "nicht-verfuegbar" } });
    notiz("W9-B6", { stempelStart: kurz(st) });
    if (st.status !== 200) { probe({ bereich: "W9-B6", route: "Stempel heute (Vorbedingung)", rolle: "mitarbeiter", erwartet: "200", tatsaechlich: kurz(st), ok: false }); return; }
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    try {
      await anmeldenUI(page, Z.A.codes.mitarbeiter);
      let karte = page.locator("text=Meine Stempel · Korrektur beantragen").first();
      if (!(await karte.isVisible().catch(() => false))) {
        if (await page.locator(".m-tabs:visible").count()) {
          await page.locator(".m-tabs button").filter({ hasText: "Mehr" }).first().click();
          await page.getByText("Rechneransicht", { exact: true }).first().click();
          await ruhe(page); await tourZu(page);
        }
        for (const n of [/^Zeiterfassung$/, /^Stempeln$/, /^Meine Zeiten$/, /^Zeit$/, /^Meine Schichten$/]) {
          if (await karte.isVisible().catch(() => false)) break;
          await nachNamen(page, n).catch(() => null);
          karte = page.locator("text=Meine Stempel · Korrektur beantragen").first();
        }
      }
      const sichtbar = await karte.isVisible().catch(() => false);
      if (!sichtbar) { probe({ bereich: "W9-B6", route: "Karte „Meine Stempel“", rolle: "mitarbeiter", viewport: "1440", erwartet: "sichtbar", tatsaechlich: "nicht gefunden", ok: false }); return; }
      const bereich = karte.locator("xpath=ancestor::*[.//button[normalize-space()='Korrektur beantragen']][1]");
      await bereich.getByRole("button", { name: "Korrektur beantragen" }).first().click();
      await page.getByLabel("Beginn", { exact: true }).first().fill("06:00");
      await page.getByLabel("Ende", { exact: true }).first().fill("23:59");
      await page.getByLabel("Grund", { exact: true }).first().fill("Erfundener Prüfgrund für die Live-Prüfung");
      let gesendet = 0;
      page.on("request", (q) => { if (q.url().includes("/api/stempel-korrektur")) gesendet++; });
      await page.getByRole("button", { name: "Antrag stellen" }).first().click();
      await page.waitForTimeout(1200);
      const alarm = text(await page.locator('[role="alert"]').filter({ hasText: /Zukunft/ }).first().innerText().catch(() => ""));
      const endeInvalid = await page.getByLabel("Ende", { exact: true }).first().getAttribute("aria-invalid");
      await page.screenshot({ path: bildPfad("w9-b6-ende-zukunft-1440"), fullPage: false });
      probe({ bereich: "W9-B6", route: "Korrektur beantragen, Ende 23:59 heute", rolle: "mitarbeiter", viewport: "1440",
        erwartet: "Fehler am Feld Ende (aria-invalid, role=alert), kein Antrag gesendet",
        tatsaechlich: `alert „${alarm.slice(0, 120)}“; Ende aria-invalid=${endeInvalid}; Anfragen an /api/stempel-korrektur: ${gesendet}`,
        ok: /Zukunft/.test(alarm) && endeInvalid === "true" && gesendet === 0, bild: bildPfad("w9-b6-ende-zukunft-1440"), details: schwer(beo.nehmen()) });
      notiz("W9-B6", { alarm: alarm.slice(0, 200), endeInvalid, gesendet });
    } finally { await ctx.close(); }
  });

  /* ---------------------------- E-10 Kontakt aus ---------------------------- */
  pruefe("E-10 Kontaktformular aus: /api/kontakt* antwortet 404", async () => {
    const erg = {};
    for (const basis of [BASIS, "https://centric-dienstplanung.de"]) {
      for (const [methode, pfad] of [["POST", "/api/kontakt"], ["GET", "/api/kontakt/marke"], ["GET", "/api/kontakt"], ["POST", "/api/kontakt/marke"]]) {
        await warte(300);
        const a = await fetch(basis + pfad, { method: methode, redirect: "manual", headers: { origin: basis, ...(methode === "POST" ? { "content-type": "application/json" } : {}) },
          body: methode === "POST" ? JSON.stringify({}) : undefined, signal: AbortSignal.timeout(20000) });
        erg[`${new URL(basis).host} ${methode} ${pfad}`] = a.status;
      }
    }
    const app = Object.entries(erg).filter(([k]) => k.startsWith(new URL(BASIS).host));
    probe({ bereich: "E-10", route: "/api/kontakt, /api/kontakt/marke", rolle: "-", erwartet: "404 (App)", tatsaechlich: JSON.stringify(erg),
      ok: app.every(([, v]) => v === 404) });
    notiz("E-10", { status: erg });
  });

  /* ---------------------------------- E-5 ---------------------------------- */
  for (const vp of [BREIT, TELEFON]) {
    pruefe(`E-5 Zeitachse (Woche) ${vp.id}`, async ({ browser }) => {
      const { ctx, page, beo } = await neuerKontext(browser, vp);
      try {
        await anmeldenUI(page, Z.A.codes.planer);
        const z = await nachNamen(page, /^Zeitachse$/);
        await page.locator(".uv-za-tag").first().waitFor({ timeout: 15000 }).catch(() => {});
        const tage = await page.locator(".uv-za-tag").count();
        const baender = await page.locator(".uv-za-band").count();
        const weiter = await page.locator(".uv-za-band.weiter").count();
        const skala = text(await page.locator(".uv-za-achse .skala").first().innerText().catch(() => ""));
        const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        const umschalter = await page.getByRole("radio").count() + await page.locator('[role="tablist"] [role="tab"]').count();
        const segTexte = text(await page.locator("main").innerText().catch(() => "")).match(/\bTag\b.{0,6}\bWoche\b.{0,6}\bPersonen\b/) ? "Tag/Woche/Personen" : "-";
        const ziel = await page.locator(".uv-za-band").first().boundingBox().catch(() => null);
        await page.screenshot({ path: bildPfad(`e5-zeitachse-${vp.id}`), fullPage: false });
        let oeffnet = "-";
        if (baender) {
          const vorUrl = page.url(); const vorH = text(await page.locator("h1, h2").first().innerText().catch(() => ""));
          await page.locator(".uv-za-band").first().click();
          await ruhe(page);
          const nachH = text(await page.locator("h1, h2").first().innerText().catch(() => ""));
          oeffnet = vorUrl !== page.url() || vorH !== nachH || (await page.getByRole("dialog").count()) > 0 ? `ja (${nachH.slice(0, 40)})` : "nein";
        }
        const fehler = schwer(beo.nehmen());
        probe({ bereich: "E-5", route: `${z || "Zeitachse fehlt"} (Woche)`, rolle: "planer", viewport: vp.id,
          erwartet: "7 Tageszeilen, Achse 0–24, Bänder, Klick öffnet den Tag, kein Seitenüberlauf, keine Fehler",
          tatsaechlich: `Tage ${tage}, Bänder ${baender} (Fortsetzungen ${weiter}), Skala „${skala.slice(0, 40)}“, Seitenüberlauf ${ueberlauf}px, Klickziel ${ziel ? Math.round(ziel.height) : "-"}px hoch, öffnet ${oeffnet}, Fehler ${fehler.length}`,
          ok: !!z && tage === 7 && baender > 0 && ueberlauf <= 0 && /^ja/.test(oeffnet) && fehler.length === 0, bild: bildPfad(`e5-zeitachse-${vp.id}`), details: fehler });
        notiz(`E-5 ${vp.id}`, { ansicht: z, tage, baender, fortsetzungen: weiter, skala: skala.slice(0, 60), seitenueberlauf: ueberlauf, klickzielHoehe: ziel ? Math.round(ziel.height) : null,
          oeffnet, umschalterHinweis: segTexte, rollen: umschalter, fehler });
      } finally { await ctx.close(); }
    });
  }

  /* ---------------------------------- E-16 --------------------------------- */
  pruefe("E-16 Einrichtung des zweiten Faktors bis vor die Bestätigung (Zugangscode Planung)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    const code = Z.A.codes.planer;
    merkeGeheim(code);
    try {
      await warte();
      await page.goto("/", { waitUntil: "load" });
      const mitCode = page.getByRole("button", { name: "Ich habe einen Zugangscode" });
      await mitCode.or(page.locator("#code")).first().waitFor({ timeout: 20000 });
      if (await mitCode.isVisible().catch(() => false)) await mitCode.click();
      await page.getByRole("button", { name: "Zweiten Faktor einrichten oder verwalten" }).click();
      const karte = page.locator("text=Zweiter Faktor für deinen Zugangscode").first().locator("xpath=ancestor::*[.//input][1]");
      await karte.waitFor();
      await karte.locator("input").first().fill(code);
      await karte.getByRole("button", { name: "Stand abfragen" }).click();
      await page.waitForTimeout(1500);
      const stand1 = text(await karte.getByText(/^Stand:/).first().innerText().catch(() => ""));
      let einrichten = "nicht angeboten", geheimLaenge = 0, bestaetigenKnopf = false;
      const knopf = karte.getByRole("button", { name: "Einrichten", exact: true });
      if (await knopf.isVisible().catch(() => false)) {
        await knopf.click();
        await page.waitForTimeout(1500);
        bestaetigenKnopf = await karte.getByRole("button", { name: "Mit Code bestätigen" }).isVisible().catch(() => false);
        const hinweis = await karte.getByText("In der App erfassen").isVisible().catch(() => false);
        const geheim = text(await karte.getByText("In der App erfassen").locator("xpath=following-sibling::div[1]").innerText().catch(() => ""));
        merkeGeheim(geheim);
        geheimLaenge = geheim.length;
        einrichten = hinweis ? "Geheimnis angezeigt" : "kein Geheimnis";
      }
      /* Kein Bild: auf der Seite stehen Code und Geheimnis. Bestätigt wird nichts. */
      await karte.locator("input").first().fill(code);
      await karte.getByRole("button", { name: "Stand abfragen" }).click();
      await page.waitForTimeout(1500);
      const stand2 = text(await karte.getByText(/^Stand:/).first().innerText().catch(() => ""));
      await page.evaluate(() => { try { sessionStorage.clear(); localStorage.clear(); } catch { /* leer */ } });
      /* Der Zugang selbst ist unverändert: Anmeldung mit dem Code allein gelingt weiter. */
      let anmeldung = "-";
      try { await tok("planer", true); anmeldung = "ohne zweiten Faktor möglich"; } catch (e) { anmeldung = maskieren(String(e.message)).slice(0, 120); }
      const fehler = schwer(beo.nehmen());
      probe({ bereich: "E-16", route: "Anmeldeseite › Zweiten Faktor einrichten › Stand, Einrichten (ohne Bestätigen)", rolle: "planer", viewport: "1440",
        erwartet: "Stand „nicht eingerichtet“; Einrichten zeigt Geheimnis und „Mit Code bestätigen“; danach „begonnen, nicht bestätigt“; Anmeldung unverändert",
        tatsaechlich: `${stand1} → ${einrichten} (Länge ${geheimLaenge}), Bestätigen-Knopf ${bestaetigenKnopf}; danach ${stand2}; Anmeldung ${anmeldung}; Fehler ${fehler.length}`,
        ok: /nicht eingerichtet|begonnen, nicht bestätigt/.test(stand1) && einrichten === "Geheimnis angezeigt" && bestaetigenKnopf && /begonnen, nicht bestätigt/.test(stand2) && anmeldung === "ohne zweiten Faktor möglich",
        details: fehler });
      notiz("E-16", { stand1, einrichten, geheimLaenge, bestaetigenKnopf, stand2, anmeldung, fehler });
    } finally { await ctx.close(); }
  });

  /* ------------------------------- Rückweg --------------------------------- */
  async function zuruecknehmen() {
    if (ZURUECK) return;
    ZURUECK = true;
    const erg = {};
    if (E15.eingerichtet) {
      const r = await schreibenAls("leitung", (m) => {
        m.personen = m.personen.map((p) => (p.id === E15.person ? { ...p, zugehoerigkeit: E15.zugVorher } : p));
        m.einheiten = m.einheiten.filter((e) => e.id !== E15.einheit);
        if (m.einsatzbereiche) for (const k of Object.keys(m.einsatzbereiche)) if (m.einsatzbereiche[k] === E15.einheit || k.endsWith(`|${MORGEN}`)) delete m.einsatzbereiche[k];
      });
      erg.e15 = kurz(r);
    }
    /* W9-B6: einen offenen Stempel schließen (die Wiederherstellung spielt einstempeln ohnehin zurück). */
    const st = ((await lesen()).bestand.mandanten[0].einstempeln || {})[`${PID}|${HEUTE}`];
    if (st && st.start && !st.ende) { await warte(); erg.stempelEnde = kurz(await api("/api/stempeln", { methode: "POST", token: await tok("mitarbeiter"), rumpf: { datum: HEUTE, art: "ende", positionGrund: "nicht-verfuegbar" } })); }
    if (SICHERUNG) {
      const tL = await tok("leitung", true);
      const g = await api("/api/bestand", { token: tL });
      await warte();
      const w = await api("/api/wiederherstellen", { methode: "POST", token: tL, rumpf: { marke: SICHERUNG, etag: g.etag } });
      erg.wiederherstellen = kurz(w);
    }
    return erg;
  }

  pruefe("Rückweg: Wiederherstellen, Übergabe bleibt (E-11), Rest wie vorher", async () => {
    const vorU = ((await lesen()).bestand.mandanten[0].uebergaben || []).find((u) => u.id === UID);
    const erg = await zuruecknehmen();
    const ende = (await lesen("leitung")).bestand.mandanten[0];
    const nachU = (ende.uebergaben || []).find((u) => u.id === UID);
    probe({ bereich: "E-11", route: "POST /api/wiederherstellen (Sicherung vor der Übergabe)", rolle: "leitung", erwartet: "200; Übergabe samt Ergänzung bleibt byte-gleich",
      tatsaechlich: `${erg.wiederherstellen}; Übergabe ${nachU ? (gleich(nachU, vorU) ? "unverändert" : "verändert") : "fehlt"}`,
      ok: /^200/.test(String(erg.wiederherstellen)) && !!vorU && gleich(nachU, vorU) });
    /* Bewusst nicht zurückgenommen: Protokoll und Änderungsspur, die Prüf-Übergabe (E-11) und Stempel samt Ist
       (die Wiederherstellung behält Stempel aus dem aktuellen Stand). Ein leeres Objekt gilt wie ein fehlendes Feld. */
    const erlaubt = new Set(["protokoll", "aenderungen", "uebergaben", "nachrichten", "stand", "version", "einstempeln", "erfassung"]);
    const norm = (v) => (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length ? undefined : v);
    const abweichend = [...new Set([...Object.keys(START), ...Object.keys(ende)])].filter((k) => !erlaubt.has(k) && !gleich(norm(START[k]), norm(ende[k])));
    const stempelRest = Object.keys(ende.einstempeln || {}).filter((k) => !(START.einstempeln || {})[k]).length;
    const nachrichtenNeu = (ende.nachrichten || []).filter((n) => !(START.nachrichten || []).some((x) => x.id === n.id)).map((n) => n.art);
    probe({ bereich: "Rückweg", route: "Betrieb nach dem Lauf", rolle: "leitung", erwartet: "gleich wie vorher (außer Protokoll, Änderungsspur, Prüf-Übergabe)",
      tatsaechlich: `abweichende Felder: ${abweichend.join(", ") || "keine"}; neue Mitteilungen: ${nachrichtenNeu.join(",") || "keine"}; neue Stempel (bleiben bewusst): ${stempelRest}`,
      ok: abweichend.length === 0 && nachrichtenNeu.length === 0 });
    notiz("rueckweg", { ...erg, abweichend, nachrichtenNeu, stempelRest, uebergabeBleibt: !!nachU && gleich(nachU, vorU) });
  });

  test.afterAll(async () => { befundBericht(); if (!ZURUECK) notiz("rueckweg", { nachgeholt: await zuruecknehmen().catch((e) => maskieren(String(e.message))) }); });
});

const text = (t) => String(t || "").replace(/\s+/g, " ").trim();

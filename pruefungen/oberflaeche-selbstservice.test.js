/* ==========================================================================
   OBERFLÄCHE — Selbstservice der Beschäftigten und Folgen der Server-Sicht

   Eine Browserprüfung gibt es in diesem Repository nicht (kein jsdom, kein
   Playwright). Geprüft wird deshalb der Quelltext an den Stellen, die
   Commit 2b korrigiert hat — so, dass ein Rückfall auffällt:

   - selbstEintragen, selbstAustragen und notrufSenden lasen die eigene
     Person aus (m.session || {}).personId. `m` ist dort der Betrieb, eine
     Sitzung hat er nicht — alle drei taten nichts.
   - Krankmeldung und Notruf versprachen eine Benachrichtigung, die es
     (noch) nicht gibt.
   - Ansichten, die mit den gekürzten Daten der Beschäftigten falsch oder
     leer wären, sind an das passende Recht gebunden.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { appQuelle } from "./app-quelle.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { BEREICHE, NAV_KUNDE, ansichtErlaubt } from "../src/app/navigation.js";
import { MATRIX_STD } from "../src/lib/rollen.js";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const APP = appQuelle().replace(/\r\n/g, "\n");

/** Der Quelltext einer Aktion `name: (…) => mUpd(…)` bis zur nächsten Aktion. */
function aktion(name) {
  const i = APP.indexOf(`      ${name}: (`);
  if (i < 0) throw new Error(`Aktion nicht gefunden: ${name}`);
  const rest = APP.slice(i + 1);
  const ende = rest.search(/\n {6}[a-zA-Z]+: (\(|async)/);
  return APP.slice(i, i + 1 + ende);
}
/** Der Quelltext einer Komponente `function Name(` bis zur nächsten Funktion. */
function funktion(name) {
  const i = APP.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`Funktion nicht gefunden: ${name}`);
  const ende = APP.indexOf("\nfunction ", i + 10);
  return APP.slice(i, ende < 0 ? undefined : ende);
}
const recht = (view) => {
  const t = new RegExp(`\\["${view}", "[^"]+", ("[^"]*"|null)\\]`).exec(APP);
  if (!t) throw new Error(`Ansicht nicht gefunden: ${view}`);
  return JSON.parse(t[1]);
};

describe("die eigene Person kommt aus der Sitzung, nicht aus dem Betrieb", () => {
  for (const name of ["selbstEintragen", "selbstAustragen", "notrufSenden"]) {
    it(`${name} verwendet sitz.person`, () => {
      const q = aktion(name);
      expect(q).toContain("const pid = sitz.person ? sitz.person.id : null;");
      expect(q).not.toMatch(/\(m\.session \|\| \{\}\)\.personId;/);
    });
  }
  it("nirgends mehr eine Sitzung am Betrieb ohne Rückfall", () => {
    const treffer = [...APP.matchAll(/\((?:m|mm|mandant)\.session \|\| \{\}\)\.personId([^\n]*)/g)];
    for (const t of treffer) expect(t[1], t[0]).toMatch(/\|\| sitz\.person\.id/);
  });
});

describe("keine Erfolgsmeldung verspricht eine Zustellung", () => {
  const sperrwoerter = /benachrichtigt|unterrichtet|zugestellt|informiert|sofort/;
  it("4. Krankmeldung", () => {
    const q = funktion("Krankmeldung");
    expect(q).not.toMatch(/benachrichtigt|zugestellt|informiert/);
    expect(aktion("krankmelden")).not.toMatch(/melde\([^)]*(benachrichtigt|unterrichtet|informiert)/);
  });
  it("5. Notruf: Blatt und Rückmeldung", () => {
    const i = APP.indexOf('titel="Hilfe anfordern">');
    const blatt = APP.slice(i, APP.indexOf("</MBlatt>", i));
    const text = blatt.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");     // Kommentare zählen nicht
    expect(text).not.toMatch(sperrwoerter);
    expect(text).toContain("sichtbar");
    const melde = /melde\(([^;]*)\);/.exec(aktion("notrufSenden"))[1];
    expect(melde).not.toMatch(sperrwoerter);
    expect(melde).toContain("Hilferuf erfasst");
  });
});

describe("Krankmeldung: Beschäftigte melden, die Planung plant Ersatz", () => {
  const q = funktion("Krankmeldung");
  it("6. wer nur die eigene Meldung abgeben darf, kommt nicht in die Ersatzliste", () => {
    expect(q).toContain('const eigene = sitz.person && !darf(sitz, "staff.edit") && !darfEinheit(sitz, sitz.person.bereich);');
    expect(q).toContain("setSchritt(offen.length && !eigene ? 3 : 4)");
  });
  it("7. Planung und Leitung behalten Schritt 3 mit der Ersatzliste", () => {
    expect(q).toMatch(/schritt === 3 && luecken\[idx\][\s\S]*<Ersatzliste/);
  });
});

describe("Ansichten mit gekürzten Daten", () => {
  it("8. OffeneSchichten: Meldungen, Zähler und Eignung nur für wer die Ausschreibung verantwortet", () => {
    const q = funktion("OffeneSchichten");
    expect(q).toContain('const darfVergeben = darf(sitz, "plan.edit.unit") || darf(sitz, "plan.edit.all");');
    expect(q).toContain('const kannVerwalten = (x) => darfAlle || (darf(sitz, "plan.edit.unit") && ausschreibungDerEinheit(x, eigeneEinheit));');
    expect(q).toContain("const verwaltetAktuelle = !!a && kannVerwalten(a);");
    expect(q).toContain("{!verwaltetAktuelle ? null : lage.anzahl === 0 ? (");
    expect(q).toMatch(/!verwaltet \? \(l\.dringend \? "offen · dringend" : "offen"\)/);
    expect(q).toContain("{verwaltetAktuelle && <span>{zahl(lage.moeglich)} kämen infrage</span>}");
  });
  it("9. Lenkzeiten: ohne Pflegerecht nur die eigene Person", () => {
    const q = funktion("Lenkzeiten");
    expect(q).toMatch(/&& \(darfPflegen \|\| \(sitz\.person && p\.id === sitz\.person\.id\)\)/);
  });
  it("10. Personalakte: Konten nur bei account.view.all oder für die eigene Person", () => {
    const q = funktion("Personalakte");
    /* Seit 1e.1 über kontoSichtbar: account.view.all oder eigene Person —
       ohne Personen, deren Kontodaten die Sicht nicht enthält. */
    expect(q).toContain("const zeigt = kontoSichtbar(sitz, p);");
    expect(APP).toContain('const kontoSichtbar = (sitz, p) => sitz.person.id === p.id\n  || (darf(sitz, "account.view.all")');
    const von = q.indexOf("{zeigt && (<>");
    const bis = q.indexOf(">Abwesenheiten</Lab>");
    expect(von).toBeGreaterThan(0);
    expect(bis).toBeGreaterThan(von);
    /* Jede Anzeige von Urlaubsanspruch und Stundenkonto liegt im zeigt-Block. */
    /* sgnIst: das Konto darf null sein (E1) und erscheint dann als „–". */
    for (const stelle of ["url.rest", "url.anspruch", "url.genommen", "sgnIst(kto)", "kontoVerlauf(m, p"]) {
      const orte = [];
      for (let o = q.indexOf(stelle); o >= 0; o = q.indexOf(stelle, o + 1)) orte.push(o);
      expect(orte.length, stelle).toBeGreaterThan(0);
      for (const o of orte) expect(o > von && o < bis, stelle).toBe(true);
    }
  });
  it("Lagebild: Konten und offene Anträge nur mit dem passenden Recht", () => {
    const q = funktion("Lagebild");
    /* Seit WP-10 (Leitstand aus Kette A) als Kacheln von Kennzahlen; die
       Bedingung steht unverändert vor jeder der beiden Kacheln, und es gibt
       keine zweite, ungeschützte. */
    expect(q).toContain('darf(sitz, "account.view.all") && { label: "Konten über Grenze"');
    expect(q).toContain('darf(sitz, "req.approve.unit") && { label: "Offene Anträge"');
    expect(q.split('label: "Konten über Grenze"').length - 1).toBe(1);
    expect(q.split('label: "Offene Anträge"').length - 1).toBe(1);
    expect(q).not.toContain('<Kpi label="Konten über Grenze"');
    expect(q).not.toContain('<Kpi label="Offene Anträge"');
  });
  it("Schutzbefunde nur für Rollen mit vollständigem Betrieb", () => {
    expect(APP).toContain('const BEFUNDE_AUS_PERSONENDATEN = ["schutz", "vorsorge", "einschraenkung"];');
    /* Seit 1e.1: mit plan.edit.unit alle Befunde außer den personenbezogenen
       zu Personen, deren Merkmale die Sicht nicht enthält (sichtbereich "fremd"). */
    expect(funktion("befundeFuer")).toContain('if (darf(sitz, "plan.edit.unit"))');
    expect(funktion("befundeFuer")).toContain("personFremd(sitz.mandant, b.personId)");
    expect(funktion("tagesaufgaben")).toContain("befundeFuer(sitz, pruefen(m, d0, addDays(d0, 13)))");
    /* Pin nachgeführt (Koordinator 2026-12-03): Seit E-15 Schritt 5 (09bb0fa8, Bereichsfilter) rechnet das Lagebild über
       befundeImBereich. Die Aussage bleibt: befundeFuer(sitz, …) umschließt beide Zweige (Bereich und ganzer Betrieb),
       keiner geht an der Rollenprüfung vorbei; das Lagebild ruft genau diesen Weg für die nächsten 14 Tage. */
    expect(funktion("Lagebild")).toContain("befundeImBereich(sitz, m, bereich, d0, addDays(d0, 13), { ohneBereich })");
    const imBereich = funktion("befundeImBereich");
    expect(imBereich).toContain("return befundeFuer(sitz, einheit ? pruefenEinheit(m, einheit, von, bis) : pruefen(m, von, bis));");
    expect(imBereich.match(/\breturn\b/g)).toHaveLength(2);
    expect(imBereich).toContain("if (ohneBereich) return [];");
    /* Ebenso die Prüfansicht (E-15 Schritt 5): über pruefBefunde, befundeFuer(sitz, …) umschließt beide Zweige. */
    expect(funktion("Pruefung")).toContain("pruefBefunde(sitz, bereich, von, bis, { ohneBereich })");
    const pb = funktion("pruefBefunde");
    expect(pb).toContain("return befundeFuer(sitz, einheit ? pruefenEinheit(m, einheit, von, bis) : pruefen(m, von, bis));");
    expect(pb.match(/\breturn\b/g)).toHaveLength(2);
    expect(pb).toContain("if (ohneBereich) return [];");
    expect(APP).toContain("befundeFuer(sitz, pruefen(m, heute(), addDays(heute(), 13)))");
  });
  it("Tagesnotizen nur mit Planungsrecht", () => {
    expect(APP).toMatch(/\{darf\(sitz, "plan\.edit\.unit"\) && \(\n\s+<div[^\n]*\n\s+<Btn size="sm" kind="quiet" onClick=\{\(\) => akt\.oeffneNotizen\(`tag\|/);
  });
});

describe("11. Navigation: nur die drei Ansichten mit vollständigem Datenbedarf sind enger", () => {
  it("Übergabe, Dienstbuch, Belastbarkeit verlangen plan.edit.unit", () => {
    expect(recht("uebergabe")).toBe("PAKET:uebergabe|plan.edit.unit");
    expect(recht("buch")).toBe("plan.edit.unit");
    expect(recht("belastbarkeit")).toBe("plan.edit.unit");
  });
  it("erlaubt() prüft Paket und Zusatzrecht", () => {
    expect(APP).toContain('const [paket, zusatz] = recht.slice(6).split("|");');
    expect(APP).toContain("return kann(sitz.mandant, paket) && (!zusatz || darf(sitz, zusatz));");
  });
  it("die übrigen Ansichten behalten ihr Recht", () => {
    const erwartet = { start: null, lage: "plan.view.unit", plan: "plan.view.all", einsatz: "plan.view.unit",
      notrufe: "plan.view.unit", offene: null, antraege: "req.approve.unit", boerse: "req.create",
      personal: "staff.view", pruef: "plan.view.all", /* WP-27: für den Betriebsrat gesperrt, Recht sonst gleich */ lenkzeiten: "OHNE_BR:plan.view.unit",
      belastung: "plan.edit.unit", nachweis: "plan.edit.unit", selbstplan: "plan.edit.unit" };
    for (const [view, r] of Object.entries(erwartet)) expect(recht(view), view).toBe(r);
  });
});

/* P1 (Betreiberentscheidung 2026-11-29): Die Belastungsverteilung je Person (Name, Rangfolge, Ausreißer) bekommt der
   Betriebsrat nicht mehr — er hat die Auswertung mit Kleingruppenschutz und den Plan selbst — und ein Zugang der
   Altrolle „kunde" ebenso nicht (wie die Planer-Verteilung). Leitung, Planung und Schichtverantwortung behalten den
   Eintrag (Recht unverändert); die Schichtverantwortung sieht nach P1-A (entschieden 2026-11-29) nur den eigenen
   Bereich ohne Rangfolge, Ausreißer und Warnfarbe (verteilung.jsx, sicht-schichtverantwortung.test.js).
   Rolle × Ansicht über die echte Navigation und Rollenmatrix. */
describe("12. Navigation: Verteilung nicht für Betriebsrat und Kundenzugang (P1)", () => {
  const sitzung = (rolle, zugangRolle) => ({ rolle, ...(zugangRolle ? { zugangRolle } : {}),
    person: { rolle, imSchichtdienst: true, bereich: "ALLE" }, mandant: { matrix: MATRIX_STD } });
  const sichtbar = (s) => NAV_KUNDE.filter(([, , r]) => ansichtErlaubt(s, r)).map(([id]) => id);
  it("Eintrag und Recht: OHNE_BR_KUNDE:staff.view", () => {
    expect(BEREICHE.flatMap((b) => b.views).filter(([id]) => id === "verteilung")).toEqual([["verteilung", "Verteilung", "OHNE_BR_KUNDE:staff.view"]]);
  });
  it.each([["leitung", true], ["planer", true], ["subplaner", true], ["betriebsrat", false], ["mitarbeiter", false]])("Rolle %s: Verteilung %s", (rolle, ja) => {
    expect(sichtbar(sitzung(rolle)).includes("verteilung")).toBe(ja);
  });
  it("Kundenzugang: weder mit Leitungs- noch mit Planungsperson; die übrigen staff.view-Ansichten bleiben", () => {
    for (const rolle of ["leitung", "planer", "subplaner", "betriebsrat"]) {
      const v = sichtbar(sitzung(rolle, "kunde"));
      expect(v.includes("verteilung"), rolle).toBe(false);
      if (rolle !== "betriebsrat") expect(v, rolle).toEqual(expect.arrayContaining(["personal", "quals", "nachweise"]));
    }
  });
  it("Betriebsrat behält Plan, Personal und die Auswertung mit Kleingruppenschutz", () => {
    expect(sichtbar(sitzung("betriebsrat"))).toEqual(expect.arrayContaining(["plan", "personal", "brauswertung"]));
  });
  it("übrige Präfixe unverändert: OHNE_BR sperrt den Kundenzugang nicht", () => {
    expect(ansichtErlaubt(sitzung("leitung", "kunde"), "OHNE_BR:plan.view.unit")).toBe(true);
    expect(ansichtErlaubt(sitzung("betriebsrat"), "OHNE_BR:plan.view.unit")).toBe(false);
  });
});

/* Commit 1d.2: „Zeiten bestätigen" lief über das allgemeine Speichern. Der
   Server verwarf unzulässige Angaben still, die Oberfläche hatte den Tag da
   schon als bestätigt abgehakt. Jetzt: eigener Endpunkt, Nachziehen erst
   nach Erfolg, sonst Meldung mit Grund. */
describe("Zeiten bestätigen", () => {
  const i = APP.indexOf("      bestaetigeZeit: async (");
  const q = APP.slice(i, APP.indexOf("\n      setzeEinschraenkung:", i));
  it("die eigene Zeit geht an POST /api/zeit-bestaetigen", () => {
    expect(i).toBeGreaterThan(0);
    expect(q).toContain("await SP.zeitBestaetigen(d, start, ende, grund, pause, zweiterAbschnitt)");
    const sp = readFileSync(path.join(HIER, "..", "src", "speicher.js"), "utf8");
    expect(sp).toContain('fetch("/api/zeit-bestaetigen"');
  });
  it("nachgezogen wird erst nach der Antwort, mit dem Eintrag des Servers", () => {
    expect(q.indexOf("await SP.zeitBestaetigen")).toBeLessThan(q.indexOf("erg.eintrag"));
    expect(q).toMatch(/catch \(e\) \{\s*melde\(e\.message/);
  });
  it("für andere Personen bleibt es beim gewöhnlichen Speichern", () => {
    expect(q).toContain("pid !== sitz.person.id");
  });
});

/* Commit 1d.3: Die Stempeluhr meldete auch nach einem gescheiterten Schreiben
   Erfolg, und die Oberfläche baute daraus eine eigene Kopie. Jetzt wird der
   gespeicherte Eintrag des Servers übernommen; ein Fehler ändert lokal nichts. */
describe("Stempeln", () => {
  /* WP-16: fünfter Wert die Pause beim Ausstempeln — Anker und Muster lassen ihn zu, die Aussagen bleiben. */
  const i = APP.indexOf("      stempeln: async (pid, datum, art, koord, pause = null) => {");
  const q = APP.slice(i, APP.indexOf("\n      setzeVerfuegbarkeit:", i));
  /* Seit WP-07 steht das Übernehmen der Serverantwort in stempelUebernehmen —
     dieselbe Stelle für sofort und später (Stempelpuffer) gesendete Stempel. */
  const u0 = APP.indexOf("    const stempelUebernehmen = async (pid, eintraege) => {");
  const u = APP.slice(u0, APP.indexOf("\n    };", u0));
  it("übernimmt eintrag und erfassung des Servers, baut keine eigene Kopie", () => {
    expect(i).toBeGreaterThan(0);
    expect(u0).toBeGreaterThan(0);
    expect(u).toContain("[k]: erg.eintrag");
    expect(u).toContain("[k]: erg.erfassung");
    expect(u).not.toContain("innerhalbStart: erg.innerhalb");
    expect(q).not.toContain("innerhalbStart: erg.innerhalb");
  });
  it("nachgezogen wird erst nach der Antwort; ein Fehler meldet nur", () => {
    /* Nur mit der Antwort des Servers: direkt (älterer Server) oder als Quittung aus dem Stempelpuffer. */
    expect(q).toMatch(/const erg = await SP\.stempeln\(datum, art, koord(?:, pause)?\);\s*await stempelUebernehmen\(pid, \[\{ datum, art, erg \}\]\);/);
    /* Quittungen aus dem Puffer gesammelt (Review L6), je eine mit der Serverantwort (q.daten). */
    expect(q).toMatch(/stempelQuittung: \(liste\) => \{[\s\S]*stempelUebernehmen\(pid, liste\.filter\(\(q\) => q && q\.daten\)/);
    expect(q.split("stempelUebernehmen(").length - 1).toBe(2);
    expect(q).toMatch(/catch \(e\) \{\s*melde\(e\.message/);
  });
});

/* Commit 1e.1: Die Schichtverantwortung bekommt Personen anderer Bereiche und
   den Springer-Pool ohne Kontodaten. Konten und daraus abgeleitete Zähler
   zeigt die Oberfläche für diese Personen nicht — sie wären falsch. */
describe("Konten und Befunde nach sichtbereich", () => {
  it("kontoSichtbar schließt fremde Bereiche und den Pool aus", () => {
    expect(APP).toContain('&& p.sichtbereich !== "fremd" && p.sichtbereich !== "pool"');
    expect(APP).toContain('const personFremd = (m, pid) =>');
  });
  it("Personal, Personalakte, Lagebild und Tagesaufgaben verwenden kontoSichtbar", () => {
    expect(funktion("Personal")).toContain("zeigt && kontoSichtbar(sitz, p)");
    expect(funktion("Personalakte")).toContain("const zeigt = kontoSichtbar(sitz, p);");
    expect(funktion("Lagebild")).toContain("kontoSichtbar(sitz, p) && stundenkonto(");
    expect(funktion("tagesaufgaben")).toMatch(/!kontoSichtbar\(sitz, x\)\) continue;\s*const k = stundenkonto\(m, x, ym, kontoOpt\);/);
  });
});

/* Commit 1e.2: Abrechnungsdaten rechnen mit der Zeiterfassung, die die
   Schichtverantwortung für andere Bereiche nicht mehr bekommt. */
describe("Abrechnungsdaten nach sichtbereich", () => {
  it("nur Personen mit sichtbaren Kontodaten (A-5 Variante A: personAktivInLohnausgabe)", async () => {
    const fn = funktion("Abrechnungsdaten");
    expect(fn).toContain("const st = freezeStatus(m, ym);");
    expect(fn).toContain("personAktivInLohnausgabe(m, p, ym, st) && kontoSichtbar(sitz, p)");
    const { readFileSync } = await import("node:fs");
    const ausgabenSrc = readFileSync("src/app/aktionen/ausgaben.js", "utf8");
    expect(ausgabenSrc).toContain("const st = freezeStatus(m, ym2);");
    expect(ausgabenSrc).toContain("personAktivInLohnausgabe(m, x, ym2, st) && kontoSichtbar(k.sitz, x)");
  });

  it("A-5 Variante A & P07: Austritt vor dem 28. zählt offen und im neuen Freeze, Alt-Freeze i: 0 bleibt ausgeschlossen", async () => {
    const { personAktivInLohnausgabe } = await import("../src/lib/fachlogik.js");
    const mOffen = {
      id: "m1",
      monatsabschluss: {},
      istEingefroren: {},
      personen: [
        { id: "p-aus", eintritt: "2026-01-01", austritt: "2026-10-15" },
        { id: "p-vor", eintritt: "2026-01-01", austritt: "2026-09-30" },
        { id: "p-neu", eintritt: "2026-10-29", austritt: null },
      ],
    };
    expect(personAktivInLohnausgabe(mOffen, mOffen.personen[0], "2026-10", null)).toBe(true);
    expect(personAktivInLohnausgabe(mOffen, mOffen.personen[1], "2026-10", null)).toBe(false);
    expect(personAktivInLohnausgabe(mOffen, mOffen.personen[2], "2026-10", null)).toBe(true);
    // Historischer Alt-Freeze (i: 0) bleibt ausgeschlossen (P07), unbekannter/gelöschter Freeze fail-closed false.
    const mAlt = {
      ...mOffen,
      monatsabschluss: { "2026-10": { abgeschlossen: true, schema: 3 } },
      istEingefroren: {
        "*|2026-10": { v: 3, da: {}, la: {} },
        "p-aus|2026-10": { i: 0 },
        "p-neu|2026-10": { i: 1 },
      },
    };
    expect(personAktivInLohnausgabe(mAlt, mAlt.personen[0], "2026-10")).toBe(false);
    expect(personAktivInLohnausgabe(mAlt, mAlt.personen[2], "2026-10")).toBe(true);
    expect(personAktivInLohnausgabe(mAlt, mAlt.personen[0], "2026-10", { unbekannt: true, grund: "geloescht" })).toBe(false);
  });
});

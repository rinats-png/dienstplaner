/* ==========================================================================
   EINSTELLUNGEN MÜSSEN WIRKEN (V4 Phase 2)

   Befund beim Funktionstest der Einstellungen: „Dichte“ speicherte
   p.dichte, aber nichts las den Wert — die Umschaltung blieb wirkungslos;
   die Dichte kam nur aus lokalem Zustand des Kopfmenüs.

   Jetzt ist die Einstellung der Person die Quelle: Sie speist den Zustand
   (Effekt auf sitz.person.dichte), und das Kopfmenü schreibt sie zurück.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { aktionenEinstellungen } from "../src/app/aktionen/einstellungen.js";
import { Einstellungen } from "../src/ansichten/einstellungen.jsx";
import { BEREICHE, ansichtErlaubt } from "../src/app/navigation.js";
import { appQuelle } from "./app-quelle.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { zusammenfuehren } from "../server/lib/rechte.mjs";

const app = appQuelle();

describe("Dichte", () => {
  it("die Einstellung schreibt p.dichte (Einstellungen)", () => {
    expect(app).toContain('akt.setzeMeineEinstellung("dichte", v)');
  });
  it("die gespeicherte Dichte der Person speist den Zustand", () => {
    expect(app).toContain("const dichtePerson = sitz && sitz.person ? sitz.person.dichte : undefined;");
    expect(app).toMatch(/useEffect\(\(\) => \{ if \(dichtePerson === "kompakt" \|\| dichtePerson === "komfortabel"\) setDicht\(dichtePerson === "kompakt"\); \}, \[dichtePerson\]\);/);
  });
  it("das Kopfmenü schreibt die Wahl in die Einstellung zurück (eine Quelle)", () => {
    expect(app).toContain('akt.setzeMeineEinstellung("dichte", an ? "kompakt" : "komfortabel")');
  });
  it("die Klasse dicht hängt am Zustand", () => {
    expect(app).toContain('`sw-root c15-hintergrund${dicht ? " dicht" : ""}');
  });
});

describe("Fehlerzustände sind für Screenreader erreichbar", () => {
  it("der Ladefehler-Bildschirm meldet Titel und Text als Hinweis (role=alert)", () => {
    expect(app).toMatch(/<div role="alert">\s*<h1 style=\{\{ fontSize: 19, fontWeight: 650, margin: "0 0 10px" \}\}>\{f\.titel\}<\/h1>/);
  });
  it("das Lade-Gerüst meldet den Zustand (role=status)", () => {
    expect(app).toContain('role="status" aria-live="polite">CENTRIC wird geladen');
  });
});

describe("Dialog Person hinzufügen weist nicht stumm ab", () => {
  it("leere Namen erzeugen eine Meldung (role=alert) statt keiner Reaktion", () => {
    expect(app).toContain('setNeuFehler("Bitte Vor- und Nachnamen angeben.")');
    expect(app).toMatch(/id="neu-person-fehler" role="alert"/);
  });
  it("die Felder tragen aria-invalid und verweisen auf die Meldung", () => {
    expect(app).toContain('aria-invalid={neuFehler && !f.vorname ? "true" : undefined}');
    expect(app).toContain('aria-invalid={neuFehler && !f.nachname ? "true" : undefined}');
    expect(app).toContain('aria-describedby={neuFehler ? "neu-person-fehler" : undefined}');
  });
  it("Leerzeichen allein zählen nicht als Name", () => {
    expect(app).toContain("!f.vorname.trim() || !f.nachname.trim()");
  });
});

describe("Dialog Person hinzufügen: Fokus bei Fehler", () => {
  it("der Fokus springt auf das erste ungültige Feld", () => {
    expect(app).toContain('document.getElementById(!f.vorname.trim() ? "neu-person-vorname" : "neu-person-nachname")');
    expect(app).toContain('id="neu-person-vorname"');
    expect(app).toContain('id="neu-person-nachname"');
  });
});

describe("Erscheinungsbild: Hell/Dunkel/System für alle Oberflächen (Entscheidung)", () => {
  it("Betreiber wählen ihr Erscheinungsbild im Kopfmenü; die Wahl gilt für das Gerät", () => {
    expect(app).toContain('const [betreiberThema, setBetreiberThema] = useState(() => v4ThemaGemerkt() || "auto");');
    expect(app).toContain("const eigene = p ? p.thema : betreiberThema;");
    expect(app).toContain("thema={istBetreiber ? betreiberThema : sitz.person.thema}");
    expect(app).toContain('onThema={istBetreiber ? setBetreiberThema : (v) => akt.setzeMeineEinstellung("thema", v)}');
  });
  it("Personen: die Wahl wird an der Person gespeichert und auf dem Gerät gemerkt", () => {
    expect(app).toContain('akt.setzeMeineEinstellung("thema", v)');
    expect(app).toContain("v4ThemaMerken(eigene);");
  });
});

describe("Beschäftigtenoberfläche (Mehr)", () => {
  it("bietet das Erscheinungsbild Hell, Dunkel, Wie das Gerät an und speichert es an der Person", () => {
    expect(app).toContain('<Seg value={p.thema || "auto"} onChange={(v) => akt.setzeMeineEinstellung("thema", v)}');
    expect(app).toContain('{ id: "auto", label: "Wie das Gerät" }');
  });
  it("Kennzahlen zeigen einen Strich statt „null“, wenn kein Wert vorliegt", () => {
    expect(app).toContain('ausl.pct == null ? "–" : `${ausl.pct} %`');
    expect(app).toContain('return r == null ? "–" : `${r} Tage`;');
  });
});

describe("W46: Anmeldeadresse (#ein-mail) kontrolliert und erfolgsabhängig", () => {
  it("kontrollierter State mit useEffect-Sync und Meldung nur bei === true", () => {
    const q = readFileSync(join(process.cwd(), "src/ansichten/einstellungen.jsx"), "utf8");
    expect(q).toContain('useState(p.email || "")');
    expect(q).toContain('useEffect(() => { setMail(p.email || ""); }, [p.id, p.email]);');
    expect(q).toContain('value={mail} onChange={(e) => setMail(e.target.value)} id="ein-mail"');
    expect(q).not.toContain('defaultValue={p.email || ""} id="ein-mail"');
    expect(q).toContain('if ((await akt.setzeAnmeldeadresse(wert)) === true) melde("Adresse geändert.");');
  });

  it("SSR rendert den aktuellen Adresswert im kontrollierten Eingabefeld", () => {
    const html = renderToStaticMarkup(h(Einstellungen, {
      sitz: {
        rolle: "kunde",
        mandant: { id: "m1", name: "Test", personen: [], dienstarten: [], standorte: [], einheiten: [] },
        person: { id: "p1", rolle: "mitarbeiter", vorname: "Ada", nachname: "Test", email: "ada@example.invalid" },
      },
      akt: {},
      gehZu: () => {},
    }));
    expect(html).toContain('id="ein-mail"');
    expect(html).toContain('value="ada@example.invalid"');
  });

  it("setzeAnmeldeadresse liefert true nur bei echter Änderung und sendet nur email (SI-01)", () => {
    let ergebnis = null;
    const mUpd = vi.fn((fn) => { ergebnis = fn({ personen: [{ id: "p1", email: "alt@example.invalid" }], adressAenderungen: [] }); });
    const sitzOk = { mandant: { id: "m1" }, person: { id: "p1", email: "alt@example.invalid" } };
    const akt = aktionenEinstellungen({ mUpd, melde: vi.fn(), ref: { current: null }, sitz: sitzOk });
    expect(akt.setzeAnmeldeadresse("alt@example.invalid")).toBe(false);
    expect(mUpd).not.toHaveBeenCalled();
    expect(akt.setzeAnmeldeadresse("neu@example.invalid")).toBe(true);
    expect(mUpd).toHaveBeenCalledTimes(1);
    expect(ergebnis.personen[0]).toEqual({ id: "p1", email: "neu@example.invalid" });
    expect(ergebnis.adressAenderungen).toEqual([]);
    const aktOhne = aktionenEinstellungen({ mUpd: vi.fn(), melde: vi.fn(), ref: { current: null }, sitz: { mandant: null, person: null } });
    expect(aktOhne.setzeAnmeldeadresse("x@example.invalid")).toBe(false);
    const aktGleich = aktionenEinstellungen({
      mUpd: vi.fn(),
      melde: vi.fn(),
      ref: { current: { mandanten: [{ id: "m1", personen: [{ id: "p1", email: "neu@example.invalid" }] }] } },
      sitz: sitzOk,
    });
    expect(aktGleich.setzeAnmeldeadresse("neu@example.invalid")).toBe(false);
  });

  it("SI-05: mobil.jsx ruft setzeAnmeldeadresse statt setzeEmail auf", () => {
    const q = readFileSync(join(process.cwd(), "src/ansichten/mobil.jsx"), "utf8");
    expect(q).toContain('if ((p.email || "") !== w) akt.setzeAnmeldeadresse(w); }}');
    expect(q).not.toContain("akt.setzeEmail(p.id, w)");
  });

  it("SI-01: zusammenfuehren erzeugt emailGeaendert/emailVorher/adressAenderungen serverseitig für alle Rollen", () => {
    const basis = () => ({
      version: 9,
      stand: 1,
      session: null,
      mandanten: [{
        id: "m1",
        name: "Test",
        einheiten: [{ id: "e1", name: "E1" }],
        dienstarten: [],
        zyklus: { wochen: 1, tage: ["-","-","-","-","-","-","-"] },
        personen: [
          { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", email: "l1-alt@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "pl1", vorname: "Pia", nachname: "Planung", rolle: "planer", bereich: "ALLE", status: "aktiv", email: "pl1-alt@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "sp1", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", status: "aktiv", email: "sp1-alt@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "ma1", vorname: "Mia", nachname: "Team", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", email: "ma1-alt@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ],
        adressAenderungen: [],
      }],
    });
    const kopie = (x) => JSON.parse(JSON.stringify(x));
    for (const [id, rolle] of [["l1", "leitung"], ["pl1", "planer"], ["sp1", "subplaner"], ["ma1", "mitarbeiter"]]) {
      const g = basis();
      const u = kopie(g);
      const p = u.mandanten[0].personen.find((x) => x.id === id);
      p.email = `${id}-neu@example.invalid`;
      const res = zusammenfuehren(g, u, { rolle, person: id, mandantId: "m1", betrieb: 0 });
      expect(res.verweigert, rolle).toBeFalsy();
      const gespeichert = res.mandanten[0];
      const pNeu = gespeichert.personen.find((x) => x.id === id);
      expect(pNeu.email, rolle).toBe(`${id}-neu@example.invalid`);
      expect(pNeu.emailVorher, rolle).toBe(`${id}-alt@example.invalid`);
      expect(typeof pNeu.emailGeaendert, rolle).toBe("string");
      expect(gespeichert.adressAenderungen[0]).toMatchObject({
        personId: id,
        von: `${id}-alt@example.invalid`,
        nach: `${id}-neu@example.invalid`,
      });
      expect(typeof gespeichert.adressAenderungen[0].zeit, rolle).toBe("string");
    }

    // Fälschungsschutz ohne echte E-Mail-Änderung
    const gSpoof = basis();
    const uMa = kopie(gSpoof);
    const maSpoof = uMa.mandanten[0].personen.find((x) => x.id === "ma1");
    maSpoof.emailGeaendert = "2099-01-01T00:00:00.000Z";
    maSpoof.emailVorher = "fake@example.invalid";
    uMa.mandanten[0].adressAenderungen = [{ personId: "ma1", von: "fake@example.invalid", nach: "x@example.invalid", zeit: "2099-01-01T00:00:00.000Z" }];
    const rMa = zusammenfuehren(gSpoof, uMa, { rolle: "mitarbeiter", person: "ma1", mandantId: "m1", betrieb: 0 });
    expect(rMa.verweigert).toBeFalsy();
    expect(rMa.mandanten[0].personen.find((x) => x.id === "ma1").emailGeaendert).toBeUndefined();
    expect(rMa.mandanten[0].personen.find((x) => x.id === "ma1").emailVorher).toBeUndefined();
    expect(rMa.mandanten[0].adressAenderungen).toEqual([]);

    const uSp = kopie(gSpoof);
    uSp.mandanten[0].personen.find((x) => x.id === "sp1").emailGeaendert = "2099-01-01T00:00:00.000Z";
    const rSp = zusammenfuehren(gSpoof, uSp, { rolle: "subplaner", person: "sp1", mandantId: "m1", betrieb: 0 });
    expect(rSp.verweigert).toBeTruthy();

    // Löschlauf erzeugt keinen Adressänderungs-Vermerk
    const uLoesch = kopie(gSpoof);
    uLoesch.mandanten[0].personen.find((x) => x.id === "ma1").email = null;
    const rLoesch = zusammenfuehren(gSpoof, uLoesch, { rolle: "leitung", person: "l1", mandantId: "m1", betrieb: 0 }, { loeschlauf: true });
    expect(rLoesch.verweigert).toBeFalsy();
    expect(rLoesch.mandanten[0].adressAenderungen).toEqual([]);
  });
});

describe("W-OP-51: Einstellungen Startansicht & Betriebsrat-Schreibgrenzen", () => {
  const basisMandant = () => ({ id: "m1", name: "Test", personen: [], dienstarten: [], standorte: [], einheiten: [], abwesenheiten: [], einstellungen: {} });
  const renderEinst = (person) => renderToStaticMarkup(h(Einstellungen, {
    sitz: { rolle: "kunde", zugangRolle: person.rolle, mandant: basisMandant(), person },
    akt: {},
    gehZu: () => {},
  }));

  it("Startansicht listet alle per ansichtErlaubt freigegebenen Ansichten nach BEREICHE gruppiert (kein .slice(0, 12))", () => {
    const leitung = { id: "l1", rolle: "leitung", vorname: "Lea", nachname: "Leitung", bereich: "ALLE", imSchichtdienst: true };
    const htmlLeitung = renderEinst(leitung);
    const startSel = htmlLeitung.match(/<select[^>]*aria-label="Startansicht"[^>]*>([\s\S]*?)<\/select>/);
    expect(startSel).toBeTruthy();
    const selHtml = startSel[1];
    const sitzL = { rolle: "kunde", zugangRolle: "leitung", mandant: basisMandant(), person: leitung };
    for (const bereich of BEREICHE) {
      const erlaubte = bereich.views.filter((v) => ansichtErlaubt(sitzL, v[2]));
      if (!erlaubte.length) continue;
      expect(selHtml, `optgroup ${bereich.label}`).toContain(`<optgroup label="${bereich.label}">`);
      for (const [id, label] of erlaubte) {
        const labelEsc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/&/g, "&amp;");
        expect(selHtml, `option ${id}`).toMatch(new RegExp(`<option value="${id}"(?: selected="")?>${labelEsc}</option>`));
      }
    }
    /* Default "start" ist als Option vorhanden und vorausgewählt. */
    expect(selHtml).toContain('<option value="start" selected="">Start</option>');
    /* Späte Einträge jenseits Index 12 sind wählbar. */
    expect(selHtml).toContain('<option value="abrechnung">Abrechnungsdaten</option>');
    expect(selHtml).toContain('<option value="einstellungen">Einstellungen</option>');
    expect(selHtml).toContain('<option value="rechtliches">Rechtliches</option>');

    /* Beschäftigte sehen nur ihre erlaubten Ansichten und keine leeren optgroups. */
    const ma = { id: "m1", rolle: "mitarbeiter", vorname: "Max", nachname: "Muster", imSchichtdienst: true };
    const selMa = renderEinst(ma).match(/<select[^>]*aria-label="Startansicht"[^>]*>([\s\S]*?)<\/select>/)[1];
    expect(selMa).not.toContain('value="abrechnung"');
    expect(selMa).not.toContain('value="datenschutz"');
    expect(selMa).toContain('<option value="rechtliches">Rechtliches</option>');
  });

  it("Betriebsrat sieht keine Schreib-UI für Anmeldeadresse, Kalender/Weckruf oder Benachrichtigungen", () => {
    const br = { id: "b1", rolle: "betriebsrat", vorname: "Bea", nachname: "Rat", imSchichtdienst: true, email: "br@example.invalid" };
    const htmlBr = renderEinst(br);
    expect(htmlBr).toContain("Darstellung");
    expect(htmlBr).toContain('aria-label="Startansicht"');
    expect(htmlBr).toContain("Rolle");
    expect(htmlBr).toContain('data-br-mailbestaetigung=""');
    expect(htmlBr).toContain("Hinterlegte Adresse: br@example.invalid");
    expect(htmlBr).not.toContain('id="ein-mail"');
    expect(htmlBr).not.toContain("Anmeldeadresse");
    expect(htmlBr).not.toContain("Kalender und Weckzeiten");
    expect(htmlBr).not.toContain("Weckruf zur Schicht");
    expect(htmlBr).not.toContain("Benachrichtigungen");
    expect(htmlBr).not.toContain("E-Mail insgesamt");
    expect(htmlBr).not.toContain("Gerätemitteilungen insgesamt");

    const htmlBrOhnePerson = renderToStaticMarkup(h(Einstellungen, {
      sitz: { rolle: "kunde", zugangRolle: "betriebsrat", mandant: { ...basisMandant(), sichtGeltung: { einheit: "ALLE" } }, person: br },
      akt: {},
      gehZu: () => {},
    }));
    expect(htmlBrOhnePerson).not.toContain("data-br-mailbestaetigung");

    const htmlBrDemo = renderToStaticMarkup(h(Einstellungen, {
      sitz: { rolle: "kunde", zugangRolle: "betriebsrat", demo: true, mandant: basisMandant(), person: br },
      akt: {},
      gehZu: () => {},
    }));
    expect(htmlBrDemo).not.toContain("data-br-mailbestaetigung");

    const ma = { id: "m1", rolle: "mitarbeiter", vorname: "Max", nachname: "Muster", imSchichtdienst: true, email: "ma@example.invalid" };
    const htmlMa = renderEinst(ma);
    expect(htmlMa).toContain('id="ein-mail"');
    expect(htmlMa).toContain("Kalender und Weckzeiten");
    expect(htmlMa).toContain("Benachrichtigungen");
    expect(htmlMa).not.toContain("data-br-mailbestaetigung");
  });
});

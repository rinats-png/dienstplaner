/* ==========================================================================
   W215 Teil 1b/2 (N-07): Masken der Betreiberkonsole — Vertragsdaten und Aufbewahrungsregister (src/ansichten/lohnfreigabe-freigaben.jsx).
   Dunkel: ohne Antwort des Servers (404 → null) erscheint nichts. Serverseitig gerendert, synthetische Daten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VertragsdatenKarte, VertragsunterlagenKarte, RegelregisterKarte, vertragsunterlagenMeldung, selbstbuchungMeldung } from "../src/ansichten/lohnfreigabe-freigaben.jsx";
import { preisankuendigungVorschau } from "../server/lib/vertragsankuendigung.mjs";

const lies = (p) => readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
const hist = [
  { nr: 1, von: null, nach: "testbetrieb", am: "2026-12-01", durch: "betreiber-abc", vermerk: null },
  { nr: 2, von: "testbetrieb", nach: "aktiv", am: "2026-12-06", durch: "betreiber-abc", vermerk: "Vertrag unterzeichnet und eingegangen." },
];
const vertrag = { raum: "r1", mandantId: "m1", status: "aktiv", historie: hist };
const liste = { vertraege: [{ raum: "r1", mandantId: "m1", status: "aktiv" }], unlesbar: 0 };
const regeln = { regeln: [{ name: "uebergaben", regelId: "AUFB-UEBERGABE-01", tafelStatus: "vorlaeufig", versionen: 1,
  wirksam: { nr: 1, status: "vorlaeufig", gueltigAb: "2026-12-01" }, geplant: null, wirktAufLoeschlauf: false }],
historie: [{ nr: 1, regel: "uebergaben", version: 1, am: "2026-12-01", status: "vorlaeufig", gueltigAb: "2026-12-01" }],
loeschwirkung: { freigegeben: false }, karenzTage: 30 };

describe("W215 Masken: dunkel", () => {
  it("M1 ohne Antwort (Schalter aus, 404 → null) rendern beide Karten nichts", () => {
    expect(renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: null }))).toBe("");
    expect(renderToStaticMarkup(h(RegelregisterKarte, { vorgabe: null }))).toBe("");
  });
});

describe("W215 Masken: Vertragsdaten", () => {
  it("M2 Liste, Historie, Übergang mit Pflichtvermerk und Codefeld; Hinweis: keine Löschung, S-9 rechtlich offen", () => {
    const html = renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: liste, detailVorgabe: vertrag }));
    expect(html).toContain("data-vertragsdaten");
    expect(html).toContain("r1 / m1");
    expect(html).toContain("Vertrag unterzeichnet und eingegangen.");
    expect(html).toContain("Vermerk (Pflicht)");
    expect(html).toContain("Code aus der Authenticator-App");
    expect(html).toMatch(/löst keine Löschung aus/);
    expect(html).toMatch(/S-9/);
    expect(html).toContain("Gekündigt");           // einziger Folgestatus von „aktiv“
    expect(html).not.toContain("Abgeschlossen</option>");
  });
  it("M3 abgeschlossener Vertrag: kein weiterer Übergang; Fehler als Hinweis", () => {
    const html = renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: liste, detailVorgabe: { ...vertrag, status: "abgeschlossen" }, fehlerVorgabe: "Nicht erreichbar." }));
    expect(html).toContain("kein weiterer Übergang");
    expect(html).toContain("Nicht erreichbar.");
  });
});

describe("Nr. 65/66: Laufzeit", () => {
  it("L2 Abschnitt, frühestes Ende und Entwurfshinweis, keine Beträge", () => {
    const laufzeit = { abschnitt: { art: "monat", von: "2028-01-15", bis: "2028-02-14", jahresbindungAbgelaufen: true },
      kuendigung: { ok: true, wirksamZum: "2028-02-14" }, hinweis: "Ungeprüfter Entwurf: Prüfstand." };
    const html = renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: liste, detailVorgabe: { ...vertrag, laufzeit } }));
    expect(html).toContain("frühestens zum 2028-02-14");
    expect(html).toContain("keine neue Jahresbindung");
    expect(html).toContain("Ungeprüfter Entwurf");
    expect(html).not.toMatch(/€/);
  });
  it("L4 Nr. 70 / BE-18/19/21: Termine nur bei dokumentiertem Vertragsende, mit Entwurfshinweis", () => {
    const fristen = { termine: [{ tag: 14, datum: "2027-01-14", text: "Erste Erinnerung", erreicht: true }], hinweis: "Ungeprüfter Entwurf: Prüfstand." };
    expect(renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: liste, detailVorgabe: { ...vertrag, fristen } }))).not.toContain("data-fristen");
    const html = renderToStaticMarkup(h(VertragsdatenKarte, {
      vorgabe: liste,
      detailVorgabe: { ...vertrag, kuendigungAm: "2026-12-01", vertragsendeAm: "2027-01-01", fristen },
    }));
    expect(html).toContain("data-fristen");
    expect(html).toContain("2027-01-17");
    expect(html).toContain("2027-01-28");
    expect(html).toContain("2027-01-31");
    expect(html).toContain("Vorwarnung sieben Tage vor der tatsächlich zulässigen Löschung. Zieltermin 2027-03-02 vorbehaltlich der Aufbewahrungsprüfung.");
    expect(html).toContain("2027-03-02");
    expect(html).toContain("Ungeprüfter Entwurf");
  });
});

describe("Nr. 75: Vertragsunterlagen der Leitung", () => {
  it("L6 ohne Daten oder ohne freigegebene Fassung keine Karte; Schaltflächen erst nach der Erklärung", () => {
    expect(renderToStaticMarkup(h(VertragsunterlagenKarte, {}))).toBe("");
    expect(renderToStaticMarkup(h(VertragsunterlagenKarte, { vorgabe: { freigegeben: null, historie: [] } }))).toBe("");
    const freigegeben = { fassung: "P1", dokumente: [{ id: "agb", sha256: "ab12" }, { id: "avv", sha256: "cd34" }] };
    const html = renderToStaticMarkup(h(VertragsunterlagenKarte, { vorgabe: { freigegeben, historie: [], hinweis: "Ungeprüfter Entwurf: Prüfstand." } }));
    expect(html).toContain("Fassung P1");
    expect(html).toContain("Ungeprüfter Entwurf");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:<[^>]+>)*AGB und AVV zustimmen/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:<[^>]+>)*Vertrag kündigen/);
  });
});

describe("Nr. 63: Zahlungsstufen", () => {
  it("L5 Stufen je Rechnung mit Entwurfshinweis", () => {
    const zahlung = { rechnungen: [{ nummer: "R-7", termine: [{ tag: 3, datum: "2027-01-03", text: "Erinnerung", erreicht: true }] }], hinweis: "Ungeprüfter Entwurf: Prüfstand." };
    const html = renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: liste, detailVorgabe: { ...vertrag, zahlung } }));
    expect(html).toContain("2027-01-03");
    expect(html).toContain("Termine zur Rechnung R-7");
    expect(html).toContain("Ungeprüfter Entwurf");
  });
});

describe("W215 Masken: Aufbewahrungsregister", () => {
  it("M4 Regeln, Historie, Hinweis ohne Löschwirkung; keine Frist (Monate) wird abgefragt", () => {
    const html = renderToStaticMarkup(h(RegelregisterKarte, { vorgabe: regeln }));
    expect(html).toContain("data-regelregister");
    expect(html).toContain("AUFB-UEBERGABE-01");
    expect(html).toContain("ohne Löschwirkung");
    expect(html).toMatch(/wirkt nicht auf den Löschlauf/);
    expect(html).toContain("Historie");
    expect(html).not.toMatch(/Monate|Frist in/);
  });
  it("M5 Änderung vorschlagen: Status nur vorläufig oder bestätigt, Begründung, Rechtsgrundlage, Vorschau-Zahlen", () => {
    const vorschau = { tag: "2027-01-15", zusaetzlich: 3, entfaellt: 0, betriebe: 2, raeume: 1, uebersprungen: 0, hash: "a".repeat(64) };
    const html = renderToStaticMarkup(h(RegelregisterKarte, { vorgabe: regeln, vorschauVorgabe: vorschau, antragVorgabe: "uebergaben" }));
    expect(html).toContain("Begründung (Pflicht)");
    expect(html).toContain("Rechtsgrundlage: Fundstelle");
    expect(html).toContain("vorläufig");
    expect(html).toContain("bestätigt");
    expect(html).toContain("3 Einträge zusätzlich fällig");
    expect(html).toContain("keine Wirkung auf den Löschlauf");
  });
  it("M6 Löschwirkung freigegeben wird sichtbar gekennzeichnet (nie verschwiegen)", () => {
    const html = renderToStaticMarkup(h(RegelregisterKarte, { vorgabe: { ...regeln, loeschwirkung: { freigegeben: true } } }));
    expect(html).toContain("Löschwirkung freigegeben");
  });
});

describe("W215 Masken: Quelltext", () => {
  it("M7 keine Farbliterale, kein Radius-Literal, Frist-Eingabe nur optional/gegated im Regelregister (R-3); Codefeld wird nach jeder Anfrage geleert", () => {
    const q = lies("src/ansichten/lohnfreigabe-freigaben.jsx");
    expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(q).not.toMatch(/borderRadius: *\d/);
    expect(q).toMatch(/\{hatFristFeld && \(\s*<Field label="Regelfrist in Monaten \(optional\)"/);
    expect(q).toMatch(/min=\{a\.name === "plandaten" \? 24 : 1\} max=\{600\}/);
    const vorRegelregister = q.slice(0, q.indexOf("const LEER_ANTRAG ="));
    const nachRegelregister = q.slice(q.indexOf("export function Identitaetsklaerung"));
    expect(vorRegelregister).not.toMatch(/monate/i);
    expect(nachRegelregister).not.toMatch(/monate/i);
    expect(q).toMatch(/finally \{ setCode\(""\)/);
  });
});

describe("Nr. 69/73: Ankündigungen (nur Anzeige)", () => {
  it("Termine der Preisankündigung; Unterauftragsverarbeiter nur, wenn angekündigt", () => {
    const u = { kennung: "u1", geplantAm: "2027-02-01", dienstleister: "Beispiel", zweck: "z", verarbeitung: "v", speicherregion: "r",
      datenschutzgrundlage: "d", einspruch: "e", vollstaendig: true, stufen: [{ datum: "2027-01-04" }] };
    const preisankuendigung = preisankuendigungVorschau({ heute: "2027-01-01" });
    const html = renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: { ...liste, unterauftraege: { ankuendigungen: [u], hinweis: "Entwurf." } },
      detailVorgabe: { ...vertrag, preisankuendigung } }));
    expect(html).toContain("frühestens ab 2027-04-01");
    expect(html).toContain("Beispiel, geplant ab 2027-02-01");
    expect(renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: { ...liste, unterauftraege: { ankuendigungen: [] } } }))).not.toContain("Unterauftrag");
  });
});

describe("W46: VertragsunterlagenKarte & SelbstbuchungKarte Bestätigungen und Status", () => {
  it("zeigt Vertragsstatus, wirksamZum-Vorschau, sperrt doppelte Aktionen und formatiert Meldungen", () => {
    const freigegeben = { fassung: "P1", dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }] };
    const html = renderToStaticMarkup(h(VertragsunterlagenKarte, {
      vorgabe: {
        freigegeben,
        historie: [{ nr: 1, art: "annahme", am: "2026-12-06T09:00:00.000Z", fassung: "P1", dokumente: freigegeben.dokumente, wirksamZum: null }],
        hinweis: "Ungeprüfter Entwurf.",
        vertrag: { status: "aktiv", kuendigungMoeglich: true, kuendigungZum: "2026-12-31", kuendigungGrund: null, offeneKuendigung: false, offeneKuendigungZum: null },
      },
    }));
    expect(html).toContain("Vertragsstatus: Aktiv.");
    expect(html).toContain("Bei Kündigung heute rechnerisch zum 2026-12-31.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:<[^>]+>)*AGB und AVV zustimmen/);

    const htmlGekuendigt = renderToStaticMarkup(h(VertragsunterlagenKarte, {
      vorgabe: {
        freigegeben,
        historie: [{ nr: 1, art: "kuendigung", am: "2026-12-06T09:00:00.000Z", fassung: null, dokumente: [], wirksamZum: "2026-12-31" }],
        hinweis: "Ungeprüfter Entwurf.",
        vertrag: { status: "aktiv", kuendigungMoeglich: false, ruecknahmeMoeglich: true, kuendigungZum: "2026-12-31", kuendigungGrund: null, offeneKuendigung: true, offeneKuendigungZum: "2026-12-31" },
      },
    }));
    expect(htmlGekuendigt).toContain("Kündigungserklärung liegt vor (rechnerisch zum 2026-12-31).");
    expect(htmlGekuendigt).toMatch(/<button[^>]*disabled=""[^>]*>(?:<[^>]+>)*Vertrag kündigen/);
    expect(htmlGekuendigt).toMatch(/<button[^>]*disabled=""[^>]*>(?:<[^>]+>)*Kündigung zurücknehmen/);

    const htmlOhneRuecknahme = renderToStaticMarkup(h(VertragsunterlagenKarte, {
      vorgabe: {
        freigegeben,
        historie: [
          { nr: 1, art: "kuendigung", am: "2026-12-06T09:00:00.000Z", fassung: null, dokumente: [], wirksamZum: "2026-12-31" },
          { nr: 2, art: "kuendigungZuruecknehmen", am: "2026-12-07T09:00:00.000Z", fassung: null, dokumente: [], wirksamZum: null },
        ],
        hinweis: "Ungeprüfter Entwurf.",
        vertrag: { status: "aktiv", kuendigungMoeglich: true, ruecknahmeMoeglich: false, kuendigungZum: "2026-12-31", kuendigungGrund: null, offeneKuendigung: false, offeneKuendigungZum: null },
      },
    }));
    expect(htmlOhneRuecknahme).toContain("2026-12-07: Kündigung zurückgenommen");
    expect(htmlOhneRuecknahme).not.toMatch(/<button[^>]*>(?:<[^>]+>)*Kündigung zurücknehmen/);

    expect(vertragsunterlagenMeldung("annehmen", { freigegeben, historie: [] }))
      .toBe("Zustimmung zu AGB und AVV (Fassung P1) gespeichert.");
    expect(vertragsunterlagenMeldung("kuendigen", { freigegeben, historie: [{ nr: 1, art: "kuendigung", wirksamZum: "2026-12-31" }] }))
      .toContain("rechnerisch zum 2026-12-31");
    expect(vertragsunterlagenMeldung("kuendigen", { freigegeben, historie: [{ nr: 1, art: "kuendigung", wirksamZum: null }] }))
      .toContain("Ende noch offen");
    expect(vertragsunterlagenMeldung("kuendigungZuruecknehmen", { freigegeben, historie: [] }))
      .toBe("Kündigungserklärung zurückgenommen. Der Betreiber bestätigt den Vertragsstatus.");

    expect(selbstbuchungMeldung({ bereich: "tarif", name: "Tarif Business", ab: "2027-01", preisNeu: 159 }, false))
      .toBe("Gebucht: Tarif Business ab 2027-01 (159,00 € netto je Monat). Bitte lade die Seite neu, bevor du weiterarbeitest.");
    expect(selbstbuchungMeldung({ bereich: "paket", aktion: "abbestellen", name: "Branchenpaket Pflege abbestellen", ab: "2027-01", preisNeu: 69 }, false))
      .toBe("Abbestellt zum 2027-01 (69,00 € netto je Monat). Bitte lade die Seite neu, bevor du weiterarbeitest.");
    expect(selbstbuchungMeldung({ bereich: "paket", aktion: "buchen", name: "Branchenpaket Pflege buchen", ab: "2027-01", preisNeu: 128 }, true))
      .toBe("Kündigung zurückgenommen (128,00 € netto je Monat ab 2027-01). Bitte lade die Seite neu, bevor du weiterarbeitest.");
  });
});

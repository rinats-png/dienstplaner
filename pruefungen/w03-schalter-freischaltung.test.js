/* ==========================================================================
   W03 — Schalter, Bereitschafts-Vorprüfungen und Produktionskonfiguration
   (07.03, 08.02, 08.03, 08.04, 12.03, 12.04, 21.01, 19.02, PB-29, 82)

   Prüft:
   - nachrichten-sprachen.mjs (82): strukturelle Vollständigkeit (en/pl/tr),
     Platzhalter-Parität, keine IBAN-Falschtreffer (2026 & Schaltjahr 2028),
     E6 Option A (strukturGeprueft: true, geprueft: true, muttersprachlichFreigegeben: false für festen Katalog;
     sprachenStrukturPruefen() bleibt geprueft: false)
   - tarif-weg.mjs (08.03): Default "protokoll" unverändert + Vorprüfung
     tarifDurchsetzungBereitschaft() fail-closed
   - ausfallkette.mjs (21.01): Default false unverändert + Vorprüfung
     ausfallketteBereitschaft() ohne Leak von Referenzwerten
   - planer-rechenpool.mjs (19.02): RECHENPOOL_FREIGABE (E2 freigegeben), VORGABEN unverändert +
     Vorprüfung rechenpoolVorpruefung() inkl. Bereichs- & Speicherprüfung
   - §-11-/BE-09-Faktenabgleich (überholte Sperr-Meldungen, Stichtage, bool-Form)
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import {
  NACHRICHTEN_SPRACHEN,
  ERLAUBTE_VORLAGEN_PLATZHALTER,
  UEBERSETZUNG_PRUEFSTAND,
  UEBERSETZUNG_FREIGABE_HINWEIS,
  sprachenStrukturPruefen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { NACHRICHTEN_VORLAGEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import {
  tarifDurchsetzungBereitschaft,
  tarifShadowZuruecksetzen,
} from "../server/lib/tarif-weg.mjs";
import { tarifDurchsetzungModus } from "../server/lib/tarifzugriff.mjs";
import {
  AUSFALLKETTE_AN,
  ausfallketteBereitschaft,
  ausfallketteMasterAn,
} from "../server/lib/ausfallkette.mjs";
import {
  RECHENPOOL_FREIGABE,
  RECHENPOOL_VORGABEN,
  rechenpoolVorpruefung,
} from "../server/lib/planer-rechenpool.mjs";
import {
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  LOHN_FREIGABE_STANDARD_FRUEHESTENS,
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  kalenderUmstellungAn,
  klaerungsberichtAn,
  klaerungsfristAn,
  mitbestimmungWorkflowSchalterAn,
  schichtmodellWirkungAn,
} from "../server/lib/schalter.mjs";
import {
  CENTRIC_MITBESTIMMUNG_WORKFLOW,
  mitbestimmungWorkflowAktiv,
} from "../server/lib/mitbestimmung-workflow.mjs";
import { FREISCHALTUNG_GESPERRT } from "../server/lib/intelligence/positivliste.mjs";
import { KI_GESPERRT } from "../server/lib/ki-steuerung.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";
import { KI_PORT_AUS } from "../server/lib/import/ki-schnittstelle.mjs";

const ENV_SCHLUESSEL = [
  "CENTRIC_MITBESTIMMUNG_WORKFLOW",
  "CENTRIC_SCHICHTMODELL_WIRKUNG",
  "CENTRIC_KALENDER_UMSTELLUNG",
  "CENTRIC_KLAERUNGSBERICHT",
  "CENTRIC_KORREKTUR_KLAERUNGSFRIST",
];
const ENV_BACKUP = Object.fromEntries(ENV_SCHLUESSEL.map((k) => [k, process.env[k]]));

afterEach(() => {
  tarifShadowZuruecksetzen();
  for (const k of ENV_SCHLUESSEL) {
    if (ENV_BACKUP[k] === undefined) delete process.env[k];
    else process.env[k] = ENV_BACKUP[k];
  }
});

describe("W03 / ID 82: nachrichten-sprachen.mjs Struktur- und IBAN-Prüfung", () => {
  it("hält Option-A-Prüf-Metadaten (strukturGeprueft: true, geprueft: true, muttersprachlichFreigegeben: false)", () => {
    expect(NACHRICHTEN_SPRACHEN).toEqual(["de", "en", "pl", "tr"]);
    expect(ERLAUBTE_VORLAGEN_PLATZHALTER).toEqual(["Datum", "Monat", "Dienstart", "Uhrzeit", "Einheit"]);
    expect(UEBERSETZUNG_PRUEFSTAND).toEqual({
      strukturGeprueft: true,
      geprueft: true,
      muttersprachlichFreigegeben: false,
      sprachen: ["en", "pl", "tr"],
      hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
    });
    expect(Object.isFrozen(UEBERSETZUNG_PRUEFSTAND)).toBe(true);
  });

  it("besteht Platzhalter-Parität und IBAN-Falschtrefferprüfung über 2026 und Schaltjahr 2028", () => {
    const p2026 = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr: 2026 });
    expect(p2026).toMatchObject({
      ok: true,
      strukturGeprueft: true,
      geprueft: false,
      muttersprachlichFreigegeben: false,
      sprachenGeprueft: ["en", "pl", "tr"],
      vorlagenGeprueft: NACHRICHTEN_VORLAGEN.length,
      tageGeprueft: 365,
      fehler: [],
    });
    const p2028 = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr: 2028 });
    expect(p2028).toMatchObject({ ok: true, strukturGeprueft: true, geprueft: false, tageGeprueft: 366, fehler: [] });
  });

  it("meldet fehlende Vorlagen, leere Referenz und Platzhalter-Abweichungen fail-closed", () => {
    const leer = sprachenStrukturPruefen([]);
    expect(leer.ok).toBe(false);
    expect(leer.strukturGeprueft).toBe(false);
    expect(leer.fehler).toContain("REFERENZ_VORLAGEN_LEER");

    const fehlend = sprachenStrukturPruefen([{ id: "unbekannt", betreff: "A", text: "B" }]);
    expect(fehlend.ok).toBe(false);
    expect(fehlend.fehler).toContain("en:unbekannt:VORLAGE_FEHLT");

    const abweichend = sprachenStrukturPruefen([
      { id: "schichtwechsel", betreff: "Schichtwechsel am {Datum} {Monat}", text: NACHRICHTEN_VORLAGEN[0].text },
    ]);
    expect(abweichend.ok).toBe(false);
    expect(abweichend.fehler).toContain("en:schichtwechsel:betreff:PLATZHALTER_ABWEICHUNG");
    expect(abweichend.geprueft).toBe(false);
  });
});

describe("W03 / 08.03: tarif-weg.mjs Bereitschafts-Vorprüfung (Default protokoll)", () => {
  it("lässt CENTRIC_TARIFDURCHSETZUNG im Standard auf protokoll", () => {
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
  });

  it("blockiert Wechsel auf strikt bei kurzem Fenster, Shadow-Befunden oder fehlender Freigabe", () => {
    const roh = tarifDurchsetzungBereitschaft([], { durchsetzung: "protokoll" });
    expect(roh.aktuellerModus).toBe("protokoll");
    expect(roh.zielModus).toBe("strikt");
    expect(roh.bereit).toBe(false);
    expect(roh.fehlend).toEqual(["BEOBACHTUNGSZEITRAUM_ZU_KURZ", "BETREIBERFREIGABE_FEHLT"]);

    const spur = [{
      kennung: "tarif-shadow",
      ausgang: "waere-blockiert",
      zusatz: "Tarifzugriff R14 (TARIF_FUNKTION_NICHT_ENTHALTEN) [shadow]",
      weg: "/api/planer-vorschlag",
      rolle: "planer",
      zeit: "2026-12-24T10:00:00Z",
    }];
    const mitSpur = tarifDurchsetzungBereitschaft(spur, {
      durchsetzung: "protokoll",
      beobachtungsTage: 20,
      betreiberFreigabe: true,
    });
    expect(mitSpur.bereit).toBe(false);
    expect(mitSpur.shadowBefunde).toBe(1);
    expect(mitSpur.fehlend).toEqual(["SHADOW_BEFUNDE_OFFEN"]);

    const mitZaehler = tarifDurchsetzungBereitschaft([], {
      zaehler: { "R14|TARIF_FUNKTION_NICHT_ENTHALTEN|basis": 2 },
      beobachtungsTage: 20,
      betreiberFreigabe: true,
    });
    expect(mitZaehler.bereit).toBe(false);
    expect(mitZaehler.prozessBefunde).toBe(2);
    expect(mitZaehler.fehlend).toEqual(["SHADOW_BEFUNDE_OFFEN"]);

    const ungueltigeTage = tarifDurchsetzungBereitschaft([], {
      beobachtungsTage: Number.NaN,
      betreiberFreigabe: true,
    });
    expect(ungueltigeTage.bereit).toBe(false);
    expect(ungueltigeTage.beobachtungsTage).toBe(0);
    expect(ungueltigeTage.fehlend).toEqual(["BEOBACHTUNGSZEITRAUM_ZU_KURZ"]);
  });

  it("meldet bereit erst nach >= 14 Tagen, 0 Befunden und Betreiberfreigabe", () => {
    const erg = tarifDurchsetzungBereitschaft([], {
      durchsetzung: "protokoll",
      beobachtungsTage: 14,
      mindestTage: 14,
      betreiberFreigabe: true,
    });
    expect(erg.bereit).toBe(true);
    expect(erg.fehlend).toEqual([]);
    expect(Object.isFrozen(erg)).toBe(true);
  });
});

describe("W03 / 21.01: ausfallkette.mjs Bereitschafts-Vorprüfung (Default false)", () => {
  it("hält AUSFALLKETTE_AN auf false und meldet fehlende Voraussetzungen ohne Referenz-Leak", () => {
    expect(AUSFALLKETTE_AN).toBe(false);
    const r = ausfallketteBereitschaft({}, { env: {} });
    expect(r.bereit).toBe(false);
    expect(r.aktiv).toBe(false);
    expect(r.masterAn).toBe(false);
    expect(r.betriebOptIn).toBe(false);
    expect(r.zustellpruefungVollstaendig).toBe(false);
    expect(r.schalterQuelle).toBe("CENTRIC_AUSFALLKETTE_AN");
    expect(r.fehlend).toEqual([
      "MASTER_SCHALTER_AUS",
      "BETRIEBS_OPT_IN_AUS",
      "FREIGABE_REF_FEHLT",
      "ZUSTELLPRUEFUNG_OFFEN",
      "ZUSTELLPRUEFUNG_DATUM_UNGUELTIG",
      "ZUSTELLPRUEFUNG_REF_FEHLT",
    ]);

    const alt = ausfallketteBereitschaft({
      einstellungen: {
        ausfallkette: {
          an: true,
          freigabeRef: "GEHEIM-REF-42",
          zustellpruefungOk: true,
          zustellpruefungAm: "2026-12-24",
          zustellpruefungRef: "PRUEF-REF-99",
        },
      },
    }, { env: { AUSFALLKETTE_AN: "true" } });
    expect(alt.bereit).toBe(true);
    expect(alt.aktiv).toBe(true);
    expect(alt.schalterQuelle).toBe("AUSFALLKETTE_AN");
    expect(JSON.stringify(alt)).not.toContain("GEHEIM-REF-42");
    expect(JSON.stringify(alt)).not.toContain("PRUEF-REF-99");
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
  });
});

describe("W03 / 19.02: planer-rechenpool.mjs Vorprüfung (E2 freigegeben)", () => {
  it("führt RECHENPOOL_FREIGABE als freigegeben (E2) und lässt RECHENPOOL_VORGABEN unverändert", () => {
    expect(RECHENPOOL_FREIGABE).toBe("freigegeben (E2, 2026-12-31)");
    expect(RECHENPOOL_VORGABEN.worker).toBe(1);
    expect(RECHENPOOL_VORGABEN.speicherMb).toBe(512);
    expect(RECHENPOOL_VORGABEN.jungMb).toBe(64);
  });

  it("erkennt offene Messung/Freigabe, ungültige Grenzen, Kappungen und Heap-Risiko", () => {
    const standard = rechenpoolVorpruefung();
    expect(standard.bereit).toBe(false);
    expect(standard.freigabe).toBe(RECHENPOOL_FREIGABE);
    expect(standard.fehlend).toEqual(["MESSUNG_ZIELSYSTEM_OFFEN", "BETREIBERFREIGABE_FEHLT"]);

    const risiko = rechenpoolVorpruefung({ worker: 4, speicherMb: 512, jungMb: 64, unbekannt: 1, wiederverwendenMs: 5000, haltenMs: 1000 }, {
      messungVorhanden: true,
      betreiberFreigabe: true,
    });
    expect(risiko.bereit).toBe(false);
    expect(risiko.abgelehnt).toEqual(["unbekannt"]);
    expect(risiko.gekappt).toEqual(["wiederverwendenMs"]);
    expect(risiko.fehlend).toEqual(["GRENZEN_UNGUELTIG", "SPEICHER_LIMIT_RISIKO"]);

    const prod = rechenpoolVorpruefung({ worker: 2, speicherMb: 192, jungMb: 24 }, {
      messungVorhanden: true,
      betreiberFreigabe: true,
    });
    expect(prod.bereit).toBe(true);
    expect(prod.freigabe).toBe(RECHENPOOL_FREIGABE);
    expect(prod.gesamtFadenHeapMb).toBe(472);
    expect(prod.fehlend).toEqual([]);
  });
});

describe("W03 / § 11 & BE-09: Faktenabgleich überholter Sperr-Meldungen und harter Tore", () => {
  it("bestätigt dynamisches CENTRIC_MITBESTIMMUNG_WORKFLOW und aktuelle Stichtagsgrenzen", () => {
    expect(CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
    delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
    expect(mitbestimmungWorkflowSchalterAn()).toBe(false);
    expect(mitbestimmungWorkflowAktiv({})).toBe(false);
    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
    expect(mitbestimmungWorkflowSchalterAn()).toBe(true);
    expect(mitbestimmungWorkflowAktiv({ CENTRIC_MITBESTIMMUNG_WORKFLOW: "true" })).toBe(true);

    expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
    expect(LOHN_FREIGABE_STANDARD_FRUEHESTENS).toBe("2027-01");
    expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
  });

  it("belegt das !== \"aus\"-Verhalten der vier standard-an-Schalter (inkl. Duplikat-Kontext)", () => {
    for (const wert of ["true", "false", "an", ""]) {
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = wert;
      process.env.CENTRIC_KALENDER_UMSTELLUNG = wert;
      process.env.CENTRIC_KLAERUNGSBERICHT = wert;
      process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = wert;
      expect(schichtmodellWirkungAn(), wert).toBe(true);
      expect(kalenderUmstellungAn(), wert).toBe(true);
      expect(klaerungsberichtAn(), wert).toBe(true);
      expect(klaerungsfristAn(), wert).toBe(true);
    }
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    expect(schichtmodellWirkungAn()).toBe(false);
  });

  it("belegt: FREISCHALTUNG_GESPERRT/KI_GESPERRT sind leer, Rechts-/Finanzsperren bleiben hart geschlossen", () => {
    expect(FREISCHALTUNG_GESPERRT).toEqual({});
    expect(KI_GESPERRT).toEqual({});

    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(KI_PORT_AUS).toBeDefined();
  });
});

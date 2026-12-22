/* ==========================================================================
   W69-RECHTE-UND-MANDANTEN-AUDIT — Projektions-, Rollen- & Selbstbuchungs-Audit

   Belegt fail-closed ohne Produktcode-Änderung:
     - MA / SV (schichtverantwortung) / PL / BR erhalten 0 sensible W62–W68-Felder
     - LT / KD erhalten preisversion, inklusivPaket, paketKuendigungen nur lesend
       (pilot.von / pilot.grund maskiert); PUT-Spoofing bleibt wirkungslos
     - Unbekannte/eingeschränkte Rollen (demo, nurSicherung, platzhalter,
       intelligence, foo) liefern sitzungsRolleBekannt=false und bestandFuerRolle=null
     - selbstbuchung.mjs: Zustand-5-Parität für 2026-12-19 Enterprise (2 Inklusivpakete,
       klinik enthält pflege) & fail-closed 409 BETREIBERFREIGABE bei buchungRechnen
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  bestandFuerRolle,
  zusammenfuehren,
  sitzungsRolleBekannt,
} from "../server/lib/rechte.mjs";
import {
  monatsRechnung,
  buchungRechnen,
  SELBSTBUCHUNG_FREIGEGEBEN,
} from "../server/lib/selbstbuchung.mjs";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1219,
} from "../server/lib/preise.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const FREIGABE_Z5 = Object.freeze(Object.fromEntries(
  ["sicherheit", "pflege", "klinik", "industrie"].map((id) => [
    id,
    { stufe: "buchbar", datum: "2026-12-19", von: "Testfreigabe (nur W69)", nachweis: "synthetisch" },
  ]),
));

const SENSIBLE_FELDER = [
  "preisversion",
  "inklusivPaket",
  "preisgestaltung",
  "rabattGrund",
  "rabatte",
  "zahlungsstatus",
  "grosskunden",
  "einrichtungszugriff",
  "tarifwechsel",
  "tarifVerlauf",
];

function beispielBestand() {
  return {
    mandanten: [
      {
        id: "m19",
        name: "Musterbetrieb",
        tarif: "enterprise",
        preisversion: PREISVERSION_1219,
        preisversionZustimmungen: [
          { von: "BT", datum: "2026-11-15", von_version: AKTUELLE_PREISVERSION, zu_version: PREISVERSION_1219 },
        ],
        inklusivPaket: "industrie",
        preisgestaltung: {
          inklusivPaket: "industrie",
          paketKuendigungen: { sicherheit: { bis: "2026-12", zum: "2027-01", von: "LT", datum: "2026-12-19" } },
          pilot: { seit: "2026-01-01", von: "GeheimBT", grund: "GeheimGrund" },
        },
        rabattGrund: 15,
        rabatte: [{ prozent: 50 }],
        zahlungsstatus: "offen",
        grosskunden: { status: "neu" },
        einrichtungszugriff: { aktiv: true },
        tarifwechsel: { vorgemerkt: true },
        tarifVerlauf: [{ ab: "2027-01", von_tarif: "basis", zu_tarif: "enterprise" }],
        pakete: ["klinik", "pflege", "sicherheit", "industrie"],
        paketZustimmungen: [
          { paket: "klinik", preis: 129, datum: "2026-11-01", von: "LT", intervall: "monatlich" },
          { paket: "pflege", preis: 39, datum: "2026-11-01", von: "LT", intervall: "monatlich" },
          { paket: "sicherheit", preis: 79, datum: "2026-11-01", von: "LT", intervall: "monatlich" },
          { paket: "industrie", preis: 59, datum: "2026-11-01", von: "LT", intervall: "monatlich" },
        ],
        personen: [
          { id: "p-ma", name: "MA1", rolle: "mitarbeiter", einheit: "e1", status: "aktiv" },
          { id: "p-sv", name: "SV1", rolle: "subplaner", einheit: "e1", status: "aktiv" },
          { id: "p-pl", name: "PL1", rolle: "planer", einheit: "e1", status: "aktiv" },
          { id: "p-br", name: "BR1", rolle: "betriebsrat", einheit: "e1", status: "aktiv" },
          { id: "p-lt", name: "LT1", rolle: "leitung", einheit: "e1", status: "aktiv" },
        ],
        einheiten: [{ id: "e1", standortId: "s1", name: "E1" }],
        standorte: [{ id: "s1", name: "S1" }],
        dienstarten: [],
      },
      {
        id: "m-fremd",
        name: "Fremdbetrieb",
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        preisgestaltung: { inklusivPaket: "sicherheit" },
        personen: [],
        einheiten: [],
        standorte: [],
        dienstarten: [],
      },
    ],
  };
}

describe("W69 Rechte- & Mandanten-Audit", () => {
  it("versteckt alle sensiblen W62–W68-Felder strikt vor MA, SV, PL und BR", () => {
    const bestand = beispielBestand();
    for (const [rolle, person] of [
      ["mitarbeiter", "p-ma"],
      ["subplaner", "p-sv"],
      ["planer", "p-pl"],
      ["betriebsrat", "p-br"],
    ]) {
      const sicht = bestandFuerRolle(bestand, { rolle, mandantId: "m19", person });
      expect(sicht?.mandanten).toHaveLength(1);
      const m = sicht.mandanten[0];
      for (const feld of SENSIBLE_FELDER) {
        expect(m[feld], `${rolle}.${feld}`).toBeUndefined();
      }
    }
  });

  it("beschränkt LT/KD auf eigenen Mandanten, maskiert Pilot-Interna und blockiert PUT-Spoofing", () => {
    const bestand = beispielBestand();
    for (const sitzung of [
      { rolle: "leitung", mandantId: "m19", person: "p-lt" },
      { rolle: "kunde", mandantId: "m19" },
    ]) {
      const sicht = bestandFuerRolle(bestand, sitzung);
      expect(sicht.mandanten.map((m) => m.id)).toEqual(["m19"]);
      expect(sicht.mandanten[0].preisversion).toBe(PREISVERSION_1219);
      expect(sicht.mandanten[0].preisgestaltung.inklusivPaket).toBe("industrie");
      expect(sicht.mandanten[0].preisgestaltung.pilot).toEqual({
        seit: "2026-01-01",
        von: "Betreiber",
        grund: "Pilotbetrieb",
      });

      const spoof = {
        mandanten: [
          {
            ...bestand.mandanten[0],
            preisversion: AKTUELLE_PREISVERSION,
            preisgestaltung: { inklusivPaket: "klinik", sonderpreis: 1 },
            rabattGrund: 99,
          },
        ],
      };
      const merged = zusammenfuehren(bestand, spoof, sitzung);
      expect(merged.mandanten[0].preisversion).toBe(PREISVERSION_1219);
      expect(merged.mandanten[0].preisgestaltung.inklusivPaket).toBe("industrie");
      expect(merged.mandanten[0].rabattGrund).toBe(15);
    }
  });

  it("weist unbekannte/eingeschränkte Rollen fail-closed ab", () => {
    const bestand = beispielBestand();
    for (const rolle of ["demo", "nurSicherung", "platzhalter", "intelligence", "foo", "sv", "schichtverantwortung"]) {
      expect(sitzungsRolleBekannt(rolle), rolle).toBe(false);
      expect(bestandFuerRolle(bestand, { rolle, mandantId: "m19" }), rolle).toBeNull();
    }
  });

  it("selbstbuchung.mjs hält Zustand-5-Parität für 2026-12-19 Enterprise (2 Inklusivpakete) und bleibt fail-closed", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    const m = {
      ...beispielBestand().mandanten[0],
      preisgestaltung: { inklusivPaket: "industrie" },
      rabattGrund: undefined,
    };
    const rechnung = monatsRechnung(m, "2026-12", "2026-12-20", {
      freigaben: FREIGABE_Z5,
      registry: BRANCHENMODULE,
    });
    expect(rechnung.gesamt).toBe(458);
    expect(rechnung.posten.find((p) => p.id === "klinik")?.status).toBe("inklusive");
    expect(rechnung.posten.find((p) => p.id === "industrie")?.status).toBe("inklusive");
    expect(rechnung.posten.find((p) => p.id === "pflege")?.status).toBe("in Klinik enthalten");
    expect(rechnung.posten.find((p) => p.id === "sicherheit")).toMatchObject({ status: "berechnet", betrag: 79 });

    const buchung = buchungRechnen(
      {
        ...m,
        preisversion: AKTUELLE_PREISVERSION,
        preisversionZustimmungen: [],
        paketZustimmungen: [
          { paket: "klinik", datum: "2026-11-15", preis: 149, intervall: "monatlich", von: "LT" },
          { paket: "industrie", datum: "2026-11-15", preis: 99, intervall: "monatlich", von: "LT" },
          { paket: "pflege", datum: "2026-11-15", preis: 49, intervall: "monatlich", von: "LT" },
          { paket: "sicherheit", datum: "2026-11-15", preis: 99, intervall: "monatlich", von: "LT" },
        ],
      },
      { bereich: "paket", zu: "sicherheit", aktion: "abbestellen" },
      { heute: "2026-12-20", von: "LT", tarifwechsel: false, freigaben: FREIGABE_Z5, registry: BRANCHENMODULE },
    );
    expect(buchung).toMatchObject({ ok: true, ab: "2027-01", von: "sicherheit", zu: null, preisAlt: 748, preisNeu: 649 });

    const buchungAlt = buchungRechnen(
      { ...m, preisversion: "2026-12-11", preisversionZustimmungen: [] },
      { bereich: "paket", zu: "sicherheit", aktion: "abbestellen" },
      { heute: "2026-12-20", von: "LT", tarifwechsel: false, freigaben: FREIGABE_Z5, registry: BRANCHENMODULE },
    );
    expect(buchungAlt).toMatchObject({ ok: false, code: "BETREIBERFREIGABE", status: 409, sonderfall: true });
  });
});

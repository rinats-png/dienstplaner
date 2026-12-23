/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { heute } from "../../lib/datum.js";
import { stat, baueRechnung, preisAnteilig, rechnungPDF, rechnungHTML } from "../../lib/fachlogik.js";
import { baueAusAnlage, anlageRuhezeitFehler } from "../../lib/mandant-anlage.js";
import { mehrzahl } from "../../lib/rollen.js";
import { pilotSetzen, pilotModusSetzen, paketTag, zustimmungErfassen, grundlageErfassen, paketSchalten, grundEntziehen, paketKuendigungEntfernen, inklusivPaketEntfernen } from "../../paketlogik.js";
import { paketVon } from "../../stufen.js";
import * as SP from "../../speicher.js";
import { loeschFrage } from "../../lib/raumloeschfrage.js";
import { gestaltung, rechnungFaellig } from "../../preisgestaltung.js";
import {
  postenAusPreisRechnung,
  basisKonditionenAusPreis,
  abgeschlosseneMonateFuerMandant,
  istNullEuroRechnung,
} from "../../../server/lib/rabatt-abrechnung.mjs";
import { eur } from "../../lib/format.js";
import { tagGueltig, paketKuendigung, paketGekuendigtZum, folgemonatsanfang } from "../../../server/lib/paketstand.mjs";
import { istHistorischePreisversion } from "../../../server/lib/preise.mjs";
import { lade } from "../../lib/download.js";
import { eingabeDialog, mitBestaetigung, mitEingabe } from "../../ui/rueckfrage.jsx";

/* Doppelklick: je Datenraum läuft höchstens eine Löschung, je Rechnung/Lauf höchstens eine Erstellung. */
const loeschtGerade = new Set();
const rechnungLaeuft = new Set();

const PILOT_D07_FREI_RECHNUNGSARTEN = new Set(["grundtarif", "planer", "betriebsleiter", "standort", "paket", "intelligence"]);

export function vorschauRumpfFuer(s, m, monat, optionen = {}) {
  const p = preisAnteilig(s, m, monat, optionen);
  const g = p.gestaltung || {};
  const sonderpreis = g.herkunft === "sonderpreis" ? gestaltung(m).sonderpreis : null;
  const freiDurchOverride = g.herkunft === "kunden_override"
    && Boolean(p.rechnung && (p.rechnung.kostenlosesKonto || p.rechnung.freimonatAngewendet));
  /* § 11 D-07: Pilotfreie Posten (ab 2026-12-21) und freiDurchOverride nicht in die Server-Rabattvorschau geben,
     damit extRabatt.endsummeEuro centgenau zu baueRechnung() und server/lib/rechnungsausgang.mjs passt. */
  if (freiDurchOverride) {
    return {
      mandantId: m.id,
      abrechnungsMonat: monat,
      posten: [],
      basisKonditionen: [],
      abgeschlosseneMonate: abgeschlosseneMonateFuerMandant(s.rechnungen, m.id),
    };
  }
  const pilotD07 = !istHistorischePreisversion(p.preisversion) && Boolean(p.pilot);
  const pilotTarif = pilotD07 && g.herkunft !== "sonderpreis" && g.herkunft !== "kunden_override";
  const postenRoh = postenAusPreisRechnung(p.rechnung, { anteil: p.anteil, sonderpreis });
  const posten = pilotD07
    ? postenRoh.filter((z) => !z || (z.art !== "intelligence" && (!pilotTarif || !PILOT_D07_FREI_RECHNUNGSARTEN.has(z.art))))
    : postenRoh;
  return {
    mandantId: m.id,
    abrechnungsMonat: monat,
    ...(p.preisversion ? { preisversion: p.preisversion } : {}),
    posten,
    basisKonditionen: pilotTarif && posten.length === 0 ? [] : basisKonditionenAusPreis(p, monat),
    abgeschlosseneMonate: abgeschlosseneMonateFuerMandant(s.rechnungen, m.id),
  };
}

/* Bestandsrechnungen (altes Format YYYYMM-XXXX, ggf. ohne Feld monat) werden ebenso erkannt wie neue Hash-Nummern. */
const rechnungVorhanden = (liste, rg) => liste.some((r) => r && (
  r.nummer === rg.nummer
  || (r.art !== "storno" && r.mandantId === rg.mandantId
    && (r.monat ? r.monat === rg.monat : r.zeitraum === rg.zeitraum))
));

export function aktionenBetreiber(k) {
  const { bLog, db, melde, setAusgabe, setDetail, upd, ym } = k;
  return {
      /* --- Betreiber --- */
      setzeStatus: (id, status) => {
        const anwenden = (stichtag) => upd((s) => {
          const m = s.mandanten.find((x) => x.id === id);
          if (!m) return s;
          melde(`${m.name}: ${stat(status).label}.`);
          return bLog({ ...s, mandanten: s.mandanten.map((x) => x.id === id ? { ...x, status, stichtag } : x) },
            `${m.name}: Status auf „${stat(status).label}" gesetzt`);
        });
        if (status === "test" || status === "gekuendigt") {
          return mitEingabe(
            status === "test" ? "Testphase endet am (JJJJ-MM-TT):" : "Kündigung wirksam zum (JJJJ-MM-TT):",
            { titel: status === "test" ? "Testphase beenden" : "Kündigung vormerken", vorgabe: heute(), jaText: "Übernehmen", neinText: "Abbrechen", platzhalter: "JJJJ-MM-TT" },
            (eingabe) => {
              const stichtag = eingabe.trim() || null;
              /* Nur ein echter Tag: Freitext stand sonst als „Stichtag morgen“ in der Mandantenliste. */
              if (stichtag && !tagGueltig(stichtag)) { melde("Bitte das Datum als JJJJ-MM-TT angeben. Der Status bleibt unverändert."); return false; }
              return anwenden(stichtag);
            },
            false,
          );
        }
        return anwenden(null);
      },
      setzeTarif: (id, t) => upd((s) => bLog({ ...s, mandanten: s.mandanten.map((x) => x.id === id ? { ...x, tarif: t } : x) },
        `${s.mandanten.find((x) => x.id === id).name}: Tarifwechsel`)),
      /* W89 (F2, dunkel): Tarifwechsel mit Zustimmung über POST /api/tarifwechsel; danach den gespeicherten Stand samt ETag
         nachladen (eigener Serverweg, wie der Monatsabschluss), sonst lokal spiegeln. Fehler gehen an das Formular. */
      tarifWechseln: async (id, rumpf) => {
        const d = await SP.tarifwechsel({ ...rumpf, mandantId: id });
        const spiegeln = (s) => ({ ...s, mandanten: s.mandanten.map((x) => x.id === id ? { ...x, tarif: d.tarif, tarifVerlauf: d.tarifVerlauf } : x) });
        /* Ab hier ist der Wechsel erfasst: ein gescheitertes Nachladen ist kein gescheiterter Wechsel. */
        let nachgeladen = true;
        try { if (typeof k.serverstandNachladen === "function") await k.serverstandNachladen(spiegeln); else upd(spiegeln); }
        catch { nachgeladen = false; }
        const m = db.mandanten.find((x) => x.id === id);
        melde(`${m ? m.name : id}: Tarifwechsel ab ${d.ab} erfasst.${nachgeladen ? "" : " Die Ansicht ist nicht aktuell — bitte neu laden."}`);
        return d;
      },
      /* FB6-10: Preisversion über POST /api/preisversion wechseln; keine lokale Vorab-Änderung (fail-closed). */
      preisversionWechseln: async (id, von, zweifaktor) => {
        const d = await SP.preisversionWechseln({
          mandantId: id,
          von,
          ...(typeof zweifaktor === "string" && zweifaktor.trim() ? { zweifaktor: zweifaktor.trim() } : {}),
        });
        const spiegeln = (s) => ({ ...s, mandanten: s.mandanten.map((x) => (x.id === id
          ? { ...x, preisversion: d.preisversion, preisversionZustimmungen: d.preisversionZustimmungen } : x)) });
        let nachgeladen = true;
        try { if (typeof k.serverstandNachladen === "function") await k.serverstandNachladen(spiegeln); else upd(spiegeln); }
        catch { nachgeladen = false; }
        const m = db.mandanten.find((x) => x.id === id);
        melde(`${m ? m.name : id}: Preisversion auf ${d.preisversion} gewechselt (gilt ab dem Folgemonat).${nachgeladen ? "" : " Die Ansicht ist nicht aktuell — bitte neu laden."}`);
        return d;
      },
      /* FB6-10: Lohn-Standard (zweite Freigabe) über POST /api/lohnfreigabe-standard einführen oder zurücknehmen. */
      lohnfreigabeStandardSetzen: async (id, rumpf) => {
        const d = await SP.lohnfreigabeStandard({ ...rumpf, mandantId: id });
        const { aktion, ab, am } = d.ereignis;
        const spiegeln = (s) => ({ ...s, mandanten: s.mandanten.map((x) => {
          if (x.id !== id) return x;
          const basis = x.lohnFreigabeStandard && typeof x.lohnFreigabeStandard === "object" ? x.lohnFreigabeStandard : {};
          return { ...x, lohnFreigabeStandard: aktion === "zurueckgenommen"
            ? { ...basis, aktiv: false, ab: null, eingefuehrtAm: null, zurueckgenommenAm: am || null }
            : { ...basis, aktiv: true, ab, eingefuehrtAm: am || basis.eingefuehrtAm || null, zurueckgenommenAm: null } };
        }) });
        let nachgeladen = true;
        try { if (typeof k.serverstandNachladen === "function") await k.serverstandNachladen(spiegeln); else upd(spiegeln); }
        catch { nachgeladen = false; }
        const m = db.mandanten.find((x) => x.id === id);
        melde(`${m ? m.name : id}: Lohn-Standard ${aktion === "zurueckgenommen" ? `für ${ab} zurückgenommen` : `ab ${ab} eingeführt`}.${nachgeladen ? "" : " Die Ansicht ist nicht aktuell — bitte neu laden."}`);
        return d;
      },
      setzeMandantFeld: (id, k, v) => upd((s) => ({ ...s, mandanten: s.mandanten.map((x) => x.id === id ? { ...x, [k]: v } : x) })),
      setzeBetreiber: (k, v) => upd((s) => ({ ...s, betreiber: { ...s.betreiber, [k]: v } })),

      /* --------------------------- Preisgestaltung ---------------------
         Alles, was jenseits der drei Tarifstufen vereinbart wurde. Die
         Änderungen werden protokolliert, weil sie Geld betreffen — wer
         einem Betrieb einen Sonderpreis gibt, soll das später erklären
         können.                                                          */
      setzeGestaltung: (id, k, v) => upd((s) => {
        const m = s.mandanten.find((x) => x.id === id);
        if (!m) return s;
        const alt = { ...(m.preisgestaltung || {}) };
        if (k === "inklusivPakete") {
          delete alt.inklusivPaket;
          if (v === null || v === undefined || (Array.isArray(v) && v.length === 0)) delete alt.inklusivPakete;
          else alt.inklusivPakete = v;
        } else if (k === "inklusivPaket") {
          delete alt.inklusivPakete;
          if (v === null || v === undefined || v === "") delete alt.inklusivPaket;
          else alt.inklusivPaket = v;
        } else {
          alt[k] = v;
        }
        return bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id === id
          ? { ...x, preisgestaltung: alt } : x)) },
        `Preisgestaltung ${m.name}: ${k} gesetzt`);
      }),
      aussetzungHinzu: (id, von, bis, grund) => upd((s) => {
        const m = s.mandanten.find((x) => x.id === id);
        if (!m) return s;
        if (!/^\d{4}-\d{2}$/.test(von || "")) { melde("Bitte einen Monat als JJJJ-MM angeben."); return s; }
        const b = /^\d{4}-\d{2}$/.test(bis || "") ? bis : von;
        if (b < von) { melde("Das Ende liegt vor dem Anfang."); return s; }
        const alt = m.preisgestaltung || {};
        const liste = [...(alt.aussetzungen || []), { von, bis: b, grund: grund || "" }]
          .sort((x, y) => (x.von < y.von ? -1 : 1));
        melde(`Zahlung ausgesetzt: ${von} bis ${b}.`);
        return bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id === id
          ? { ...x, preisgestaltung: { ...alt, aussetzungen: liste } } : x)) },
        `Zahlung ausgesetzt für ${m.name}: ${von} bis ${b}`);
      }),
      aussetzungWeg: (id, i) => upd((s) => {
        const m = s.mandanten.find((x) => x.id === id);
        if (!m) return s;
        const alt = m.preisgestaltung || {};
        const liste = (alt.aussetzungen || []).filter((_, k) => k !== i);
        return bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id === id
          ? { ...x, preisgestaltung: { ...alt, aussetzungen: liste } } : x)) },
        `Aussetzung zurückgenommen bei ${m.name}`);
      }),
      neuerMandant: (f) => {
        /* WP-22: Ruhezeit wie der Server prüfen, BEVOR der Betrieb entsteht (sonst läge ein abgewiesener Bestand in der Warteschlange). */
        const rzFehler = anlageRuhezeitFehler(f);
        if (rzFehler) return melde(`Betrieb nicht angelegt. ${rzFehler}`);
        return upd((s) => {
          const m = baueAusAnlage(f);
          melde(`${m.name} angelegt · ${m.einheiten.filter((e) => !e.pool).length} ${mehrzahl(f.einheitLabel)}, ${m.dienstarten.length} Dienstarten.`);
          return bLog({ ...s, mandanten: [...s.mandanten, m] },
            `Mandant „${m.name}" eingerichtet: ${m.einheiten.filter((e) => !e.pool).length} Einheiten`);
        });
      },
      /* Pilotbetrieb: nur der Betreiber (diese Konsole), mit Protokoll. */
      /* Pilot: gesonderte, protokollierte Betreiberentscheidung je Betrieb, mit Pflichtgrund.
         Kein Standard- und kein Migrationspfad setzt ihn. */
      setzePilot: (mid, an) => {
        const anwenden = (grund) => upd((s) => {
          const m = s.mandanten.find((x) => x.id === mid);
          if (!m) return s;
          const alt = pilotSetzen(m, an, paketTag(), grund);
          if (!alt) { melde("Ohne Grund kein Pilotbetrieb."); return s; }
          return bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id === mid ? { ...x, preisgestaltung: alt } : x)) },
            `Pilotbetrieb ${an ? "gesetzt" : "beendet"} bei ${m.name}${an ? ` (Grund: ${grund.trim()})` : ""}`);
        });
        if (!an) return anwenden("");
        return mitEingabe(
          "Grund für den Pilotbetrieb (Pflicht, wird protokolliert):",
          { titel: "Pilotbetrieb einschalten", jaText: "Pilotbetrieb setzen", neinText: "Abbrechen" },
          (grundRoh) => anwenden(grundRoh),
          false,
        );
      },
      setzePilotModus: (mid, modus) => upd((s) => {
        const m = s.mandanten.find((x) => x.id === mid);
        if (!m) return s;
        const neuPg = pilotModusSetzen(m, modus);
        if (!neuPg) { melde("Ungültiger Pilotmodus oder kein aktiver Pilotbetrieb."); return s; }
        const label = modus === "fuehrend" ? "Führend" : "Parallelbetrieb";
        melde(`${m.name}: Pilotmodus auf „${label}“ gesetzt.`);
        return bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id === mid ? { ...x, preisgestaltung: neuPg } : x)) },
          `Pilotmodus bei ${m.name} auf ${modus} gesetzt`);
      }),
      /* Abrechnungsgrund (a): ausdrückliche Zustimmung des Kunden, mit Paket, Preis und Intervall bestätigt. */
      erfasseZustimmung: (mid, paket) => {
        const m0 = db.mandanten.find((x) => x.id === mid);
        const r0 = m0 ? zustimmungErfassen(m0, paket, paketTag(), "Betreiber (Zustimmung des Kunden liegt vor)") : null;
        if (!r0 || !r0.ok) return melde(r0 ? r0.grund : "Betrieb nicht gefunden.");
        const e = r0.eintrag;
        return mitBestaetigung(
          `Zustimmung des Kunden festhalten?\n\nPaket: ${paketVon(paket).name}\nPreis: ${e.preis} € ${e.intervall} (wiederkehrend)\nBerechnet wird erst ab dem Folgemonat; das Datum setzt der Server.`,
          { titel: "Zustimmung festhalten", jaText: "Zustimmung festhalten", neinText: "Abbrechen" },
          () => upd((s) => bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id !== mid ? x
            : { ...x, paketZustimmungen: [...(Array.isArray(x.paketZustimmungen) ? x.paketZustimmungen : []).filter((z) => z.paket !== paket), e] })) },
          `Zustimmung zu Paket ${paketVon(paket).name} bei ${m0.name} festgehalten (${e.preis} € ${e.intervall})`)),
        );
      },
      /* Abrechnungsgrund (b): vom Betreiber dokumentierte vertragliche Grundlage JE PAKET mit Preis
         (Review M2; Wirksamkeit prüft der Betreiber/Jurist). */
      setzeGrundlage: (mid, paket) => {
        const m0 = db.mandanten.find((x) => x.id === mid);
        return mitEingabe(
          `Vertragliche Grundlage für die Berechnung des Pakets ${paketVon(paket).name} (Verweis/Notiz, Pflicht):`,
          { titel: "Vertragliche Grundlage", jaText: "Weiter", neinText: "Abbrechen" },
          (notizRoh) => {
            const r0 = m0 ? grundlageErfassen(m0, paket, paketTag(), notizRoh, "Betreiber") : null;
            if (!r0 || !r0.ok) return melde(r0 ? r0.grund : "Betrieb nicht gefunden.");
            const e = r0.eintrag;
            return mitBestaetigung(
              `Vertragliche Grundlage festhalten?\n\nPaket: ${paketVon(paket).name}\nPreis: ${e.preis} € ${e.intervall} (wiederkehrend)\nVerweis: ${e.notiz}\nBerechnet wird erst ab dem Folgemonat; das Datum setzt der Server.`,
              { titel: "Vertragliche Grundlage festhalten", jaText: "Festhalten", neinText: "Abbrechen" },
              () => upd((s) => bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id !== mid ? x
                : { ...x, paketGrundlage: [...(Array.isArray(x.paketGrundlage) ? x.paketGrundlage : []).filter((g) => g.paket !== paket), e] })) },
              `Vertragliche Grundlage für Paket ${paketVon(paket).name} bei ${m0.name} festgehalten (${e.preis} € ${e.intervall})`)),
              false,
            );
          },
          false,
        );
      },
      /* G9: unter Zustand 5 lässt sich ein Paket nur im Pilot zubuchen (nicht berechnet);
         Abschalten geht immer und entzieht Zustimmung/Grundlage des Pakets (Review M1).
         Die Entscheidung steht in paketlogik.js (paketSchalten, grundEntziehen). */
      setzePaket: (mid, paket, an) => upd((s) => {
        const m = s.mandanten.find((x) => x.id === mid);
        if (!m) return s;
        const r = paketSchalten(m, paket, an);
        if (!r.ok) { melde(r.grund); return s; }
        return bLog({ ...s, mandanten: s.mandanten.map((x) => {
          if (x.id !== mid) return x;
          if (an) return { ...x, pakete: r.pakete };
          const pg = x.preisgestaltung;
          const pgObj = pg && typeof pg === "object" && !Array.isArray(pg);
          const hatK = pgObj
            && pg.paketKuendigungen && typeof pg.paketKuendigungen === "object" && !Array.isArray(pg.paketKuendigungen)
            && Object.hasOwn(pg.paketKuendigungen, paket);
          const hatI = pgObj && ((Object.hasOwn(pg, "inklusivPaket") && pg.inklusivPaket === paket)
            || (Object.hasOwn(pg, "inklusivPakete") && Array.isArray(pg.inklusivPakete) && pg.inklusivPakete.includes(paket)));
          let neuPg = pg;
          if (hatK) neuPg = paketKuendigungEntfernen({ ...x, preisgestaltung: neuPg }, paket);
          if (hatI) neuPg = inklusivPaketEntfernen({ ...x, preisgestaltung: neuPg }, paket);
          return { ...x, pakete: r.pakete, ...grundEntziehen(x, paket), ...(hatK || hatI ? { preisgestaltung: neuPg } : {}) };
        }) },
        `Paket ${paketVon(paket).name} bei ${m.name} ${an ? "zugebucht" : "abgeschaltet"}`);
      }),
      /* W32-FULL-JOURNEY: Monatsende-Paketkündigung direkt in BetreiberDetail vormerken (kein sofortiges Abschalten;
         laufender Monat bleibt berechnet, ab Folgemonat 0 €). */
      paketKuendigenZumMonatsende: (mid, paket) => {
        const m0 = db.mandanten.find((x) => x.id === mid);
        if (!m0 || !(Array.isArray(m0.pakete) && m0.pakete.includes(paket))) return undefined;
        if (paketKuendigung(m0, paket)) return undefined;
        const tag = paketTag();
        const bis = tag.slice(0, 7);
        const zum = folgemonatsanfang(tag).slice(0, 7);
        return mitBestaetigung(
          `Paket ${paketVon(paket).name} bei ${m0.name} zum Monatsende kündigen?\n\nAktiv bis: ${bis}\nUnwirksam ab: ${zum} (0,00 €)\n\nDer laufende Monat wird noch berechnet; danach kann die Kündigung vor dem ${zum}-01 zurückgenommen werden.`,
          { titel: "Paket zum Monatsende kündigen?", jaText: "Kündigung vormerken", neinText: "Abbrechen", gefahr: true },
          () => upd((s) => {
            const m = s.mandanten.find((x) => x.id === mid);
            if (!m || !(Array.isArray(m.pakete) && m.pakete.includes(paket))) return s;
            if (paketKuendigung(m, paket)) return s;
            const pg = m.preisgestaltung && typeof m.preisgestaltung === "object" && !Array.isArray(m.preisgestaltung) ? m.preisgestaltung : {};
            const altK = pg.paketKuendigungen && typeof pg.paketKuendigungen === "object" && !Array.isArray(pg.paketKuendigungen) ? pg.paketKuendigungen : {};
            melde(`Kündigung für Paket ${paketVon(paket).name} bei ${m.name} zum ${zum} vorgemerkt.`);
            return bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id === mid
              ? { ...x, preisgestaltung: { ...pg, paketKuendigungen: { ...altK, [paket]: { bis, zum, von: "Betreiber", datum: tag } } } } : x)) },
            `Kündigung für Paket ${paketVon(paket).name} bei ${m.name} zum ${zum} vorgemerkt`);
          }),
        );
      },
      /* W32-SELBST-FREIGABE: Vorgemerkte Paketkündigung vor Wirksamwerden zurücknehmen, ohne das Paket
         abzuschalten oder Zustimmung/Vertragsgrundlage zu verlieren. */
      paketKuendigungZuruecknehmen: (mid, paket) => upd((s) => {
        const m = s.mandanten.find((x) => x.id === mid);
        if (!m) return s;
        const k = paketKuendigung(m, paket);
        if (!k) return s;
        if (paketGekuendigtZum(m, paket, paketTag())) {
          melde("Die Kündigung ist bereits wirksam. Bitte das Paket erst abschalten und danach neu zubuchen.");
          return s;
        }
        melde(`Kündigung für Paket ${paketVon(paket).name} bei ${m.name} zurückgenommen.`);
        return bLog({ ...s, mandanten: s.mandanten.map((x) => (x.id === mid
          ? { ...x, preisgestaltung: paketKuendigungEntfernen(x, paket) } : x)) },
        `Kündigung für Paket ${paketVon(paket).name} bei ${m.name} zurückgenommen`);
      }),
      loescheMandant: (id) => {
        const m = db.mandanten.find((x) => x.id === id);
        if (!m) return undefined;
        /* MODINERT-L4: Rechnungen bleiben (Aufbewahrungspflicht; der Server nimmt keine Löschung an). */
        const entfernen = (st) => bLog({ ...st, mandanten: st.mandanten.filter((x) => x.id !== id) }, `Mandant „${m.name}" gelöscht`);
        const rechnungen = "Seine Rechnungen bleiben im Rechnungsausgang erhalten.";
        if (!m.raum) {
          return mitEingabe(
            `Löscht Mandant, Einheiten, Personal und Pläne unwiderruflich. ${rechnungen}\nZur Bestätigung den Namen eingeben:\n\n${m.name}`,
            { titel: "Mandant endgültig löschen?", jaText: "Unwiderruflich löschen", neinText: "Abbrechen", gefahr: true, platzhalter: m.name },
            (eingabe) => {
              if (eingabe !== m.name) { melde("Löschung abgebrochen."); return; }
              melde(`${m.name} gelöscht.`); setDetail(null); upd(entfernen);
            },
            undefined,
            () => melde("Löschung abgebrochen."),
          );
        }
        /* Der Datenraum auf dem Server geht mit — Bestand, Monatsscherben,
           Sicherungen, Zugangscodes und offene Sitzungen. Vorher verschwand
           der Betrieb nur aus der Konsole; die Daten lagen weiter im
           Speicher, ohne dass jemand sie je wieder erreicht hätte. Das
           Löschkonzept verlangt, dass „gelöscht" auch gelöscht heißt.
           SI-P6 (Review M1): Aus der Liste geht der Mandant erst, wenn der
           Server die Löschung als vollständig meldet. Sonst bleibt er stehen,
           damit dieselbe Löschung erneut ausgeführt werden kann — ein halb
           gelöschter Raum ist bis dahin für neue Zugänge gesperrt.
           W14: Erst die Vorschau des Servers, dann die Eingabe, die sie verlangt. */
        if (loeschtGerade.has(m.raum)) { melde(`${m.name} wird bereits gelöscht.`); return undefined; }
        loeschtGerade.add(m.raum);
        let gesendet = false;
        SP.raumLoeschVorschau(m.raum)
          .then(async (v) => {
            const eingabe = await eingabeDialog(loeschFrage(v, m.name, rechnungen), {
              titel: "Datenraum endgültig löschen?", jaText: "Unwiderruflich löschen", neinText: "Abbrechen",
              gefahr: true, platzhalter: v.bestaetigung,
            });
            if (eingabe === null || eingabe.trim() !== v.bestaetigung) { melde("Löschung abgebrochen."); return; }
            gesendet = true;
            const r = await SP.raumLoeschen(m.raum, v.bestaetigung, v.stand);
            melde(`${m.name} gelöscht — Datenraum „${m.raum}" (${r.geloescht} Einträge).`); setDetail(null); upd(entfernen);
          })
          /* Vor dem Senden und bei einer Absage (4xx) ist nichts gelöscht. */
          .catch((e) => melde(!gesendet || e.offen || e.status < 500 ? e.message : `Löschung unvollständig – erneut ausführen. ${e.message}`))
          .finally(() => loeschtGerade.delete(m.raum));
        return undefined;
      },
      rechnungStellen: (id) => {
        if (!SP.angemeldet()) {
          return upd((s) => {
            const m = s.mandanten.find((x) => x.id === id);
            if (!m) return s;
            /* Wie der Rechnungslauf: Testphase und Sperre werden nicht berechnet — eine Rechnung ließe sich nicht mehr löschen. */
            if (!stat(m.status).zahlt) { melde(`Status „${stat(m.status).label}“ wird nicht berechnet — keine Rechnung.`); return s; }
            /* Eine Rechnung über null Euro ist keine Freundlichkeit, sondern ein
               Beleg, den jemand ablegen, prüfen und acht Jahre aufbewahren muss
               (Buchungsbeleg, § 147 Abs. 3 AO). */
            const f = rechnungFaellig(m, ym);
            if (!f.faellig) {
              melde(f.grund === "ausgesetzt"
                ? "Für diesen Monat ist die Zahlung ausgesetzt — keine Rechnung."
                : "Dieser Monat ist kostenlos vereinbart — keine Rechnung.");
              return s;
            }
            const rg = baueRechnung(s, m, ym);
            if (rechnungVorhanden(s.rechnungen, rg)) { melde("Für diesen Zeitraum liegt bereits eine Rechnung vor."); return s; }
            if (istNullEuroRechnung(rg)) { melde("Rechnungsbetrag ist 0,00 € — keine 0-€-Rechnung erzeugt."); return s; }
            melde(`Rechnung ${rg.nummer} erzeugt.`);
            return bLog({ ...s, rechnungen: [rg, ...s.rechnungen] }, `Rechnung ${rg.nummer} für ${m.name} über ${eur(rg.brutto)}`);
          });
        }
        const mStart = db.mandanten.find((x) => x.id === id);
        if (!mStart) return undefined;
        if (!stat(mStart.status).zahlt) { melde(`Status „${stat(mStart.status).label}“ wird nicht berechnet — keine Rechnung.`); return undefined; }
        const fStart = rechnungFaellig(mStart, ym);
        if (!fStart.faellig) {
          melde(fStart.grund === "ausgesetzt"
            ? "Für diesen Monat ist die Zahlung ausgesetzt — keine Rechnung."
            : "Dieser Monat ist kostenlos vereinbart — keine Rechnung.");
          return undefined;
        }
        const vorabRg = baueRechnung(db, mStart, ym);
        if (rechnungVorhanden(db.rechnungen, vorabRg)) { melde("Für diesen Zeitraum liegt bereits eine Rechnung vor."); return undefined; }
        const sperrKey = `einzeln:${id}:${ym}`;
        if (rechnungLaeuft.has(sperrKey)) return undefined;
        rechnungLaeuft.add(sperrKey);
        return SP.rabatteVorschau(vorschauRumpfFuer(db, mStart, ym))
          .then((rabattErgebnis) => {
            upd((s) => {
              const m = s.mandanten.find((x) => x.id === id);
              if (!m || !stat(m.status).zahlt) return s;
              const f = rechnungFaellig(m, ym);
              if (!f.faellig) return s;
              const rg = baueRechnung(s, m, ym, { rabattErgebnis });
              if (rechnungVorhanden(s.rechnungen, rg)) { melde("Für diesen Zeitraum liegt bereits eine Rechnung vor."); return s; }
              if (istNullEuroRechnung(rg)) {
                melde("Dieser Monat ist durch Rabatt/Freimonat gedeckt (0,00 €) — keine 0-€-Rechnung erzeugt.");
                return s;
              }
              melde(`Rechnung ${rg.nummer} erzeugt.`);
              return bLog({ ...s, rechnungen: [rg, ...s.rechnungen] }, `Rechnung ${rg.nummer} für ${m.name} über ${eur(rg.brutto)}`);
            });
          })
          .catch((e) => {
            /* Fail-closed: ohne bestätigte Rabattprüfung keine unrabattierte Rechnung erzeugen. */
            melde(`Rabatte konnten nicht geprüft werden — keine Rechnung erzeugt. ${e && e.message ? e.message : ""}`.trim());
          })
          .finally(() => rechnungLaeuft.delete(sperrKey));
      },
      rechnungslauf: (monat) => {
        /* Der Server nimmt nur Monate bis heute (rechnungsausgang.mjs). Ein leeres oder künftiges Feld erzeugte vorher
           Rechnungen, die jedes weitere Speichern blockierten. */
        if (!tagGueltig(`${monat}-01`) || monat > heute().slice(0, 7)) {
          melde("Bitte den laufenden oder einen vergangenen Monat wählen — keine Rechnung erzeugt.");
          return undefined;
        }
        if (!SP.angemeldet()) {
          return upd((s) => {
            const neu = [];
            let uebersprungen = 0;
            const vorhandenNummern = new Set();
            const vorhandenSchluessel = new Set();
            for (const r of s.rechnungen) {
              if (!r) continue;
              if (r.nummer !== undefined) vorhandenNummern.add(r.nummer);
              if (r.art !== "storno") {
                const k = r.monat ? `m:${r.mandantId}|${r.monat}` : `z:${r.mandantId}|${r.zeitraum}`;
                vorhandenSchluessel.add(k);
              }
            }
            for (const m of s.mandanten) {
              if (!stat(m.status).zahlt) continue;
              const f = rechnungFaellig(m, monat);
              if (!f.faellig) { uebersprungen++; continue; }
              const rg = baueRechnung(s, m, monat);
              const km = `m:${rg.mandantId}|${rg.monat}`;
              const kz = `z:${rg.mandantId}|${rg.zeitraum}`;
              if (vorhandenNummern.has(rg.nummer) || vorhandenSchluessel.has(km) || vorhandenSchluessel.has(kz)) continue;
              if (istNullEuroRechnung(rg)) { uebersprungen++; continue; }
              vorhandenNummern.add(rg.nummer);
              vorhandenSchluessel.add(km);
              vorhandenSchluessel.add(kz);
              neu.push(rg);
            }
            /* Übersprungene werden genannt, nicht verschwiegen. Ein Lauf, der
               still weniger Rechnungen erzeugt als erwartet, ist der Anfang
               eines langen Suchtages. */
            const nachsatz = uebersprungen
              ? ` · ${uebersprungen} ${uebersprungen === 1 ? "Betrieb" : "Betriebe"} ausgesetzt oder kostenlos`
              : "";
            melde(neu.length
              ? `${neu.length} Rechnungen erzeugt.${nachsatz}`
              : `Keine neuen Rechnungen.${nachsatz}`);
            return bLog({ ...s, rechnungen: [...neu, ...s.rechnungen] },
              `Rechnungslauf ${monat}: ${neu.length} Rechnungen${nachsatz}`);
          });
        }
        const sperrKey = `lauf:${monat}`;
        if (rechnungLaeuft.has(sperrKey)) return undefined;
        rechnungLaeuft.add(sperrKey);
        const startVorhanden = new Set();
        for (const r of db.rechnungen || []) {
          if (!r) continue;
          if (r.art !== "storno") {
            startVorhanden.add(r.monat ? `m:${r.mandantId}|${r.monat}` : `z:${r.mandantId}|${r.zeitraum}`);
          }
        }
        const kandidaten = (db.mandanten || []).filter((m) => {
          if (!stat(m.status).zahlt) return false;
          if (!rechnungFaellig(m, monat).faellig) return false;
          const rgProbe = baueRechnung(db, m, monat);
          return !startVorhanden.has(`m:${rgProbe.mandantId}|${rgProbe.monat}`)
            && !startVorhanden.has(`z:${rgProbe.mandantId}|${rgProbe.zeitraum}`);
        });
        return Promise.all(kandidaten.map(async (m) => [m.id, await SP.rabatteVorschau(vorschauRumpfFuer(db, m, monat))]))
          .then((paare) => {
            const rabattMap = new Map(paare);
            upd((s) => {
              const neu = [];
              let uebersprungen = 0;
              const vorhandenNummern = new Set();
              const vorhandenSchluessel = new Set();
              for (const r of s.rechnungen) {
                if (!r) continue;
                if (r.nummer !== undefined) vorhandenNummern.add(r.nummer);
                if (r.art !== "storno") {
                  const k = r.monat ? `m:${r.mandantId}|${r.monat}` : `z:${r.mandantId}|${r.zeitraum}`;
                  vorhandenSchluessel.add(k);
                }
              }
              for (const m of s.mandanten) {
                if (!stat(m.status).zahlt) continue;
                const f = rechnungFaellig(m, monat);
                if (!f.faellig) { uebersprungen++; continue; }
                const rabattErgebnis = rabattMap.get(m.id);
                const rg = baueRechnung(s, m, monat, rabattErgebnis ? { rabattErgebnis } : undefined);
                const km = `m:${rg.mandantId}|${rg.monat}`;
                const kz = `z:${rg.mandantId}|${rg.zeitraum}`;
                if (vorhandenNummern.has(rg.nummer) || vorhandenSchluessel.has(km) || vorhandenSchluessel.has(kz)) continue;
                if (!rabattErgebnis) { uebersprungen++; continue; }
                if (istNullEuroRechnung(rg)) { uebersprungen++; continue; }
                vorhandenNummern.add(rg.nummer);
                vorhandenSchluessel.add(km);
                vorhandenSchluessel.add(kz);
                neu.push(rg);
              }
              const nachsatz = uebersprungen
                ? ` · ${uebersprungen} ${uebersprungen === 1 ? "Betrieb" : "Betriebe"} ausgesetzt oder kostenlos`
                : "";
              melde(neu.length
                ? `${neu.length} Rechnungen erzeugt.${nachsatz}`
                : `Keine neuen Rechnungen.${nachsatz}`);
              return bLog({ ...s, rechnungen: [...neu, ...s.rechnungen] },
                `Rechnungslauf ${monat}: ${neu.length} Rechnungen${nachsatz}`);
            });
          })
          .catch((e) => {
            /* Fail-closed: kein Teillauf mit unrabattierten Rechnungen bei Fehler in /api/rabatte/vorschau. */
            melde(`Rabatte konnten nicht geprüft werden — Rechnungslauf abgebrochen. ${e && e.message ? e.message : ""}`.trim());
          })
          .finally(() => rechnungLaeuft.delete(sperrKey));
      },
      rechnungPDF: (rg) => {
        const bytes = rechnungPDF(rg);
        if (lade(`${rg.nummer}.pdf`, bytes, "application/pdf")) melde("PDF erstellt.");
        else setAusgabe({ titel: `${rg.nummer}.pdf`, inhalt: "Die PDF-Datei kann in dieser Umgebung nicht gespeichert werden. Nutze stattdessen die Word-Ausgabe oder den Ausdruck." });
      },
      rechnungWord: (rg) => {
        const html = rechnungHTML(rg);
        if (lade(`${rg.nummer}.doc`, html, "application/msword")) melde("Word-Dokument erstellt.");
        else setAusgabe({ titel: `${rg.nummer}.doc`, inhalt: html });
      },

  };
}

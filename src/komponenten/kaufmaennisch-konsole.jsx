/* ==========================================================================
   CRYSTAL 1.5 — Betreiberkonsole „Kaufmännisch“ (alle 13 §-24-Bereiche)
   P27-2: Keine Doppelverwaltung, keine neuen NAV_BETREIBER-Einträge,
   0 Farb-Literale, 0 reale interne Individual-Staffeln!
   ========================================================================== */
import { useState, useEffect, useCallback } from "react";
import * as SP from "../speicher.js";
import { Card, CardHead, Btn, Field, Inp, Sel, Pill, Leer, Lab } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { eur, eur0, zahl } from "../lib/format.js";
import { fDatum } from "../lib/datum.js";
import { NUM } from "../ui/thema.js";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSIONEN,
  PREISVERSION_1219,
  PREISVERSION_2027,
  aktivePreisversionId,
  istPrioritySupportId,
  preisversion,
  preisRechnen,
  prioritySupportStatus,
} from "../../server/lib/preise.mjs";
import { WACHSTUMSSCHUTZ_STANDARD, TOLERANZ_GRENZEN_2027 } from "../../server/lib/wachstumsschutz.mjs";
import { paketZustand } from "../../server/lib/paketstand.mjs";
import { PAKET_ANZEIGENAMEN } from "../../server/lib/tarifempfehlung.mjs";
import { IntelligenceKontingentVorschau } from "./intelligence-kontingent.jsx";
import "../crystal15/kaufmaennisch.css";

export const KAUFMAENNISCH_BEREICHE = Object.freeze([
  { id: "tarife", nr: 1, label: "Tarife & Preise" },
  { id: "branchenpakete", nr: 2, label: "Branchenpakete" },
  { id: "intelligence", nr: 3, label: "Intelligence-Tarife" },
  { id: "zusatzleistungen", nr: 4, label: "Zusatzleistungen" },
  { id: "dienstleistungen", nr: 5, label: "Dienstleistungen" },
  { id: "supportpakete", nr: 6, label: "Supportpakete" },
  { id: "rabatte", nr: 7, label: "Rabatte & Aktionen" },
  { id: "vertraege", nr: 8, label: "Kundenverträge" },
  { id: "wachstumsschutz", nr: 9, label: "Wachstumsschutz" },
  { id: "preisversionen", nr: 10, label: "Preisversionen" },
  { id: "angebote", nr: 11, label: "Angebotskonfigurator" },
  { id: "kalkulation", nr: 12, label: "Kalkulation & Vorschau" },
  { id: "historie", nr: 13, label: "Änderungshistorie" },
]);

const STATUS_LABELS = Object.freeze({
  entwurf: { label: "Entwurf", tone: "neutral" },
  in_pruefung: { label: "In Prüfung", tone: "accent" },
  freigegeben: { label: "Freigegeben", tone: "ok" },
  geplant: { label: "Geplant", tone: "warn" },
  aktiv: { label: "Aktiv", tone: "ok" },
  abgeloest: { label: "Abgelöst", tone: "neutral" },
  archiviert: { label: "Archiviert", tone: "neutral" },
});

const WS_STATUS_LABELS = Object.freeze({
  im_tarif: { label: "Im Tarif", tone: "ok" },
  wachstumsschutz_aktiv: { label: "Wachstumsschutz aktiv", tone: "warn" },
  toleranz_ueberschritten: { label: "Toleranz überschritten", tone: "danger" },
  tarifklaerung_erforderlich: { label: "Tarifklärung erforderlich", tone: "danger" },
  individual_erforderlich: { label: "Individual erforderlich", tone: "danger" },
  kulanz_override: { label: "Kulanz-Override aktiv", tone: "ok" },
});

const ENTFERNTE_ANGEBOTE_TEXT = Object.freeze([
  "Erweiterter API-Zugang (öffentlich entfernt — § 18)",
  "Individuelle Schnittstellenentwicklung (öffentlich entfernt — § 18)",
  "Individuelle Schnittstellenbetreuung (öffentlich entfernt — § 18)",
  "Kostenpflichtige zusätzliche Mitarbeiterpakete (öffentlich entfernt — § 18)",
  "Kostenpflichtige zusätzliche KI-Nutzer (öffentlich entfernt — § 18)",
]);

const EINRICHTUNG_LABELS = Object.freeze({
  selbst: "Selbststart",
  basis: "Basis",
  business: "Business",
  enterpriseAb: "Enterprise (ab)",
  corporateAb: "Corporate (ab)",
  individualAb: "Individual (ab)",
  persoenlichAb: "Persönliche Einrichtung (ab)",
});

const LEER_OV = Object.freeze({
  tarifName: "",
  vertragsbezeichnung: "",
  grundpreis: "",
  festpreis: "",
  kostenlosesKonto: false,
  rabattProzent: "",
  sonderrabattProzent: "",
  zusatzrabattProzent: "",
  zusatzrabattGueltigBis: "",
  jahresrabattProzent: "",
  ablaufHinweisTage: "",
  freimonate: "",
  freimonateVariante: "",
  maxMitarbeiter: "",
  standorteInklusive: "",
  planerInklusive: "",
  betriebsleiterInklusive: "",
  paketeInklusive: "",
  zusatzStandort: "",
  zusatzPlaner: "",
  zusatzBetriebsleiter: "",
  intelligenceGrundpreis: "",
  intelligenceUmfang: "",
  kiKontingent: "",
  kostenfreieKiEinheiten: "",
  supportPaket: "",
  supportPreis: "",
  einrichtungsgebuehr: "",
  migrationskosten: "",
  gueltigAb: "",
  gueltigBis: "",
  rabattGueltigBis: "",
  abrechnungsintervall: "",
  vertragslaufzeit: "",
  kuendigungsfrist: "",
  wachstumsschutzTage: "",
  toleranzProzent: "",
  testTage: "",
  begruendung: "",
});

function paketLabel(id) {
  return String(id || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function zahlOderUndef(roh, ganz = false) {
  const txt = String(roh ?? "").trim();
  if (txt === "") return undefined;
  const n = Number(txt);
  if (!Number.isFinite(n)) return undefined;
  return ganz ? Math.round(n) : n;
}

/**
 * Zentrale Kaufmännisch-Hub-Komponente mit allen 13 Bereichen nach § 24.
 * Bestehende Großkunden-Tabs & Angebotskonfigurator werden nahtlos eingehängt.
 */
export function KaufmaennischKonsole({
  heuteTag = "2026-12-21",
  uebersicht = null,
  preisliste = null,
  angebote = null,
  initialBereich = "tarife",
  angeboteSlot = null,
  preisversionId = null,
  demo = false,
}) {
  const istDemo = demo === true || (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()?.demo === true);
  const [bereich, setBereich] = useState(initialBereich);
  const [pvDaten, setPvDaten] = useState(null);
  const [wsDaten, setWsDaten] = useState(null);
  const [staffelnDaten, setStaffelnDaten] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [fehler, setFehler] = useState(null);

  /* Bereich 10: Preisversionen + Entwurfs-Daten-Editor */
  const [neueVersionId, setNeueVersionId] = useState("");
  const [neueVersionAb, setNeueVersionAb] = useState("2027-02-01");
  const [neueVersionBis, setNeueVersionBis] = useState("");
  const [neueVersionGrund, setNeueVersionGrund] = useState("");
  const [bearbeiteVersionId, setBearbeiteVersionId] = useState(null);
  const [entwurfDaten, setEntwurfDaten] = useState(() => JSON.parse(JSON.stringify(preisversion(PREISVERSION_2027))));
  const [entwurfJsonModus, setEntwurfJsonModus] = useState(false);
  const [entwurfJsonText, setEntwurfJsonText] = useState("");
  const [auswirkung, setAuswirkung] = useState(null);
  const [publishCodes, setPublishCodes] = useState({});

  /* Bereich 8: Individuelle Overrides (gruppiert, § 25) */
  const [ovZielKey, setOvZielKey] = useState("");
  const [ovGeladen, setOvGeladen] = useState(null);
  const [ovFelder, setOvFelder] = useState(LEER_OV);
  const [ovCode, setOvCode] = useState("");

  /* Bereich 9: Wachstumsschutz-Override (alle 7 Felder) */
  const [wsZielKey, setWsZielKey] = useState("");
  const [wsTage, setWsTage] = useState("");
  const [wsToleranz, setWsToleranz] = useState("");
  const [wsMaxMa, setWsMaxMa] = useState("");
  const [wsKulanzBis, setWsKulanzBis] = useState("");
  const [wsVerlaengerung, setWsVerlaengerung] = useState("");
  const [wsSondervereinbarung, setWsSondervereinbarung] = useState("");
  const [wsAusnahmeAktiv, setWsAusnahmeAktiv] = useState(false);
  const [wsBegruendung, setWsBegruendung] = useState("");
  const [wsCode, setWsCode] = useState("");

  /* Bereich 12: Kalkulation & Vorschau */
  const [kalkVergleichAlt, setKalkVergleichAlt] = useState(PREISVERSION_1219);
  const [kalkMa, setKalkMa] = useState(45);
  const [kalkStandorte, setKalkStandorte] = useState(2);
  const [kalkPlaner, setKalkPlaner] = useState(2);
  const [kalkTarif, setKalkTarif] = useState("basis");
  const [kalkIntel, setKalkIntel] = useState("");
  const [kalkJahr, setKalkJahr] = useState(false);

  const laden = useCallback(async () => {
    if (istDemo) return;
    const [pvRes, wsRes, stRes] = await Promise.allSettled([
      SP.preisverwaltungUebersicht(),
      SP.preisverwaltungWachstumsschutzLesen(),
      SP.preisverwaltungIndividualStaffelnLesen(),
    ]);
    const ladeFehler = [];
    if (pvRes.status === "fulfilled" && pvRes.value) setPvDaten(pvRes.value);
    else if (pvRes.status === "rejected") ladeFehler.push(`Preisverwaltung: ${pvRes.reason?.message || "Ladefehler"}`);
    if (wsRes.status === "fulfilled" && wsRes.value) setWsDaten(wsRes.value);
    else if (wsRes.status === "rejected") ladeFehler.push(`Wachstumsschutz: ${wsRes.reason?.message || "Ladefehler"}`);
    if (stRes.status === "fulfilled" && stRes.value) setStaffelnDaten(stRes.value);
    else if (stRes.status === "rejected") ladeFehler.push(`Individual-Staffeln: ${stRes.reason?.message || "Ladefehler"}`);
    if (ladeFehler.length) setFehler(ladeFehler.join(" · "));
  }, [istDemo]);

  useEffect(() => {
    if (istDemo) return;
    laden();
  }, [laden, istDemo]);

  useEffect(() => {
    if (istDemo || !ovZielKey) {
      setOvGeladen(null);
      setOvFelder({ ...LEER_OV });
      return;
    }
    const [raum, mandantId] = ovZielKey.split("::");
    if (!raum || !mandantId) return;
    let aktiv = true;
    SP.preisverwaltungOverrideLesen(raum, mandantId)
      .then((res) => {
        if (!aktiv) return;
        const aktuell = res && res.vertrag && res.vertrag.aktuell ? res.vertrag.aktuell : null;
        setOvGeladen(aktuell);
        if (aktuell) {
          const wert = (k) => (aktuell[k] !== undefined && aktuell[k] !== null ? String(aktuell[k]) : "");
          setOvFelder({
            tarifName: wert("tarifName"),
            vertragsbezeichnung: wert("vertragsbezeichnung"),
            grundpreis: wert("grundpreis"),
            festpreis: wert("festpreis"),
            kostenlosesKonto: aktuell.kostenlosesKonto === true,
            rabattProzent: wert("rabattProzent"),
            sonderrabattProzent: wert("sonderrabattProzent"),
            zusatzrabattProzent: wert("zusatzrabattProzent"),
            zusatzrabattGueltigBis: wert("zusatzrabattGueltigBis"),
            jahresrabattProzent: wert("jahresrabattProzent"),
            ablaufHinweisTage: wert("ablaufHinweisTage"),
            freimonate: wert("freimonate"),
            freimonateVariante: wert("freimonateVariante"),
            maxMitarbeiter: wert("maxMitarbeiter"),
            standorteInklusive: wert("standorteInklusive"),
            planerInklusive: wert("planerInklusive"),
            betriebsleiterInklusive: wert("betriebsleiterInklusive"),
            paketeInklusive: wert("paketeInklusive"),
            zusatzStandort: wert("zusatzStandort"),
            zusatzPlaner: wert("zusatzPlaner"),
            zusatzBetriebsleiter: wert("zusatzBetriebsleiter"),
            intelligenceGrundpreis: wert("intelligenceGrundpreis"),
            intelligenceUmfang: wert("intelligenceUmfang"),
            kiKontingent: wert("kiKontingent"),
            kostenfreieKiEinheiten: wert("kostenfreieKiEinheiten"),
            supportPaket: wert("supportPaket"),
            supportPreis: wert("supportPreis"),
            einrichtungsgebuehr: wert("einrichtungsgebuehr"),
            migrationskosten: wert("migrationskosten"),
            gueltigAb: wert("gueltigAb"),
            gueltigBis: wert("gueltigBis"),
            rabattGueltigBis: wert("rabattGueltigBis"),
            abrechnungsintervall: wert("abrechnungsintervall"),
            vertragslaufzeit: wert("vertragslaufzeit"),
            kuendigungsfrist: wert("kuendigungsfrist"),
            wachstumsschutzTage: wert("wachstumsschutzTage"),
            toleranzProzent: wert("toleranzProzent"),
            testTage: wert("testTage"),
            begruendung: wert("begruendung"),
          });
        } else {
          setOvFelder({ ...LEER_OV });
        }
      })
      .catch(() => { if (aktiv) setOvGeladen(null); });
    return () => { aktiv = false; };
  }, [ovZielKey, istDemo]);

  useEffect(() => {
    if (!wsZielKey || !wsDaten || !Array.isArray(wsDaten.eintraege)) return;
    const treffer = wsDaten.eintraege.find((e) => `${e.raum}::${e.mandantId}` === wsZielKey);
    const ov = treffer && treffer.override ? treffer.override : null;
    if (ov) {
      setWsTage(ov.tage !== undefined && ov.tage !== null ? String(ov.tage) : "");
      setWsToleranz(ov.toleranzProzent !== undefined && ov.toleranzProzent !== null ? String(ov.toleranzProzent) : "");
      setWsMaxMa(ov.maxMitarbeiter !== undefined && ov.maxMitarbeiter !== null ? String(ov.maxMitarbeiter) : "");
      setWsKulanzBis(ov.kulanzBis || "");
      setWsVerlaengerung(ov.verlaengerungTage !== undefined && ov.verlaengerungTage !== null ? String(ov.verlaengerungTage) : "");
      setWsSondervereinbarung(ov.sondervereinbarung || "");
      setWsAusnahmeAktiv(ov.ausnahmeAktiv === true);
      setWsBegruendung(treffer.begruendung || "");
    } else {
      setWsTage("");
      setWsToleranz("");
      setWsMaxMa("");
      setWsKulanzBis("");
      setWsVerlaengerung("");
      setWsSondervereinbarung("");
      setWsAusnahmeAktiv(false);
      setWsBegruendung("");
    }
  }, [wsZielKey, wsDaten]);

  const aktivVersionId = preisversionId || aktivePreisversionId();
  const v2027 = preisversion(PREISVERSION_2027);
  const vAktiv = preisversion(aktivVersionId);
  const prioStatus = prioritySupportStatus(aktivVersionId);
  const pvAktivEintrag = pvDaten && Array.isArray(pvDaten.versionen)
    ? pvDaten.versionen.find((v) => v.id === aktivVersionId)
    : null;
  const hatApiBudget = Array.isArray(vAktiv.intelligence)
    && vAktiv.intelligence.some((it) => typeof it.apiBudget === "number" && Number.isFinite(it.apiBudget));
  const aktivIntelWarnstufen = Array.isArray(vAktiv.intelligenceWarnstufen) && vAktiv.intelligenceWarnstufen.length > 0
    ? vAktiv.intelligenceWarnstufen
    : null;
  const aktivNachbuchungen = Array.isArray(vAktiv.creditNachbuchungen) ? vAktiv.creditNachbuchungen : [];
  const aktivZusatzpaket = vAktiv.creditZusatzpaket && typeof vAktiv.creditZusatzpaket === "object"
    ? vAktiv.creditZusatzpaket
    : null;
  const aktivStatusLabel = pvAktivEintrag
    ? ((STATUS_LABELS[pvAktivEintrag.status] || {}).label || pvAktivEintrag.status)
    : "Aktiv";
  const mandantenListe = (pvDaten && pvDaten.mandanten) || (uebersicht && uebersicht.alleMandanten) || [];
  const monatKurz = String(heuteTag || "2026-12-21").slice(0, 7);

  const meldungNeu = (text) => { setFehler(null); setMeldung(text); };
  const fehlerNeu = (err) => { setMeldung(null); setFehler(err && err.message ? err.message : String(err)); };

  const inEntwurfKopieren = (quelle, vorId = "") => {
    const klon = JSON.parse(JSON.stringify(quelle || preisversion(PREISVERSION_2027)));
    setBearbeiteVersionId(null);
    setNeueVersionId(vorId);
    setNeueVersionGrund("Kopie aus Katalog als Entwurf");
    setEntwurfDaten(klon);
    setEntwurfJsonText(JSON.stringify(klon, null, 2));
    setEntwurfJsonModus(false);
    setBereich("preisversionen");
    meldungNeu("Katalogdaten in den Entwurfs-Editor kopiert (Bereich 10). Live-Preise bleiben unverändert.");
  };

  const entwurfBearbeitenLaden = (v) => {
    const klon = JSON.parse(JSON.stringify(v.daten || preisversion(PREISVERSION_2027)));
    setBearbeiteVersionId(v.id);
    setNeueVersionId(v.id);
    setNeueVersionAb(v.gueltigAb || "2027-02-01");
    setNeueVersionBis(v.gueltigBis || "");
    setNeueVersionGrund(v.aenderungsgrund || "");
    setEntwurfDaten(klon);
    setEntwurfJsonText(JSON.stringify(klon, null, 2));
    setEntwurfJsonModus(false);
    meldungNeu(`Entwurf ${v.id} zur Bearbeitung geladen.`);
  };

  const entwurfSpeichern = async () => {
    try {
      let datenSenden = entwurfDaten;
      if (entwurfJsonModus) {
        datenSenden = JSON.parse(entwurfJsonText);
      }
      if (neueVersionBis && neueVersionBis < neueVersionAb) {
        return fehlerNeu(new Error("Gültig bis darf nicht vor Gültig ab liegen."));
      }
      if (datenSenden && datenSenden.rabatte && datenSenden.rabatte.pilot !== undefined && datenSenden.rabatte.pilot !== null) {
        const p = datenSenden.rabatte.pilot;
        if (typeof p !== "object" || Array.isArray(p)
          || typeof p.prozent !== "number" || !Number.isFinite(p.prozent) || p.prozent < 0 || p.prozent > 100
          || !Number.isInteger(p.monate) || p.monate < 1 || p.monate > 120) {
          return fehlerNeu(new Error("Pilotrabatt erfordert Prozent (0–100) und Monate (1–120)."));
        }
      }
      if (bearbeiteVersionId) {
        await SP.preisverwaltungEntwurfAktualisieren({
          versionId: bearbeiteVersionId,
          gueltigAb: neueVersionAb,
          gueltigBis: neueVersionBis || null,
          aenderungsgrund: neueVersionGrund.trim(),
          daten: datenSenden,
        });
        meldungNeu(`Entwurf ${bearbeiteVersionId} aktualisiert (keine Auswirkung auf laufende Verträge).`);
        setBearbeiteVersionId(null);
      } else {
        await SP.preisverwaltungEntwurfErstellen({
          id: neueVersionId.trim(),
          gueltigAb: neueVersionAb,
          gueltigBis: neueVersionBis || null,
          aenderungsgrund: neueVersionGrund.trim(),
          basisVersion: PREISVERSION_2027,
          daten: datenSenden,
        });
        meldungNeu("Preisversions-Entwurf erstellt (keine Auswirkung auf laufende Verträge).");
      }
      setNeueVersionId("");
      setNeueVersionBis("");
      setNeueVersionGrund("");
      await laden();
    } catch (e) { fehlerNeu(e); }
  };

  const statusAendern = async (versionId, zielStatus) => {
    try {
      await SP.preisverwaltungStatusSetzen({ versionId, zielStatus, grund: "Betreiberkonsole" });
      meldungNeu(`Version ${versionId} auf „${(STATUS_LABELS[zielStatus] || {}).label || zielStatus}“ gesetzt.`);
      await laden();
    } catch (e) { fehlerNeu(e); }
  };

  const auswirkungLaden = async (versionId) => {
    try {
      const res = await SP.preisverwaltungAuswirkung(versionId);
      setAuswirkung({
        ...(res.auswirkung || {}),
        nichtPruefbar: Array.isArray(res.nichtPruefbar) ? res.nichtPruefbar : [],
      });
      meldungNeu(`Auswirkungsübersicht für ${versionId} aktualisiert.`);
    } catch (e) { fehlerNeu(e); }
  };

  const veroeffentlichen = async (versionId, gueltigAb) => {
    const code = String(publishCodes[versionId] || "").trim();
    try {
      const res = await SP.preisverwaltungVeroeffentlichen({ versionId, gueltigAb, zweifaktor: code });
      setPublishCodes((prev) => ({ ...prev, [versionId]: "" }));
      meldungNeu(`Version ${versionId} ist jetzt „${res.status}“ (ab ${fDatum(res.gueltigAb)}). Bestehende Verträge bleiben unverändert.`);
      await laden();
    } catch (e) { fehlerNeu(e); }
  };

  const hatPilot = Boolean(entwurfDaten.rabatte && entwurfDaten.rabatte.pilot && typeof entwurfDaten.rabatte.pilot === "object");
  const setzeEntwurfZahl = (bereichKey, feld, roh, ganz = false) => {
    const wert = zahlOderUndef(roh, ganz);
    setEntwurfDaten((prev) => {
      if (!bereichKey) {
        const neu = { ...prev };
        if (wert === undefined) delete neu[feld];
        else neu[feld] = wert;
        return neu;
      }
      const alt = prev[bereichKey] && typeof prev[bereichKey] === "object" ? prev[bereichKey] : {};
      const neuBereich = { ...alt };
      if (wert === undefined) delete neuBereich[feld];
      else neuBereich[feld] = wert;
      return { ...prev, [bereichKey]: neuBereich };
    });
  };
  const setzePilotZahl = (feld, roh, ganz = false) => {
    const wert = zahlOderUndef(roh, ganz);
    setEntwurfDaten((prev) => {
      const altPilot = prev.rabatte && prev.rabatte.pilot && typeof prev.rabatte.pilot === "object" ? prev.rabatte.pilot : null;
      if (!altPilot) return prev;
      const neuPilot = { ...altPilot };
      if (wert === undefined) delete neuPilot[feld];
      else neuPilot[feld] = wert;
      return { ...prev, rabatte: { ...(prev.rabatte || {}), pilot: neuPilot } };
    });
  };

  const setOvFeld = (k, val) => setOvFelder((prev) => ({ ...prev, [k]: val }));

  const overrideSpeichern = async () => {
    const [raum, mandantId] = ovZielKey.split("::");
    if (!raum || !mandantId) return fehlerNeu(new Error("Bitte zuerst einen Mandanten wählen."));
    if (ovFelder.gueltigAb && ovFelder.gueltigBis && ovFelder.gueltigBis < ovFelder.gueltigAb) {
      return fehlerNeu(new Error("gueltigBis darf nicht vor gueltigAb liegen."));
    }
    if (ovFelder.gueltigAb && ovFelder.rabattGueltigBis && ovFelder.rabattGueltigBis < ovFelder.gueltigAb) {
      return fehlerNeu(new Error("rabattGueltigBis darf nicht vor gueltigAb liegen."));
    }
    if (ovFelder.gueltigAb && ovFelder.zusatzrabattGueltigBis && ovFelder.zusatzrabattGueltigBis < ovFelder.gueltigAb) {
      return fehlerNeu(new Error("zusatzrabattGueltigBis darf nicht vor gueltigAb liegen."));
    }
    if (ovFelder.zusatzrabattProzent !== "" && Number(ovFelder.zusatzrabattProzent) > 0 && !ovFelder.zusatzrabattGueltigBis && !ovFelder.rabattGueltigBis && !ovFelder.gueltigBis) {
      return fehlerNeu(new Error("zusatzrabattProzent > 0 erfordert zusatzrabattGueltigBis, rabattGueltigBis oder gueltigBis."));
    }
    try {
      const ov = { begruendung: ovFelder.begruendung.trim() };
      /* Mittel 9: Nicht im Formular gerenderte strukturierte Felder aus `ovGeladen` erhalten (kein stiller Datenverlust). */
      const bewahrteFelder = [
        "paketPreise", "inklusivAuswahl", "kiNachbuchungPreise", "stundensaetze",
        "funktionsumfang", "kostenloseLeistungen", "einmaligeLeistungen", "wiederkehrendeLeistungen",
      ];
      if (ovGeladen && typeof ovGeladen === "object") {
        for (const bk of bewahrteFelder) {
          if (Object.hasOwn(ovGeladen, bk) && ovGeladen[bk] !== undefined) ov[bk] = ovGeladen[bk];
        }
      }
      const numFelder = [
        "grundpreis", "festpreis", "rabattProzent", "sonderrabattProzent", "zusatzrabattProzent", "jahresrabattProzent",
        "zusatzStandort", "zusatzPlaner", "zusatzBetriebsleiter",
        "intelligenceGrundpreis", "supportPreis", "einrichtungsgebuehr", "migrationskosten", "toleranzProzent",
      ];
      const intFelder = [
        "freimonate", "maxMitarbeiter", "standorteInklusive", "planerInklusive",
        "betriebsleiterInklusive", "paketeInklusive", "kiKontingent", "kostenfreieKiEinheiten",
        "wachstumsschutzTage", "testTage", "ablaufHinweisTage",
      ];
      const textFelder = [
        "tarifName", "vertragsbezeichnung", "intelligenceUmfang", "supportPaket", "freimonateVariante",
        "gueltigAb", "gueltigBis", "rabattGueltigBis", "zusatzrabattGueltigBis", "abrechnungsintervall", "vertragslaufzeit", "kuendigungsfrist",
      ];
      for (const k of numFelder) {
        if (ovFelder[k] !== "") ov[k] = Number(ovFelder[k]);
      }
      for (const k of intFelder) {
        if (ovFelder[k] !== "") ov[k] = Math.round(Number(ovFelder[k]));
      }
      for (const k of textFelder) {
        if (ovFelder[k] !== "") ov[k] = String(ovFelder[k]).trim();
      }
      if (ovFelder.kostenlosesKonto) ov.kostenlosesKonto = true;
      await SP.preisverwaltungOverrideSpeichern({ raum, mandantId, override: ov, zweifaktor: ovCode.trim() });
      setOvCode("");
      meldungNeu(`Kunden-Override für ${mandantId} gespeichert (hashverkettet protokolliert).`);
      await laden();
    } catch (e) { fehlerNeu(e); }
  };

  const wsOverrideSpeichern = async () => {
    const [raum, mandantId] = wsZielKey.split("::");
    if (!raum || !mandantId) return fehlerNeu(new Error("Bitte zuerst einen Mandanten wählen."));
    try {
      const ov = {
        ...(wsTage !== "" ? { tage: Math.round(Number(wsTage)) } : {}),
        ...(wsToleranz !== "" ? { toleranzProzent: Number(wsToleranz) } : {}),
        ...(wsMaxMa !== "" ? { maxMitarbeiter: Math.round(Number(wsMaxMa)) } : {}),
        ...(wsKulanzBis ? { kulanzBis: wsKulanzBis } : {}),
        ...(wsVerlaengerung !== "" ? { verlaengerungTage: Math.round(Number(wsVerlaengerung)) } : {}),
        ...(wsSondervereinbarung.trim() ? { sondervereinbarung: wsSondervereinbarung.trim() } : {}),
        ...(wsAusnahmeAktiv ? { ausnahmeAktiv: true } : {}),
      };
      await SP.preisverwaltungWachstumsschutzOverride({
        raum,
        mandantId,
        override: ov,
        begruendung: wsBegruendung.trim(),
        zweifaktor: wsCode.trim(),
      });
      setWsCode("");
      setWsBegruendung("");
      meldungNeu(`Wachstumsschutz-Override für ${mandantId} gespeichert.`);
      await laden();
    } catch (e) { fehlerNeu(e); }
  };

  const kalkAlt = (() => {
    try {
      const vVergleich = preisversion(kalkVergleichAlt);
      const tarifAlt = vVergleich.tarife.some((t) => t.id === kalkTarif)
        ? kalkTarif
        : (vVergleich.tarife[vVergleich.tarife.length - 1]?.id || "enterprise");
      return preisRechnen(kalkVergleichAlt, {
        tarif: tarifAlt,
        planer: kalkPlaner,
        aktiveMitarbeiter: kalkMa,
        standorte: kalkStandorte,
        standortPersonen: Array.from({ length: Math.max(1, kalkStandorte) }, () => Math.ceil(kalkMa / Math.max(1, kalkStandorte))),
        zahlweise: kalkJahr ? "jahr" : "monat",
      });
    } catch { return null; }
  })();

  const kalkNeu = (() => {
    try {
      return preisRechnen(aktivVersionId, {
        tarif: kalkTarif,
        planer: kalkPlaner,
        aktiveMitarbeiter: kalkMa,
        standorte: kalkStandorte,
        intelligence: kalkIntel || null,
        zahlweise: kalkJahr ? "jahr" : "monat",
      });
    } catch { return null; }
  })();

  return (
    <section className="c15-km-root" aria-label="Kaufmännisch" data-testid="kaufmaennisch-konsole">
      <div className="c15-km-nav-wrap">
        <div className="c15-km-zeile">
          <Lab>Kaufmännisch · 13 Bereiche (§ 24) · Aktiv: {AKTUELLE_PREISVERSION} · Vergleich: {kalkVergleichAlt}</Lab>
          <div className="c15-km-zeile-rechts">
            <Pill size="sm" tone="neutral">Rechtssperren geschlossen (buchungAktiv: false)</Pill>
          </div>
        </div>
        <nav className="c15-km-nav" aria-label="Kaufmännische Bereiche">
          {KAUFMAENNISCH_BEREICHE.map((b) => {
            const aktiv = bereich === b.id;
            return (
              <button
                key={b.id}
                type="button"
                aria-current={aktiv ? "page" : undefined}
                className={`c15-km-tab${aktiv ? " c15-km-tab--aktiv" : ""}`}
                onClick={() => { setBereich(b.id); setFehler(null); setMeldung(null); }}
              >
                <span className="c15-km-tab-nr">{b.nr}.</span>
                <span>{b.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {fehler && <div role="alert" className="c15-km-status-banner c15-km-status-banner--danger">{fehler}</div>}
      {meldung && <div role="status" aria-live="polite" className="c15-km-status-banner">{meldung}</div>}

      {/* 1. Tarife & Preise */}
      {bereich === "tarife" && (
        <div className="c15-km-stack">
          <Card>
            <CardHead right={<Pill size="sm" tone={pvAktivEintrag && pvAktivEintrag.status !== "aktiv" ? "accent" : "ok"}>{aktivStatusLabel} {AKTUELLE_PREISVERSION}</Pill>}>
              1. Tarife &amp; Preise (Mehr Mitarbeiter. Gleicher Preis.)
            </CardHead>
            <div className="c15-km-pad">
              <div className="c15-km-zeile">
                <div className="c15-km-meta">
                  Aktive Code-Version: <strong>{AKTUELLE_PREISVERSION}</strong>. Änderungen erfolgen ausschließlich über den 7-Zustände-Workflow (Bereich 10).
                </div>
                <Btn size="sm" onClick={() => inEntwurfKopieren(v2027, `${AKTUELLE_PREISVERSION}-entwurf`)}>Als Entwurf bearbeiten / kopieren</Btn>
              </div>
              <div className="c15-km-grid">
                {v2027.tarife.map((t) => (
                  <div key={t.id} className="c15-km-box">
                    <div className="c15-km-zeile">
                      <strong>{t.name}</strong>
                      {t.aufAnfrage && <Pill size="sm" tone="warn">auf Anfrage</Pill>}
                    </div>
                    <div className="c15-km-preis">{t.abPreis ? `ab ${eur(t.grund)}` : eur(t.grund)}</div>
                    <div className="c15-km-meta">
                      {t.maxMitarbeiter ? `bis ${zahl(t.maxMitarbeiter)} aktive MA (Toleranz ${zahl(t.wachstumsschutzMaxMitarbeiter)})` : "Individuelle Grenzen"}
                    </div>
                    <div className="c15-km-meta">
                      {t.standorteInklusive === 1 ? "1 Standort" : `${t.standorteInklusive ?? "indiv."} Standorte`} · {t.planerInklusive ?? "indiv."} Planer · {t.kostenloseBetriebsleiter} BL inkl. · {t.paketeInklusive === 1 ? "1 Branchenpaket inkl." : `${t.paketeInklusive ?? "indiv."} Branchenpakete inkl.`}
                    </div>
                  </div>
                ))}
              </div>
              <div className="c15-km-box">
                <Lab>Vertrauliche Individual-Staffeln (nur Betreiber, Laufzeit-Konfiguration § 22)</Lab>
                <div className="c15-km-meta">
                  Quelle: <strong>{staffelnDaten ? staffelnDaten.quelle : "fallback"}</strong> ·{" "}
                  {staffelnDaten && Array.isArray(staffelnDaten.staffeln) && staffelnDaten.staffeln.length > 0
                    ? `${zahl(staffelnDaten.staffeln.length)} konfigurierte Bänder (nur serverseitig gespeichert).`
                    : "Standard fail-closed []: ab 1.299 €/Mon., Preis auf Anfrage."}
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* 2. Branchenpakete */}
      {bereich === "branchenpakete" && (
        <Card>
          <CardHead right={<Pill size="sm" tone="neutral">Anrechnung Specialized: {eur(v2027.inklusivAnrechnung)}</Pill>}>
            2. Branchenpakete (§ 12–§ 14)
          </CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-zeile">
              <div className="c15-km-meta">Festpreis je Kundenkonto und Monat (keine Multiplikation mit der Mitarbeiterzahl). Pflegeeinrichtungen und Ambulante Pflege jeweils 49 €.</div>
              <Btn size="sm" onClick={() => inEntwurfKopieren(v2027, `${AKTUELLE_PREISVERSION}-pakete`)}>Im Entwurfs-Editor öffnen</Btn>
            </div>
            <div className="c15-km-table-wrap">
              <table className="c15-km-table">
                <thead><tr><th>Kategorie</th><th>Paket</th><th>Status</th><th className="c15-km-num">Monatspreis</th><th className="c15-km-num">Mit Inklusivplatz</th></tr></thead>
                <tbody>
                  {v2027.paketKategorien.standard.ids.map((id) => {
                    const z = paketZustand(id);
                    return (
                      <tr key={id}><td>Standard</td><td>{Object.hasOwn(PAKET_ANZEIGENAMEN, id) ? PAKET_ANZEIGENAMEN[id] : paketLabel(id)}</td><td><Pill size="sm" tone={z === 5 ? "ok" : "warn"}>{z === 5 ? "Z5 · buchbar" : z === 3 ? "Z3 · technisch verfügbar" : `Z${z} · in Vorbereitung`}</Pill></td><td className="c15-km-num">{eur(v2027.pakete[id])}</td><td className="c15-km-num">{eur(0)}</td></tr>
                    );
                  })}
                  {v2027.paketKategorien.professional.ids.map((id) => {
                    const z = paketZustand(id);
                    return (
                      <tr key={id}><td>Professional</td><td>{Object.hasOwn(PAKET_ANZEIGENAMEN, id) ? PAKET_ANZEIGENAMEN[id] : paketLabel(id)}</td><td><Pill size="sm" tone={z === 5 ? "ok" : "warn"}>{z === 5 ? "Z5 · buchbar" : z === 3 ? "Z3 · technisch verfügbar" : `Z${z} · in Vorbereitung`}</Pill></td><td className="c15-km-num">{eur(v2027.pakete[id])}</td><td className="c15-km-num">{eur(0)}</td></tr>
                    );
                  })}
                  {Object.entries(v2027.paketKategorien.specialized.preise).map(([id, preis]) => {
                    const z = paketZustand(id);
                    return (
                      <tr key={id}><td>Specialized</td><td>{Object.hasOwn(PAKET_ANZEIGENAMEN, id) ? PAKET_ANZEIGENAMEN[id] : paketLabel(id)}</td><td><Pill size="sm" tone={z === 5 ? "ok" : "warn"}>{z === 5 ? "Z5 · buchbar" : z === 3 ? "Z3 · technisch verfügbar" : `Z${z} · in Vorbereitung`}</Pill></td><td className="c15-km-num">{eur(preis)}</td><td className="c15-km-num">{eur(Math.max(0, preis - v2027.inklusivAnrechnung))}</td></tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      )}

      {/* 3. Intelligence-Tarife + WP-I35 Mount */}
      {bereich === "intelligence" && (
        <div className="c15-km-stack">
          <Card>
            <CardHead
              right={
                <Pill size="sm" tone={hatApiBudget ? "ok" : "warn"}>
                  {hatApiBudget ? "API-Budget aktiv (Betreiberansicht)" : "apiBudget: null (keine externe KI)"}
                </Pill>
              }
            >
              3. Intelligence-Tarife &amp; Nachbuchungen (§ 15–§ 16)
            </CardHead>
            <div className="c15-km-pad">
              <div className="c15-km-grid">
                {(Array.isArray(vAktiv.intelligence) ? vAktiv.intelligence : []).map((it) => {
                  const kontingent = typeof it.credits === "number"
                    ? it.credits
                    : (typeof it.einheiten === "number" ? it.einheiten : null);
                  const einheitLabel = typeof it.einheiten === "number" ? "Einheiten" : "Credits";
                  return (
                    <div key={it.id} className="c15-km-box">
                      <strong>{it.name}</strong>
                      <div className="c15-km-preis">{it.abPreis ? `ab ${eur(it.preis)}` : eur(it.preis)}</div>
                      <div className="c15-km-meta">
                        {it.kurz ? `${it.kurz} · ` : ""}
                        {kontingent !== null ? `${zahl(kontingent)} ${einheitLabel}/Mon.` : "Individuelles Kontingent"}
                        {typeof it.apiBudget === "number" && Number.isFinite(it.apiBudget)
                          ? ` · API-Budget ${eur(it.apiBudget)}`
                          : ""}
                      </div>
                    </div>
                  );
                })}
              </div>
              {aktivZusatzpaket && (
                <div className="c15-km-box">
                  <Lab>
                    Credit-Zusatzpaket
                    {aktivIntelWarnstufen && aktivNachbuchungen.length === 0
                      ? ` (Warnstufen ${aktivIntelWarnstufen.join(" / ")} %)`
                      : ""}
                  </Lab>
                  <div className="c15-km-zeile-rechts">
                    <Pill size="sm" tone="neutral">
                      {zahl(aktivZusatzpaket.credits ?? aktivZusatzpaket.einheiten)} Credits: {eur(aktivZusatzpaket.preis)}
                      {typeof aktivZusatzpaket.apiBudgetErhoehung === "number" && Number.isFinite(aktivZusatzpaket.apiBudgetErhoehung)
                        ? ` · API-Budget +${eur(aktivZusatzpaket.apiBudgetErhoehung)}`
                        : ""}
                    </Pill>
                  </div>
                </div>
              )}
              {aktivNachbuchungen.length > 0 && (
                <div className="c15-km-box">
                  <Lab>
                    Nachbuchungspakete (keine automatische Nachbuchung
                    {aktivIntelWarnstufen ? `, Warnstufen ${aktivIntelWarnstufen.join(" / ")} %` : ""}
                    )
                  </Lab>
                  <div className="c15-km-zeile-rechts">
                    {aktivNachbuchungen.map((n) => (
                      <Pill key={n.id} size="sm" tone="neutral">
                        {zahl(n.einheiten ?? n.credits)} Einh.: {eur(n.preis)}
                      </Pill>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Card>
          <IntelligenceKontingentVorschau
            mandant={null}
            monat={monatKurz}
            preisversion={aktivVersionId}
            mitInternBudget={hatApiBudget}
          />
        </div>
      )}

      {/* 4. Zusatzleistungen */}
      {bereich === "zusatzleistungen" && (
        <Card>
          <CardHead>4. Organisatorische Zusatzleistungen (§ 17) &amp; §-18-Sperre</CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-grid">
              <div className="c15-km-box"><strong>Zusätzlicher Mitarbeiter (im Tarif)</strong><div className="c15-km-preis">{eur(0)}</div></div>
              <div className="c15-km-box"><strong>Zusätzlicher Planer</strong><div className="c15-km-preis">{eur(v2027.zusatzPlaner)}</div></div>
              <div className="c15-km-box"><strong>Zusätzlicher Standort</strong><div className="c15-km-preis">{eur(v2027.zusatzStandort)}</div></div>
              <div className="c15-km-box"><strong>Zusätzlicher Betriebsleiter</strong><div className="c15-km-preis">{eur(v2027.zusatzBetriebsleiter)}</div></div>
              {Object.values(v2027.addons).map((a) => (
                <div key={a.id} className="c15-km-box">
                  <strong>{a.name}</strong>
                  <div className="c15-km-preis">{a.nachAngebot ? "Nach Angebot" : `${a.abPreis ? "ab " : ""}${eur(a.preis)}`}</div>
                </div>
              ))}
            </div>
            <div className="c15-km-box c15-km-box--danger">
              <Lab>Öffentlich entfernte Angebote (§ 18 — strikt gesperrt)</Lab>
              <ul className="c15-km-list">
                {ENTFERNTE_ANGEBOTE_TEXT.map((t) => <li key={t} className="c15-km-meta">{t}</li>)}
              </ul>
            </div>
          </div>
        </Card>
      )}

      {/* 5. Dienstleistungen */}
      {bereich === "dienstleistungen" && (
        <Card>
          <CardHead>5. Einrichtung, Onboarding &amp; Dienstleistungen (§ 20–§ 21)</CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-grid">
              {Object.entries(v2027.einrichtung).filter(([, val]) => typeof val === "number").map(([id, val]) => (
                <div key={id} className="c15-km-box"><strong>Onboarding: {EINRICHTUNG_LABELS[id] || paketLabel(id)}</strong><div className="c15-km-preis">{eur(val)}</div><div className="c15-km-meta">einmalig</div></div>
              ))}
            </div>
            <div className="c15-km-table-wrap">
              <table className="c15-km-table">
                <thead><tr><th>Leistung</th><th>Einheit</th><th className="c15-km-num">Preis</th></tr></thead>
                <tbody>
                  {v2027.services.map((sv) => (
                    <tr key={sv.id}>
                      <td>{sv.name}{sv.zusatz ? ` (${sv.zusatz})` : ""}</td>
                      <td>{sv.einheit || "nach Angebot"}</td>
                      <td className="c15-km-num">{sv.nachAngebot ? "Nach Angebot" : `${sv.abPreis ? "ab " : ""}${eur(sv.preis)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      )}

      {/* 6. Supportpakete */}
      {bereich === "supportpakete" && (
        <Card>
          <CardHead>6. Supportpakete (§ 19)</CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-grid">
              {v2027.support.map((s) => {
                const istPrio = istPrioritySupportId(s.id);
                const aktiv = !istPrio && s.aktiv === true;
                return (
                  <div key={s.id} className={`c15-km-box${aktiv ? "" : " c15-km-box--warn"}`}>
                    <div className="c15-km-zeile">
                      <strong>{s.name}</strong>
                      <Pill size="sm" tone={aktiv ? "ok" : "warn"}>{aktiv ? "Vorbereitet" : "Gate geschlossen"}</Pill>
                    </div>
                    <div className="c15-km-preis">{eur(s.preis)}</div>
                    <div className="c15-km-meta">
                      Reaktionsziel: {s.reaktionsziel}
                      {aktiv ? "" : ` · erst nach Leistungsfähigkeit aktivierbar${istPrio && prioStatus ? ` (aktiv: false, buchung_aktiv: ${String(prioStatus.buchung_aktiv)})` : ""}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* 7. Rabatte & Aktionen */}
      {bereich === "rabatte" && (
        <Card>
          <CardHead>7. Rabatte &amp; Aktionen (§ 23 · Single Source)</CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-grid">
              <div className="c15-km-box"><strong>Testzeitraum</strong><div className="c15-km-preis">{v2027.testbetrieb.tage} Tage</div><div className="c15-km-meta">Regulär: nur Grundtarif kostenlos. Keine Zahlungsdaten, keine Auto-Verlängerung.</div></div>
              <div className="c15-km-box"><strong>Jahresvorauszahlung</strong><div className="c15-km-preis">{v2027.rabatte.jahresvorauszahlungProzent} %</div><div className="c15-km-meta">Nur auf rabattfähige wiederkehrende Software.</div></div>
              <div className="c15-km-box"><strong>Pilotkundenrabatt</strong><div className="c15-km-preis">{v2027.rabatte.pilot.prozent} %</div><div className="c15-km-meta">{v2027.rabatte.pilot.kostenloseTage} Tage komplett kostenlos (Grundtarif, Pakete, Intelligence) · danach {v2027.rabatte.pilot.monate} Monate · max. {v2027.rabatte.pilot.hoechstKunden} Pilotkunden.</div></div>
            </div>
            <div className="c15-km-meta">
              Rabatte sind <strong>nicht kumulierbar</strong> (es gilt der höchste Satz). Einmalige Leistungen, KI-Nachbuchungen und Dienstleistungen sind ausgeschlossen. Kundenspezifische Aktionen werden weiterhin über den Navigationspunkt <strong>Rabatte</strong> gepflegt.
            </div>
          </div>
        </Card>
      )}

      {/* 8. Individuelle Kundenverträge (§ 25) */}
      {bereich === "vertraege" && (
        <Card>
          <CardHead right={<Pill size="sm" tone="ok">Sicherheit unveränderlich</Pill>}>
            8. Individuelle Kundenverträge &amp; Overrides (§ 25)
          </CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-zeile">
              <div className="c15-km-meta">Vorrangfolge: <strong>Vertrag/Override &gt; Kunden-Rabatt &gt; Aktive Preisversion</strong>. Bestehende Altverträge bleiben unverändert geschützt.</div>
              <Pill size="sm" tone="neutral">47 Validierte Felder (§ 25)</Pill>
            </div>
            <div className="c15-km-grid">
              <Field label="Mandant">
                <Sel value={ovZielKey} onChange={(e) => setOvZielKey(e.target.value)}>
                  <option value="">— wählen —</option>
                  {mandantenListe.map((m) => (
                    <option key={`${m.raum}::${m.id}`} value={`${m.raum}::${m.id}`}>{m.name} ({m.tarif} · {m.preisversion})</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Begründung (Pflicht)"><Inp value={ovFelder.begruendung} maxLength={500} onChange={(e) => setOvFeld("begruendung", e.target.value)} /></Field>
              <Field label="2FA-Code"><Inp type="text" inputMode="numeric" maxLength={8} className="c15-km-2fa" value={ovCode} onChange={(e) => setOvCode(e.target.value)} /></Field>
            </div>
            <details open className="c15-km-box">
              <summary><Lab>Tarif, Festpreis &amp; Rabatte</Lab></summary>
              <div className="c15-km-grid">
                <Field label="Tarifname (Anzeige)"><Inp value={ovFelder.tarifName} onChange={(e) => setOvFeld("tarifName", e.target.value)} /></Field>
                <Field label="Vertragsbezeichnung"><Inp value={ovFelder.vertragsbezeichnung} onChange={(e) => setOvFeld("vertragsbezeichnung", e.target.value)} /></Field>
                <Field label="Grundpreis (€/Mon.)"><Inp type="number" min={0} step="0.01" value={ovFelder.grundpreis} onChange={(e) => setOvFeld("grundpreis", e.target.value)} /></Field>
                <Field label="Festpreis (€ netto/Mon.)"><Inp type="number" min={0} step="0.01" value={ovFelder.festpreis} onChange={(e) => setOvFeld("festpreis", e.target.value)} /></Field>
                <Field label="Rabatt (%)"><Inp type="number" min={0} max={100} value={ovFelder.rabattProzent} onChange={(e) => setOvFeld("rabattProzent", e.target.value)} /></Field>
                <Field label="Sonderrabatt (%)"><Inp type="number" min={0} max={100} value={ovFelder.sonderrabattProzent} onChange={(e) => setOvFeld("sonderrabattProzent", e.target.value)} /></Field>
                <Field label="Zusatzrabatt kaskadiert (%)"><Inp type="number" min={0} max={100} value={ovFelder.zusatzrabattProzent} onChange={(e) => setOvFeld("zusatzrabattProzent", e.target.value)} /></Field>
                <Field label="Jahresrabatt (%)"><Inp type="number" min={0} max={100} value={ovFelder.jahresrabattProzent} onChange={(e) => setOvFeld("jahresrabattProzent", e.target.value)} /></Field>
                <Field label="Ablaufhinweis (Tage)"><Inp type="number" min={0} max={365} value={ovFelder.ablaufHinweisTage} placeholder="14" onChange={(e) => setOvFeld("ablaufHinweisTage", e.target.value)} /></Field>
                <Field label="Freimonate"><Inp type="number" min={0} value={ovFelder.freimonate} onChange={(e) => setOvFeld("freimonate", e.target.value)} /></Field>
                <Field label="Freimonat-Variante">
                  <Sel value={ovFelder.freimonateVariante} onChange={(e) => setOvFeld("freimonateVariante", e.target.value)}>
                    <option value="">— Standard (Preisreduzierung) —</option>
                    <option value="preisreduzierung">Preisreduzierung (Laufzeit unverändert)</option>
                    <option value="laufzeitverlaengerung">Laufzeitverlängerung (Betrag unverändert)</option>
                  </Sel>
                </Field>
                <label className="c15-km-check">
                  <input type="checkbox" checked={ovFelder.kostenlosesKonto} onChange={(e) => setOvFeld("kostenlosesKonto", e.target.checked)} />
                  <span>Kostenloses Konto</span>
                </label>
              </div>
            </details>
            <details className="c15-km-box">
              <summary><Lab>Grenzen &amp; Inklusivleistungen</Lab></summary>
              <div className="c15-km-grid">
                <Field label="Indiv. Mitarbeitergrenze"><Inp type="number" min={0} value={ovFelder.maxMitarbeiter} onChange={(e) => setOvFeld("maxMitarbeiter", e.target.value)} /></Field>
                <Field label="Standorte inkl."><Inp type="number" min={0} value={ovFelder.standorteInklusive} onChange={(e) => setOvFeld("standorteInklusive", e.target.value)} /></Field>
                <Field label="Planer inkl."><Inp type="number" min={0} value={ovFelder.planerInklusive} onChange={(e) => setOvFeld("planerInklusive", e.target.value)} /></Field>
                <Field label="Betriebsleiter inkl."><Inp type="number" min={0} value={ovFelder.betriebsleiterInklusive} onChange={(e) => setOvFeld("betriebsleiterInklusive", e.target.value)} /></Field>
                <Field label="Pakete inkl."><Inp type="number" min={0} value={ovFelder.paketeInklusive} onChange={(e) => setOvFeld("paketeInklusive", e.target.value)} /></Field>
                <Field label="Zusatz-Standort (€)"><Inp type="number" min={0} step="0.01" value={ovFelder.zusatzStandort} onChange={(e) => setOvFeld("zusatzStandort", e.target.value)} /></Field>
                <Field label="Zusatz-Planer (€)"><Inp type="number" min={0} step="0.01" value={ovFelder.zusatzPlaner} onChange={(e) => setOvFeld("zusatzPlaner", e.target.value)} /></Field>
                <Field label="Zusatz-BL (€)"><Inp type="number" min={0} step="0.01" value={ovFelder.zusatzBetriebsleiter} onChange={(e) => setOvFeld("zusatzBetriebsleiter", e.target.value)} /></Field>
              </div>
            </details>
            <details className="c15-km-box">
              <summary><Lab>Intelligence, Support &amp; Einrichtung</Lab></summary>
              <div className="c15-km-grid">
                <Field label="KI-Grundpreis (€)"><Inp type="number" min={0} step="0.01" value={ovFelder.intelligenceGrundpreis} onChange={(e) => setOvFeld("intelligenceGrundpreis", e.target.value)} /></Field>
                <Field label="KI-Umfang (Text)"><Inp value={ovFelder.intelligenceUmfang} onChange={(e) => setOvFeld("intelligenceUmfang", e.target.value)} /></Field>
                <Field label="KI-Kontingent (Einh.)"><Inp type="number" min={0} value={ovFelder.kiKontingent} onChange={(e) => setOvFeld("kiKontingent", e.target.value)} /></Field>
                <Field label="Kostenfreie KI-Einh."><Inp type="number" min={0} value={ovFelder.kostenfreieKiEinheiten} onChange={(e) => setOvFeld("kostenfreieKiEinheiten", e.target.value)} /></Field>
                <Field label="Supportpaket">
                  <Sel value={ovFelder.supportPaket} onChange={(e) => setOvFeld("supportPaket", e.target.value)}>
                    <option value="">— Standard —</option>
                    {v2027.support.filter((s) => !istPrioritySupportId(s.id) && s.aktiv === true).map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({eur(s.preis)})</option>
                    ))}
                  </Sel>
                </Field>
                <Field label="Supportpreis (€)"><Inp type="number" min={0} step="0.01" value={ovFelder.supportPreis} onChange={(e) => setOvFeld("supportPreis", e.target.value)} /></Field>
                <Field label="Einrichtungsgebühr (€)"><Inp type="number" min={0} step="0.01" value={ovFelder.einrichtungsgebuehr} onChange={(e) => setOvFeld("einrichtungsgebuehr", e.target.value)} /></Field>
                <Field label="Migrationskosten (€)"><Inp type="number" min={0} step="0.01" value={ovFelder.migrationskosten} onChange={(e) => setOvFeld("migrationskosten", e.target.value)} /></Field>
              </div>
            </details>
            <details className="c15-km-box">
              <summary><Lab>Laufzeit &amp; Gültigkeitszeitraum</Lab></summary>
              <div className="c15-km-grid">
                <Field label="Gültig ab"><Inp type="date" value={ovFelder.gueltigAb} onChange={(e) => setOvFeld("gueltigAb", e.target.value)} /></Field>
                <Field label="Gültig bis"><Inp type="date" value={ovFelder.gueltigBis} onChange={(e) => setOvFeld("gueltigBis", e.target.value)} /></Field>
                <Field label="Rabatt gültig bis"><Inp type="date" value={ovFelder.rabattGueltigBis} onChange={(e) => setOvFeld("rabattGueltigBis", e.target.value)} /></Field>
                <Field label="Zusatzrabatt gültig bis"><Inp type="date" value={ovFelder.zusatzrabattGueltigBis} onChange={(e) => setOvFeld("zusatzrabattGueltigBis", e.target.value)} /></Field>
                <Field label="Abrechnungsintervall"><Inp value={ovFelder.abrechnungsintervall} placeholder="monatlich / jährlich" onChange={(e) => setOvFeld("abrechnungsintervall", e.target.value)} /></Field>
                <Field label="Vertragslaufzeit"><Inp value={ovFelder.vertragslaufzeit} placeholder="z. B. 12 Monate" onChange={(e) => setOvFeld("vertragslaufzeit", e.target.value)} /></Field>
                <Field label="Kündigungsfrist"><Inp value={ovFelder.kuendigungsfrist} placeholder="z. B. 3 Monate" onChange={(e) => setOvFeld("kuendigungsfrist", e.target.value)} /></Field>
                <Field label="Wachstumsschutz (Tage)"><Inp type="number" min={0} value={ovFelder.wachstumsschutzTage} onChange={(e) => setOvFeld("wachstumsschutzTage", e.target.value)} /></Field>
                <Field label="Toleranz (%)"><Inp type="number" min={0} max={100} value={ovFelder.toleranzProzent} onChange={(e) => setOvFeld("toleranzProzent", e.target.value)} /></Field>
                <Field label="Testtage"><Inp type="number" min={0} value={ovFelder.testTage} onChange={(e) => setOvFeld("testTage", e.target.value)} /></Field>
              </div>
            </details>
            <div className="c15-km-zeile-rechts">
              <Btn kind="primary" disabled={!ovZielKey || !ovFelder.begruendung.trim() || !ovCode.trim()} onClick={overrideSpeichern}>Override speichern (2FA)</Btn>
            </div>
            {ovGeladen && (
              <div className="c15-km-box c15-km-box--accent" data-testid="override-bestand">
                <Lab>Aktuell gespeichertes Override</Lab>
                <div className="c15-km-meta">
                  {ovGeladen.festpreis !== undefined ? <>Festpreis: <strong>{eur(ovGeladen.festpreis)}</strong> · </> : null}
                  {ovGeladen.grundpreis !== undefined ? <>Grundpreis: <strong>{eur(ovGeladen.grundpreis)}</strong> · </> : null}
                  {ovGeladen.maxMitarbeiter !== undefined ? <>Max. MA: <strong>{zahl(ovGeladen.maxMitarbeiter)}</strong> · </> : null}
                  {ovGeladen.rabattProzent !== undefined ? <>Rabatt: <strong>{ovGeladen.rabattProzent} %</strong> · </> : null}
                  {ovGeladen.kiKontingent !== undefined ? <>KI-Kontingent: <strong>{zahl(ovGeladen.kiKontingent)}</strong> · </> : null}
                  {ovGeladen.supportPaket ? <>Support: <strong>{ovGeladen.supportPaket}</strong> · </> : null}
                  {ovGeladen.gueltigAb ? <>Gültig ab: <strong>{fDatum(ovGeladen.gueltigAb)}</strong> · </> : null}
                  {ovGeladen.gueltigBis ? <>bis: <strong>{fDatum(ovGeladen.gueltigBis)}</strong> · </> : null}
                  {ovGeladen.rabattGueltigBis ? <>Rabatt bis: <strong>{fDatum(ovGeladen.rabattGueltigBis)}</strong> · </> : null}
                  {ovGeladen.zusatzrabattGueltigBis ? <>Zusatzrabatt bis: <strong>{fDatum(ovGeladen.zusatzrabattGueltigBis)}</strong> · </> : null}
                  Begründung: <strong>{ovGeladen.begruendung || "—"}</strong>
                </div>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* 9. Wachstumsschutz (§ 11) */}
      {bereich === "wachstumsschutz" && (
        <Card>
          <CardHead right={<Pill size="sm" tone="ok">{WACHSTUMSSCHUTZ_STANDARD.tage} Tage · {WACHSTUMSSCHUTZ_STANDARD.toleranzProzent} % Toleranz</Pill>}>
            9. Wachstumsschutz &amp; Overrides (§ 11)
          </CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-grid">
              {Object.entries(TOLERANZ_GRENZEN_2027).map(([tid, g]) => (
                <div key={tid} className="c15-km-box">
                  <strong>{paketLabel(tid === "pro" ? "business" : tid)}</strong>
                  <div className="c15-km-preis">{zahl(g.regulaer)} / {zahl(g.max)} MA</div>
                  <div className="c15-km-meta">Rollierend {WACHSTUMSSCHUTZ_STANDARD.rollierendeMonate} Mon. · Hinweise Tag {WACHSTUMSSCHUTZ_STANDARD.hinweisTage.join("/")}</div>
                </div>
              ))}
            </div>
            <div className="c15-km-meta">
              Verboten: keine rückwirkenden Mitarbeitergebühren, keine automatische Umstellung, keine Sperrung, kein Datenverlust.
            </div>
            {wsDaten && Array.isArray(wsDaten.eintraege) && wsDaten.eintraege.length > 0 && (
              <div className="c15-km-table-wrap">
                <table className="c15-km-table">
                  <thead><tr><th>Mandant</th><th>Tarif</th><th className="c15-km-num">Verbraucht / Rest</th><th>Status</th></tr></thead>
                  <tbody>
                    {wsDaten.eintraege.map((e) => (
                      <tr key={`${e.raum}::${e.mandantId}`}>
                        <td>{e.name}</td>
                        <td>{e.tarif}</td>
                        <td className="c15-km-num">{zahl(e.anzeige.verbrauchtTage)} / {zahl(e.anzeige.restTage)} T. (von {zahl(e.anzeige.schutzTage)})</td>
                        <td>
                          {(() => {
                            const meta = WS_STATUS_LABELS[e.anzeige.status] || { label: e.anzeige.status, tone: "warn" };
                            return <Pill size="sm" tone={meta.tone}>{meta.label}</Pill>;
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="c15-km-box">
              <Lab>Individueller Wachstumsschutz-Override (2FA)</Lab>
              <div className="c15-km-grid">
                <Field label="Mandant">
                  <Sel value={wsZielKey} onChange={(e) => setWsZielKey(e.target.value)}>
                    <option value="">— wählen —</option>
                    {mandantenListe.map((m) => (
                      <option key={`${m.raum}::${m.id}`} value={`${m.raum}::${m.id}`}>{m.name}</option>
                    ))}
                  </Sel>
                </Field>
                <Field label="Schutzdauer (Tage)"><Inp type="number" min={0} value={wsTage} onChange={(e) => setWsTage(e.target.value)} /></Field>
                <Field label="Toleranz (%)"><Inp type="number" min={0} max={1000} value={wsToleranz} onChange={(e) => setWsToleranz(e.target.value)} /></Field>
                <Field label="Indiv. MA-Grenze"><Inp type="number" min={0} value={wsMaxMa} onChange={(e) => setWsMaxMa(e.target.value)} /></Field>
                <Field label="Verlängerung (Tage)"><Inp type="number" min={0} value={wsVerlaengerung} onChange={(e) => setWsVerlaengerung(e.target.value)} /></Field>
                <Field label="Kulanz bis"><Inp type="date" value={wsKulanzBis} onChange={(e) => setWsKulanzBis(e.target.value)} /></Field>
                <Field label="Sondervereinbarung"><Inp value={wsSondervereinbarung} maxLength={500} onChange={(e) => setWsSondervereinbarung(e.target.value)} /></Field>
                <label className="c15-km-check">
                  <input type="checkbox" checked={wsAusnahmeAktiv} onChange={(e) => setWsAusnahmeAktiv(e.target.checked)} />
                  <span>Ausnahme aktiv</span>
                </label>
                <Field label="Begründung (Pflicht)"><Inp value={wsBegruendung} maxLength={500} onChange={(e) => setWsBegruendung(e.target.value)} /></Field>
                <Field label="2FA-Code"><Inp type="text" inputMode="numeric" maxLength={8} className="c15-km-2fa" value={wsCode} onChange={(e) => setWsCode(e.target.value)} /></Field>
              </div>
              <div className="c15-km-zeile-rechts">
                <Btn kind="primary" disabled={!wsZielKey || !wsBegruendung.trim() || !wsCode.trim()} onClick={wsOverrideSpeichern}>Wachstumsschutz-Override speichern</Btn>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 10. Preisversionen (7-Zustände-Workflow § 26) */}
      {bereich === "preisversionen" && (
        <div className="c15-km-stack">
          <Card>
            <CardHead right={<Pill size="sm" tone="accent">7-Zustände-Workflow</Pill>}>
              10. Preisversionen, Auswirkungsvorschau &amp; Veröffentlichung (§ 26)
            </CardHead>
            <div className="c15-km-pad">
              <div className="c15-km-zeile">
                <div className="c15-km-stepper">
                  {(pvDaten?.zustaende || ["entwurf", "in_pruefung", "freigegeben", "geplant", "aktiv", "abgeloest", "archiviert"]).map((st) => (
                    <Pill key={st} size="sm" tone={(STATUS_LABELS[st] || {}).tone || "neutral"}>{(STATUS_LABELS[st] || {}).label || st}</Pill>
                  ))}
                </div>
                {pvDaten?.snapshot?.quelle && (
                  <Pill size="sm" tone="neutral">Snapshot: {pvDaten.snapshot.quelle}</Pill>
                )}
              </div>
              <div className="c15-km-grid">
                <Field label={bearbeiteVersionId ? "Bearbeitete Versions-ID" : "Neue Versions-ID"}>
                  <Inp value={neueVersionId} disabled={Boolean(bearbeiteVersionId)} placeholder="z. B. 2027-02-01-entwurf" onChange={(e) => setNeueVersionId(e.target.value)} />
                </Field>
                <Field label="Gültig ab"><Inp type="date" value={neueVersionAb} onChange={(e) => setNeueVersionAb(e.target.value)} /></Field>
                <Field label="Gültig bis (optional)"><Inp type="date" value={neueVersionBis} onChange={(e) => setNeueVersionBis(e.target.value)} /></Field>
                <Field label="Änderungsgrund (Pflicht)"><Inp value={neueVersionGrund} onChange={(e) => setNeueVersionGrund(e.target.value)} /></Field>
              </div>
              <details className="c15-km-box" data-testid="entwurf-editor">
                <summary><Lab>Entwurfs-Preisdaten bearbeiten ({bearbeiteVersionId ? `Bearbeitung: ${bearbeiteVersionId}` : "Neuer Entwurf"})</Lab></summary>
                <div className="c15-km-zeile-rechts">
                  <Btn size="sm" onClick={() => {
                    if (!entwurfJsonModus) {
                      setEntwurfJsonText(JSON.stringify(entwurfDaten, null, 2));
                      setEntwurfJsonModus(true);
                    } else {
                      try {
                        const geparst = JSON.parse(entwurfJsonText);
                        if (!geparst || typeof geparst !== "object" || Array.isArray(geparst)) {
                          throw new Error("Entwurfs-JSON muss ein Objekt sein.");
                        }
                        setEntwurfDaten(geparst);
                        setEntwurfJsonModus(false);
                      } catch (e) {
                        fehlerNeu(e);
                      }
                    }
                  }}>{entwurfJsonModus ? "Formularansicht" : "JSON-Modus"}</Btn>
                  {bearbeiteVersionId && (
                    <Btn size="sm" onClick={() => { setBearbeiteVersionId(null); setNeueVersionId(""); setNeueVersionGrund(""); }}>Bearbeitung abbrechen</Btn>
                  )}
                </div>
                {entwurfJsonModus ? (
                  <Field label="Entwurfs-JSON (tarife[], pakete{})">
                    <textarea
                      rows={12}
                      value={entwurfJsonText}
                      onChange={(e) => setEntwurfJsonText(e.target.value)}
                      style={{ width: "100%", fontFamily: "monospace" }}
                    />
                  </Field>
                ) : (
                  <div className="c15-km-stack">
                    <div className="c15-km-grid">
                      {(Array.isArray(entwurfDaten.tarife) ? entwurfDaten.tarife : []).map((t, idx) => (
                        <Field key={t.id || idx} label={`Tarif ${t.name || t.id} (€/Mon.)`}>
                          <Inp
                            type="number"
                            min={1}
                            step="0.01"
                            value={t.grund ?? ""}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setEntwurfDaten((prev) => ({
                                ...prev,
                                tarife: prev.tarife.map((x, i) => (i === idx ? { ...x, grund: val, grundCent: Math.round(val * 100) } : x)),
                              }));
                            }}
                          />
                        </Field>
                      ))}
                    </div>
                    <div className="c15-km-grid">
                      <Field label="Zusatz-Planer (€)">
                        <Inp type="number" min={0} step="0.01" value={entwurfDaten.zusatzPlaner ?? ""} onChange={(e) => setEntwurfDaten((prev) => ({ ...prev, zusatzPlaner: Number(e.target.value) }))} />
                      </Field>
                      <Field label="Zusatz-Standort (€)">
                        <Inp type="number" min={0} step="0.01" value={entwurfDaten.zusatzStandort ?? ""} onChange={(e) => setEntwurfDaten((prev) => ({ ...prev, zusatzStandort: Number(e.target.value) }))} />
                      </Field>
                      <Field label="Zusatz-Betriebsleiter (€)">
                        <Inp type="number" min={0} step="0.01" value={entwurfDaten.zusatzBetriebsleiter ?? ""} onChange={(e) => setEntwurfDaten((prev) => ({ ...prev, zusatzBetriebsleiter: Number(e.target.value) }))} />
                      </Field>
                      <Field label="Jahresrabatt (%)">
                        <Inp
                          type="number"
                          min={0}
                          max={100}
                          value={entwurfDaten.rabatte?.jahresvorauszahlungProzent ?? 0}
                          onChange={(e) => setEntwurfDaten((prev) => ({ ...prev, rabatte: { ...(prev.rabatte || {}), jahresvorauszahlungProzent: Number(e.target.value) } }))}
                        />
                      </Field>
                    </div>
                    <div className="c15-km-grid">
                      <Field label="Inklusiv-Anrechnung (€)">
                        <Inp
                          type="number"
                          min={0}
                          step="0.01"
                          value={entwurfDaten.inklusivAnrechnung ?? ""}
                          onChange={(e) => setzeEntwurfZahl(null, "inklusivAnrechnung", e.target.value)}
                        />
                      </Field>
                      <Field label="Pilotrabatt (%)">
                        <Inp
                          type="number"
                          min={0}
                          max={100}
                          disabled={!hatPilot}
                          value={hatPilot ? (entwurfDaten.rabatte.pilot.prozent ?? "") : ""}
                          onChange={(e) => setzePilotZahl("prozent", e.target.value)}
                        />
                      </Field>
                      <Field label="Pilotrabatt (Monate)">
                        <Inp
                          type="number"
                          min={1}
                          max={120}
                          disabled={!hatPilot}
                          value={hatPilot ? (entwurfDaten.rabatte.pilot.monate ?? "") : ""}
                          onChange={(e) => setzePilotZahl("monate", e.target.value, true)}
                        />
                      </Field>
                      <Field label="Max. Pilotkunden">
                        <Inp
                          type="number"
                          min={0}
                          disabled={!hatPilot}
                          value={hatPilot ? (entwurfDaten.rabatte.pilot.hoechstKunden ?? "") : ""}
                          onChange={(e) => setzePilotZahl("hoechstKunden", e.target.value, true)}
                        />
                      </Field>
                      <Field label="Pilot-Freitage">
                        <Inp
                          type="number"
                          min={0}
                          disabled={!hatPilot}
                          value={hatPilot ? (entwurfDaten.rabatte.pilot.kostenloseTage ?? "") : ""}
                          onChange={(e) => setzePilotZahl("kostenloseTage", e.target.value, true)}
                        />
                      </Field>
                      <Field label="Testtage regulär">
                        <Inp
                          type="number"
                          min={0}
                          value={entwurfDaten.testbetrieb?.tage ?? ""}
                          onChange={(e) => setzeEntwurfZahl("testbetrieb", "tage", e.target.value, true)}
                        />
                      </Field>
                      <Field label="Wachstumsschutz (Tage)">
                        <Inp
                          type="number"
                          min={0}
                          value={entwurfDaten.wachstumsschutz?.tage ?? ""}
                          onChange={(e) => setzeEntwurfZahl("wachstumsschutz", "tage", e.target.value, true)}
                        />
                      </Field>
                      <Field label="Wachstumsschutz-Toleranz (%)">
                        <Inp
                          type="number"
                          min={0}
                          max={100}
                          value={entwurfDaten.wachstumsschutz?.toleranzProzent ?? ""}
                          onChange={(e) => setzeEntwurfZahl("wachstumsschutz", "toleranzProzent", e.target.value)}
                        />
                      </Field>
                    </div>
                    <div className="c15-km-meta">Support-Gate Hinweis: Priority-Support bleibt im Entwurf gesperrt (<code>aktiv: false</code>, <code>buchung_aktiv: false</code>).</div>
                  </div>
                )}
              </details>
              <div className="c15-km-zeile-rechts">
                <Btn kind="primary" disabled={!neueVersionId.trim() || !neueVersionGrund.trim()} onClick={entwurfSpeichern}>
                  {bearbeiteVersionId ? "Entwurf aktualisieren" : "Neuen Entwurf anlegen"}
                </Btn>
                <Btn onClick={() => auswirkungLaden(PREISVERSION_2027)}>Auswirkung {PREISVERSION_2027} prüfen</Btn>
              </div>

              {pvDaten && Array.isArray(pvDaten.versionen) && pvDaten.versionen.length > 0 && (
                <div className="c15-km-stack">
                  {pvDaten.versionen.map((v) => {
                    const st = STATUS_LABELS[v.status] || { label: v.status, tone: "neutral" };
                    const ziele = (pvDaten.uebergaenge && pvDaten.uebergaenge[v.status]) || [];
                    return (
                      <div key={v.id} className="c15-km-box">
                        <div className="c15-km-zeile">
                          <div className="c15-km-zeile-rechts">
                            <strong style={NUM}>{v.id}</strong>
                            <Pill size="sm" tone={st.tone}>{st.label}</Pill>
                            <span className="c15-km-meta">ab {fDatum(v.gueltigAb)}</span>
                          </div>
                          <div className="c15-km-zeile-rechts">
                            <Btn size="sm" onClick={() => auswirkungLaden(v.id)}>Auswirkung</Btn>
                            <Btn size="sm" onClick={() => inEntwurfKopieren(v.daten, `${v.id}-kopie`)}>Kopieren</Btn>
                            {v.status === "entwurf" && (
                              <Btn size="sm" onClick={() => entwurfBearbeitenLaden(v)}>Bearbeiten</Btn>
                            )}
                            {ziele.filter((z) => z !== "aktiv" && z !== "geplant").map((z) => (
                              <Btn key={z} size="sm" onClick={() => statusAendern(v.id, z)}><Icon n="pfeil-rechts" size={14} /> {(STATUS_LABELS[z] || {}).label || z}</Btn>
                            ))}
                          </div>
                        </div>
                        {(v.status === "freigegeben" || v.status === "geplant") && (
                          <div className="c15-km-zeile-rechts">
                            <Inp
                              type="text"
                              inputMode="numeric"
                              maxLength={8}
                              placeholder="2FA-Code"
                              aria-label={`2FA-Code Veröffentlichung ${v.id}`}
                              className="c15-km-2fa"
                              value={publishCodes[v.id] || ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setPublishCodes((prev) => ({ ...prev, [v.id]: val }));
                              }}
                            />
                            <Btn size="sm" kind="primary" disabled={!String(publishCodes[v.id] || "").trim()} onClick={() => veroeffentlichen(v.id, v.gueltigAb)}>Veröffentlichen (2FA)</Btn>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {auswirkung && (
                <div className="c15-km-box c15-km-box--accent">
                  <div className="c15-km-zeile">
                    <strong>Auswirkungsübersicht: {auswirkung.versionId}</strong>
                    <Pill size="sm" tone="ok">{auswirkung.hinweis}</Pill>
                  </div>
                  <div className="c15-km-meta">
                    Potenziell betroffene Bestandskunden: <strong>{zahl(auswirkung.potenziellBetroffeneBestandskunden)}</strong> ·{" "}
                    Unveränderte Sonderverträge: <strong>{zahl(auswirkung.unveraenderteSondervertraege)}</strong> ·{" "}
                    Kalkuliertes MRR-Delta: <strong>{eur(auswirkung.umsatzAuswirkungMonatEuro)}</strong>
                  </div>
                  {Array.isArray(auswirkung.vergleiche) && auswirkung.vergleiche.length > 0 && (
                    <div className="c15-km-table-wrap">
                      <table className="c15-km-table">
                        <thead><tr><th>Produkt</th><th className="c15-km-num">Alt</th><th className="c15-km-num">Neu</th><th className="c15-km-num">Differenz</th></tr></thead>
                        <tbody>
                          {auswirkung.vergleiche.map((vg, idx) => (
                            <tr key={`${vg.produkt}-${idx}`}>
                              <td>{vg.produkt}</td>
                              <td className="c15-km-num">{typeof vg.alt === "number" ? eur(vg.alt) : "—"}</td>
                              <td className="c15-km-num">{typeof vg.neu === "number" ? eur(vg.neu) : "—"}</td>
                              <td className="c15-km-num">{typeof vg.diffEuro === "number" ? eur(vg.diffEuro) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {Array.isArray(auswirkung.nichtPruefbar) && auswirkung.nichtPruefbar.length > 0 && (
                    <div className="c15-km-box c15-km-box--warn">
                      <Lab>Nicht prüfbare Räume / Mandanten ({auswirkung.nichtPruefbar.length})</Lab>
                      <ul className="c15-km-list">
                        {auswirkung.nichtPruefbar.map((np, idx) => (
                          <li key={idx} className="c15-km-meta">{np.raum ? `${np.raum}${np.mandantId ? ` / ${np.mandantId}` : ""}: ` : ""}{np.grund}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* 11. Angebotskonfigurator */}
      {bereich === "angebote" && (
        <div className="c15-km-stack">
          {angeboteSlot || <Leer titel="Angebotskonfigurator" text="Über den Großkunden-Bereich eingebunden." />}
        </div>
      )}

      {/* 12. Kalkulation & Vorschau */}
      {bereich === "kalkulation" && (
        <Card>
          <CardHead>12. Kalkulation &amp; Vorschau: {kalkVergleichAlt} vs. {aktivVersionId}</CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-grid">
              <Field label="Vergleichsversion">
                <Sel value={kalkVergleichAlt} onChange={(e) => setKalkVergleichAlt(e.target.value)}>
                  {[...new Set([aktivVersionId, AKTUELLE_PREISVERSION, ...Object.keys(PREISVERSIONEN).sort().reverse()])].map((vid) => (
                    <option key={vid} value={vid}>{vid}{vid === aktivVersionId ? " (aktiv)" : ""}</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Tarif">
                <Sel value={kalkTarif} onChange={(e) => setKalkTarif(e.target.value)}>
                  {vAktiv.tarife.filter((t) => t.id !== "individual").map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Aktive Mitarbeitende"><Inp type="number" min={0} value={kalkMa} onChange={(e) => setKalkMa(Math.max(0, Math.round(Number(e.target.value) || 0)))} /></Field>
              <Field label="Standorte"><Inp type="number" min={1} value={kalkStandorte} onChange={(e) => setKalkStandorte(Math.max(1, Math.round(Number(e.target.value) || 1)))} /></Field>
              <Field label="Planer"><Inp type="number" min={0} value={kalkPlaner} onChange={(e) => setKalkPlaner(Math.max(0, Math.round(Number(e.target.value) || 0)))} /></Field>
              <Field label={`Intelligence (${aktivVersionId})`}>
                <Sel value={kalkIntel} onChange={(e) => setKalkIntel(e.target.value)}>
                  <option value="">Ohne KI</option>
                  {(Array.isArray(vAktiv.intelligence) ? vAktiv.intelligence : []).map((i) => {
                    const cr = typeof i.credits === "number" ? i.credits : (typeof i.einheiten === "number" ? i.einheiten : null);
                    return (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.abPreis ? "ab " : ""}{eur(i.preis)}{cr !== null ? ` · ${zahl(cr)} Cr.` : ""})
                      </option>
                    );
                  })}
                </Sel>
              </Field>
              <label className="c15-km-check">
                <input type="checkbox" checked={kalkJahr} onChange={(e) => setKalkJahr(e.target.checked)} />
                <span>Jahresvorauszahlung ({vAktiv.rabatte.jahresvorauszahlungProzent} %)</span>
              </label>
            </div>
            <div className="c15-km-grid-wide">
              <div className="c15-km-box">
                <Lab>Vergleich ({kalkVergleichAlt})</Lab>
                <div className="c15-km-preis">{kalkAlt ? eur(kalkAlt.gesamt) : "—"}</div>
                <div className="c15-km-meta">Tarif: {kalkAlt ? kalkAlt.tarif : "—"} · Bestandsschutz bleibt aktiv.</div>
              </div>
              <div className="c15-km-box c15-km-box--accent">
                <Lab>Aktiv ({aktivVersionId})</Lab>
                <div className="c15-km-preis">{kalkNeu ? eur(kalkNeu.gesamt) : "—"}</div>
                <div className="c15-km-meta">
                  MRR-Differenz: {kalkAlt && kalkNeu ? eur(kalkNeu.gesamt - kalkAlt.gesamt) : "—"} · Jahreswert: {kalkNeu ? eur0(kalkNeu.gesamt * 12) : "—"}
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 13. Änderungshistorie */}
      {bereich === "historie" && (
        <Card>
          <CardHead
            right={
              <Pill
                size="sm"
                tone={pvDaten?.historieOk === true ? "ok" : (pvDaten?.historieOk === false ? "danger" : "neutral")}
              >
                {pvDaten?.historieOk === true ? "Hashkette intakt" : (pvDaten?.historieOk === false ? "Prüfsumme fehlerhaft" : "Nicht geladen")}
              </Pill>
            }
          >
            13. Unveränderliche Änderungshistorie (Append-Only)
          </CardHead>
          <div className="c15-km-pad">
            <div className="c15-km-meta">
              Protokolliert ohne Klarnamen oder Geheimnisse. Zeigt Preisversions-, Override-, Preislisten- und Angebotsereignisse.
            </div>
            <div className="c15-km-table-wrap">
              <table className="c15-km-table">
                <thead><tr><th>Zeit</th><th>Quelle</th><th>Ereignis</th><th>Details</th></tr></thead>
                <tbody>
                  {((pvDaten && pvDaten.historie) || []).map((h, i) => (
                    <tr key={`pv-${i}`}>
                      <td>{fDatum(String(h.zeit || "").slice(0, 10))}</td>
                      <td>Preisverwaltung</td>
                      <td>{h.ereignis}</td>
                      <td>{h.versionId || h.mandantId || "—"}</td>
                    </tr>
                  ))}
                  {((preisliste && preisliste.versionen) || []).slice(0, 20).map((v) => (
                    <tr key={`pl-${v.id}`}>
                      <td>{fDatum(String(v.zeit || "").slice(0, 10))}</td>
                      <td>Preisliste (Alt-Vorlagen)</td>
                      <td>{v.aktion}</td>
                      <td>{v.name} ({eur(v.preis)})</td>
                    </tr>
                  ))}
                  {((angebote && angebote.items) || []).slice(0, 15).flatMap((a) => (a.verlauf || []).slice(0, 3).map((v, idx) => (
                    <tr key={`an-${a.id}-${idx}`}>
                      <td>{fDatum(String(v.zeit || "").slice(0, 10))}</td>
                      <td>Angebot {a.nummer}</td>
                      <td>{v.aktion}</td>
                      <td>{eur(v.gesamtNetto)} netto</td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      )}
    </section>
  );
}

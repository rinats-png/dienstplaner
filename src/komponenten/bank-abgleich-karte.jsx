/* Eigenständige Crystal-1.5-Komponente: Bank-/SEPA-/Abgleich-Verwaltung (W11-UI, § 5.6).
   Zeigt alle 12 § 5.6 Bereiche innerhalb von BetreiberRechnungen:
     1. Offene & bezahlte Rechnungen
     2. Vorbereitete Zahlungsläufe (nur Vorschau / gesperrt)
     3. Eingereichte & ausstehende Einzüge
     4. Erfolgreiche Zahlungseingänge
     5. Rücklastschriften (inkl. R-Code)
     6. Ungeklärte Zahlungsvorgänge + manuelle Zuordnung mit Begründung
     7. Nächste Fälligkeiten
     8. Monatliche Zahlungssummen
     9. Letzter erfolgreicher Bankdatenabruf
    10. Status der Bankanbindung (GRENKE Business / EBICS 3.0 / unbestätigt, Sperren geschlossen)
    11. Übersicht der erforderlichen Freigaben (technisch / persönlich / bankseitig)
    12. Manueller XML-Dateiimport (camt.052/053/054, pain.002) als Rückfallebene
   Keine Inline-Stile, keine Farb-Literale (src/crystal15/zahlungsstatus.css & --v4-* / --c15-*). */
import { useState, useEffect, useCallback, useRef, useId } from "react";
import { Card, CardHead, Btn, Pill, Inp, Sel, Field, Leer } from "../ui/bausteine.jsx";
import { euroFormat } from "../lib/testrechnung-html.js";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import { CODEFELD } from "../lib/eingabefelder.js";
import "../crystal15/zahlungsstatus.css";

const XML_MAX_BYTES = 512 * 1024;
const XML_FORMATE = [
  { id: "camt.052", label: "camt.052 (Tagesauszug / untertägig)" },
  { id: "camt.053", label: "camt.053 (Kontoauszug)" },
  { id: "camt.054", label: "camt.054 (Einzelmeldung)" },
  { id: "pain.002", label: "pain.002 (Statusbericht)" },
  { id: "csv", label: "CSV-Kontoauszug" },
];

const SPERREN_STANDARD = Object.freeze({
  LIVE_ZAHLUNG_FREIGEGEBEN: false,
  SEPA_AUTO_EINZUG_ERLAUBT: false,
  BUCHUNG_AKTIV: false,
  SELBSTBUCHUNG_FREIGEGEBEN: false,
});

const GRENKE_PROFIL_STANDARD = Object.freeze({
  profilId: "grenke-business-einzelunternehmen",
  bankName: "GRENKE BANK AG",
  kanal: "ebics_3_0",
  unbestaetigt: true,
  liveZulaessig: false,
  profilVollstaendig: false,
  bestaetigt: false,
  fehlendeParameter: Object.freeze([
    "hostUrl",
    "hostId",
    "customerId",
    "partnerId",
    "userId",
    "glaeubigerId",
    "ibanMaskiert",
    "bic",
  ]),
  unbestaetigteFelder: Object.freeze([]),
  anzahlUnbestaetigteFelder: 15,
  blocker: Object.freeze(["BANK_PARAMETER_UNBESTAETIGT"]),
});

const SIDECAR_BEREITSCHAFT_STANDARD = Object.freeze({
  konfiguriert: false,
  bereit: false,
  status: "nicht_konfiguriert",
  modus: "aus",
  host: null,
  istLoopback: false,
  treiberVertragOk: false,
  treiberId: null,
  tokenHinterlegt: false,
  produktivGesperrt: true,
  liveUebertragungErlaubt: false,
  unterstuetzteAbrufArten: Object.freeze(["C52", "C53", "C54", "CRZ", "HAC", "PTK"]),
  blocker: Object.freeze(["SIDECAR_URL_FEHLT"]),
  hinweis: "Kein Bank-Sidecar konfiguriert. Fail-closed deaktiviert.",
});

const FREIGABEN_STANDARD = Object.freeze({
  technisch: [
    { id: "tech-bank-adapter", bezeichnung: "Bank-/EBICS-Adapter & Parser (PR #920 / #921)", status: "offen" },
    { id: "tech-harte-sperren", bezeichnung: "Harte Zahlungssperren im Quellcode geschlossen", status: "geschlossen" },
  ],
  persoenlich: [
    { id: "pers-live-freigabe", bezeichnung: "Persönliche Betreiberfreigabe für Live-Zahlungen", status: "offen" },
    { id: "pers-auto-einzug", bezeichnung: "Persönliche Freigabe für automatischen SEPA-Einzug", status: "offen" },
    { id: "pers-recht", bezeichnung: "Rechts-/Datenschutzfreigabe & Go-Live-Abnahme", status: "offen" },
  ],
  bankseitig: [
    { id: "bank-ebics-vertrag", bezeichnung: "GRENKE Business / EBICS 3.0 Zugang (unbestätigt)", status: "unbestaetigt" },
    { id: "bank-schluessel", bezeichnung: "INI / HIA / HPB Schlüsselaustausch & Teilnehmerfreischaltung", status: "offen" },
    { id: "bank-glaeubiger", bezeichnung: "Aktive Gläubiger-ID & Lastschrift-Mandatsfreigabe", status: "offen" },
  ],
});

const STATUS_LABEL = {
  offen: "Offen",
  geschlossen: "Geschlossen",
  freigegeben: "Freigegeben",
  unbestaetigt: "Unbestätigt",
  test_bereit: "Testbereit",
  nicht_konfiguriert: "Nicht konfiguriert",
  konfig_fehler: "Konfigurationsfehler",
  gesperrt: "Gesperrt",
  deaktiviert: "Deaktiviert",
  pruefen: "Prüfen",
  vorschau_gesperrt: "Vorschau (gesperrt)",
  zugeordnet: "Zugeordnet",
  mahnstopp: "Mahnstopp",
  wiederaufnahme: "Wiederaufnahme",
  ok: "OK",
};

const STATUS_TON = {
  offen: "warn",
  geschlossen: "ok",
  freigegeben: "ok",
  unbestaetigt: "neutral",
  test_bereit: "accent",
  nicht_konfiguriert: "neutral",
  konfig_fehler: "danger",
  gesperrt: "warn",
  deaktiviert: "neutral",
  pruefen: "danger",
  vorschau_gesperrt: "neutral",
  zugeordnet: "ok",
  mahnstopp: "warn",
  wiederaufnahme: "ok",
  ok: "ok",
};

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function schalterEintragAktiv(wert) {
  if (wert === true) return true;
  if (istObjekt(wert)) {
    return wert.aktiv === true && wert.freigegeben !== false && wert.wert !== false;
  }
  return false;
}

function freigabenIstNotAus(freigabenRoh) {
  return istObjekt(freigabenRoh) && (freigabenRoh.notAus === true || freigabenRoh.integritaetOk === false);
}

function sperrenNormalisieren(sperrenRoh) {
  const basis = { ...SPERREN_STANDARD };
  if (istObjekt(sperrenRoh)) {
    const quelle = istObjekt(sperrenRoh.schalter) ? sperrenRoh.schalter : sperrenRoh;
    if (freigabenIstNotAus(sperrenRoh)) return basis;
    for (const k of Object.keys(SPERREN_STANDARD)) {
      basis[k] = schalterEintragAktiv(quelle[k]);
    }
  }
  return basis;
}

function sperrenQuellenZusammenfuehren(sperrenRoh, betreiberFreigabenRoh) {
  if (freigabenIstNotAus(sperrenRoh) || freigabenIstNotAus(betreiberFreigabenRoh)) {
    return { ...SPERREN_STANDARD };
  }
  const a = istObjekt(sperrenRoh) ? sperrenNormalisieren(sperrenRoh) : null;
  const b = istObjekt(betreiberFreigabenRoh) ? sperrenNormalisieren(betreiberFreigabenRoh) : null;
  if (a && b) {
    const ergebnis = { ...SPERREN_STANDARD };
    for (const k of Object.keys(SPERREN_STANDARD)) {
      ergebnis[k] = a[k] === true && b[k] === true;
    }
    return ergebnis;
  }
  return a || b || null;
}

function freigabenDynamisieren(freigabenBasis, sperren) {
  const basis = istObjekt(freigabenBasis) ? freigabenBasis : FREIGABEN_STANDARD;
  const irgendeineOffen = Object.keys(SPERREN_STANDARD).some((k) => sperren[k] === true);
  const aktualisiere = (liste) => (Array.isArray(liste) ? liste : []).map((punkt) => {
    if (!istObjekt(punkt)) return punkt;
    if (punkt.id === "tech-harte-sperren") {
      return { ...punkt, status: irgendeineOffen ? "pruefen" : "geschlossen" };
    }
    if (punkt.id === "pers-live-freigabe" && sperren.LIVE_ZAHLUNG_FREIGEGEBEN === true) {
      return { ...punkt, status: "freigegeben" };
    }
    if (punkt.id === "pers-auto-einzug" && sperren.SEPA_AUTO_EINZUG_ERLAUBT === true) {
      return { ...punkt, status: "freigegeben" };
    }
    return punkt;
  });
  return {
    technisch: aktualisiere(basis.technisch),
    persoenlich: aktualisiere(basis.persoenlich),
    bankseitig: Array.isArray(basis.bankseitig) ? basis.bankseitig : [],
  };
}

function standardZustand(rechnungen = []) {
  const liste = Array.isArray(rechnungen) ? rechnungen : [];
  return {
    rechnungen: {
      offen: [],
      bezahlt: [],
      ueberfaellig: [],
      ruecklastschrift: [],
      zusammenfassung: {
        anzahlGesamt: liste.length,
        anzahlOffen: 0,
        anzahlBezahlt: 0,
        anzahlUeberfaellig: 0,
        anzahlRuecklastschrift: 0,
        offenEuro: 0,
        bezahltEuro: 0,
        ueberfaelligEuro: 0,
        ruecklastschriftEuro: 0,
      },
    },
    zahlungslaeufe: [],
    einzuege: { eingereicht: [], ausstehend: [], gesamtEuro: 0 },
    zahlungseingaenge: [],
    ruecklastschriften: [],
    ungeklaerte: [],
    zuordnungsZiele: [],
    naechsteFaelligkeiten: [],
    monatlicheSummen: [],
    letzterBankabruf: null,
    importHistorie: [],
    bankanbindung: {
      bank: "GRENKE Business",
      protokoll: "EBICS 3.0",
      verifizierungsstatus: "unbestaetigt",
      modus: "aus",
      sperren: SPERREN_STANDARD,
      liveUebertragungErlaubt: false,
      parserVerfuegbar: false,
    },
    grenkeProfilStatus: GRENKE_PROFIL_STANDARD,
    sidecarBereitschaft: SIDECAR_BEREITSCHAFT_STANDARD,
    sperren: SPERREN_STANDARD,
    freigaben: FREIGABEN_STANDARD,
    maxXmlBytes: XML_MAX_BYTES,
  };
}

function tonFuer(status) {
  return STATUS_TON[status] || "neutral";
}

function labelFuer(status) {
  return STATUS_LABEL[status] || String(status || "Unbekannt");
}

function euroText(wert) {
  const n = Number(wert);
  return euroFormat(Number.isFinite(n) ? n : 0);
}

function zeitText(iso) {
  if (typeof iso !== "string" || !iso) return "";
  return iso.replace("T", " ").slice(0, 16);
}

const AUFLOESUNG_OPTIONEN = [
  { id: "zahlung_zuordnen", label: "Zahlungseingang zuordnen (nur gebuchte EUR-Gutschrift)" },
  { id: "ruecklastschrift_zuordnen", label: "Rücklastschrift zuordnen (DBIT, kein Zahlungseingang)" },
  { id: "ablehnung_bestaetigen", label: "pain.002-Ablehnung bestätigen (keine Zahlung buchen)" },
  { id: "sammel_zuordnen", label: "Sammelgutschrift manuell zuordnen (EUR-CRDT gebucht)" },
  { id: "klaeren_ohne_zahlung", label: "Klärung dokumentieren ohne Zahlungsbuchung" },
];

export function BankAbgleichKarte({
  rechnungen = [],
  standardMonat = "",
  mandanten = [],
  headers = null,
  demo = false,
  initialDaten = null,
  sperren: sperrenProp = null,
  betreiberFreigaben = null,
}) {
  const basisId = useId();
  const istDemo = demo === true || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const [daten, setDaten] = useState(() => initialDaten || standardZustand(rechnungen));
  const [serverFreigaben, setServerFreigaben] = useState(null);
  const [ladeStatus, setLadeStatus] = useState(istDemo ? "demo" : "bereit");
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const [laufMonat, setLaufMonat] = useState(standardMonat || "");
  const [zweifaktorCode, setZweifaktorCode] = useState("");

  const [xmlFormat, setXmlFormat] = useState("camt.053");
  const [xmlDateiname, setXmlDateiname] = useState("");
  const [xmlInhalt, setXmlInhalt] = useState("");
  const dateiInputRef = useRef(null);

  const [klaerVorgangId, setKlaerVorgangId] = useState("");
  const [klaerRechnungId, setKlaerRechnungId] = useState("");
  const [klaerAufloesung, setKlaerAufloesung] = useState("zahlung_zuordnen");
  const [klaerBegruendung, setKlaerBegruendung] = useState("");

  const startMandant = Array.isArray(mandanten) && mandanten[0] ? String(mandanten[0].id || "") : "";
  const [sepaMandantId, setSepaMandantId] = useState(startMandant);
  const [sepaRaum, setSepaRaum] = useState("standard");
  const [mandateListe, setMandateListe] = useState([]);
  const [pnListe, setPnListe] = useState([]);
  const [mandatForm, setMandatForm] = useState({
    mandatReferenz: "",
    vertragId: "",
    schema: "CORE",
    unterschriftsDatum: "",
    kontoinhaber: "",
    iban: "",
    nachweisReferenz: "",
  });
  const [mandatStatusForm, setMandatStatusForm] = useState({
    mandatReferenz: "",
    zielStatus: "angefragt",
    erwarteteVersion: "",
    grund: "",
    nachweisReferenz: "",
    pruefungBestaetigt: false,
  });
  const [pnForm, setPnForm] = useState({
    mandatReferenz: "",
    rechnungsNummer: "",
    betragCent: "",
    versandDatum: "",
    faelligkeitsDatum: "",
    zustellKanal: "email",
    zustellReferenz: "",
  });
  const [pnStatusForm, setPnStatusForm] = useState({
    idempotenzSchluessel: "",
    zielStatus: "zugestellt",
    zustellKanal: "email",
    zustellReferenz: "",
  });

  const headersRef = useRef(headers);
  headersRef.current = headers;
  const hatInitialDaten = initialDaten !== null && initialDaten !== undefined;

  const laden = useCallback(async () => {
    if (istDemo || hatInitialDaten) return;
    setLadeStatus("laedt");
    setFehler(null);
    try {
      const res = await fetch("/api/bank-abgleich/uebersicht", {
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Bank- und Abgleichsübersicht konnte nicht geladen werden.");
      }
      setDaten(json);
      const hatAntwortSperren = istObjekt(json.sperren) || istObjekt(json.bankanbindung?.sperren) || istObjekt(json.betreiberFreigaben);
      if (!hatAntwortSperren && sperrenProp === null && betreiberFreigaben === null) {
        try {
          const frRes = await fetch("/api/betreiber/freigaben", {
            headers: sitzungsKopf(headersRef.current),
            credentials: "same-origin",
          });
          const frJson = frRes && frRes.ok ? await frRes.json().catch(() => null) : null;
          setServerFreigaben(frJson && frJson.ok !== false ? frJson : null);
        } catch {
          setServerFreigaben(null);
        }
      } else {
        setServerFreigaben(null);
      }
      setLadeStatus("geladen");
    } catch (e) {
      setLadeStatus("fehler");
      setFehler(e.message || "Bank- und Abgleichsübersicht konnte nicht geladen werden.");
    }
  }, [istDemo, hatInitialDaten, sperrenProp, betreiberFreigaben]);

  useEffect(() => {
    if (!istDemo && !hatInitialDaten) laden();
  }, [istDemo, hatInitialDaten, laden]);

  const offeneUngeklaerte = (Array.isArray(daten.ungeklaerte) ? daten.ungeklaerte : []).filter((u) => u && u.status !== "zugeordnet");
  const ziele = Array.isArray(daten.zuordnungsZiele) ? daten.zuordnungsZiele : [];
  const propSperren = sperrenQuellenZusammenfuehren(sperrenProp, betreiberFreigaben);
  const datenSperren = sperrenQuellenZusammenfuehren(
    daten.sperren || daten.bankanbindung?.sperren,
    daten.betreiberFreigaben || serverFreigaben,
  );
  const sperren = propSperren || datenSperren || { ...SPERREN_STANDARD };
  const anbindung = daten.bankanbindung || standardZustand().bankanbindung;
  const liveUebertragungAktiv = anbindung.liveUebertragungErlaubt === true
    && sperren.LIVE_ZAHLUNG_FREIGEGEBEN === true
    && sperren.BUCHUNG_AKTIV === true;
  const grenkeProfil = daten.grenkeProfilStatus || GRENKE_PROFIL_STANDARD;
  const sidecar = daten.sidecarBereitschaft || SIDECAR_BEREITSCHAFT_STANDARD;
  const fehlendeBankParameter = Array.isArray(grenkeProfil.fehlendeParameter) ? grenkeProfil.fehlendeParameter : [];
  const sidecarAbrufArten = Array.isArray(sidecar.unterstuetzteAbrufArten) && sidecar.unterstuetzteAbrufArten.length > 0
    ? sidecar.unterstuetzteAbrufArten
    : SIDECAR_BEREITSCHAFT_STANDARD.unterstuetzteAbrufArten;
  const anzahlUnbestaetigteFelder = Number.isInteger(grenkeProfil.anzahlUnbestaetigteFelder)
    ? grenkeProfil.anzahlUnbestaetigteFelder
    : (Array.isArray(grenkeProfil.unbestaetigteFelder) ? grenkeProfil.unbestaetigteFelder.length : 0);
  const freigaben = freigabenDynamisieren(daten.freigaben || FREIGABEN_STANDARD, sperren);
  const zusammen = daten.rechnungen?.zusammenfassung || standardZustand().rechnungen.zusammenfassung;
  const einzuege = daten.einzuege || { eingereicht: [], ausstehend: [], gesamtEuro: 0 };
  const zahlungslaeufe = Array.isArray(daten.zahlungslaeufe) ? daten.zahlungslaeufe : [];
  const eingaenge = Array.isArray(daten.zahlungseingaenge) ? daten.zahlungseingaenge : [];
  const ruecklasten = Array.isArray(daten.ruecklastschriften) ? daten.ruecklastschriften : [];
  const ungeklaerte = Array.isArray(daten.ungeklaerte) ? daten.ungeklaerte : [];
  const faelligkeiten = Array.isArray(daten.naechsteFaelligkeiten) ? daten.naechsteFaelligkeiten : [];
  const monate = Array.isArray(daten.monatlicheSummen) ? daten.monatlicheSummen : [];
  const importe = Array.isArray(daten.importHistorie) ? daten.importHistorie : [];

  const vorschauLaufVorbereiten = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch("/api/bank-abgleich/lauf-vorbereiten", {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          monat: laufMonat || undefined,
          modus: "test",
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Vorschau-Lauf konnte nicht vorbereitet werden.");
      }
      setZweifaktorCode("");
      setMeldung(`Vorschau-Lauf ${json.lauf?.id || ""} erstellt (gesperrt, keine Übertragung an die Bank).`);
      await laden();
    } catch (e) {
      setFehler(e.message || "Vorschau-Lauf konnte nicht vorbereitet werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const xmlDateiAuswaehlen = async (ev) => {
    setFehler(null);
    setMeldung(null);
    const datei = ev.target.files && ev.target.files[0];
    if (!datei) {
      setXmlDateiname("");
      setXmlInhalt("");
      return;
    }
    if (datei.size > XML_MAX_BYTES) {
      setXmlDateiname("");
      setXmlInhalt("");
      setFehler("Die ausgewählte Datei überschreitet das Limit von 512 KB.");
      if (dateiInputRef.current) dateiInputRef.current.value = "";
      return;
    }
    try {
      const text = await datei.text();
      setXmlDateiname(datei.name || (xmlFormat === "csv" ? "import.csv" : "import.xml"));
      setXmlInhalt(text);
    } catch {
      setXmlDateiname("");
      setXmlInhalt("");
      if (dateiInputRef.current) dateiInputRef.current.value = "";
      setFehler("Die ausgewählte Datei konnte nicht gelesen werden.");
    }
  };

  const xmlImportieren = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    const istCsv = xmlFormat === "csv";
    if (!xmlInhalt.trim()) {
      setFehler(istCsv ? "Bitte zuerst eine CSV-Datei auswählen." : "Bitte zuerst eine XML-Datei auswählen.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const rumpf = istCsv
        ? {
          format: "csv",
          dateiname: xmlDateiname || "kontoauszug.csv",
          csv: xmlInhalt,
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }
        : {
          format: xmlFormat,
          dateiname: xmlDateiname || `${xmlFormat}.xml`,
          xml: xmlInhalt,
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        };
      const res = await fetch("/api/bank-abgleich/import", {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify(rumpf),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Dateiimport wurde abgewiesen.");
      }
      setZweifaktorCode("");
      setXmlInhalt("");
      setXmlDateiname("");
      if (dateiInputRef.current) dateiInputRef.current.value = "";
      setMeldung(istCsv ? "CSV-Import (CSV-Kontoauszug) abgeschlossen." : `XML-Import (${xmlFormat}) abgeschlossen.`);
      await laden();
    } catch (e) {
      setFehler(e.message || "Dateiimport wurde abgewiesen.");
    } finally {
      setLaeuft(false);
    }
  };

  const manuellZuordnen = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    if (!klaerVorgangId || !klaerRechnungId || klaerBegruendung.trim().length < 10) {
      setFehler("Bitte Vorgang, Rechnung und eine Begründung (mindestens 10 Zeichen) angeben.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch("/api/bank-abgleich/klaeren", {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          vorgangId: klaerVorgangId,
          rechnungId: klaerRechnungId,
          aufloesung: klaerAufloesung,
          begruendung: klaerBegruendung.trim(),
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Manuelle Zuordnung fehlgeschlagen.");
      }
      setZweifaktorCode("");
      setKlaerVorgangId("");
      setKlaerRechnungId("");
      setKlaerAufloesung("zahlung_zuordnen");
      setKlaerBegruendung("");
      setMeldung("Vorgang manuell aufgelöst und im Prüfprotokoll dokumentiert.");
      await laden();
    } catch (e) {
      setFehler(e.message || "Manuelle Zuordnung fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const sepaBestandLaden = async () => {
    if (istDemo) return;
    const mid = sepaMandantId.trim();
    if (!mid) {
      setFehler("Bitte zuerst eine Mandanten-ID für Mandate und Vorankündigungen angeben.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const qs = `?mandantId=${encodeURIComponent(mid)}&raum=${encodeURIComponent(sepaRaum.trim() || "standard")}`;
      const [mRes, pRes] = await Promise.all([
        fetch(`/api/bank-abgleich/mandate${qs}`, { headers: sitzungsKopf(headersRef.current), credentials: "same-origin" }),
        fetch(`/api/bank-abgleich/vorankuendigungen${qs}`, { headers: sitzungsKopf(headersRef.current), credentials: "same-origin" }),
      ]);
      const mJson = await mRes.json().catch(() => null);
      const pJson = await pRes.json().catch(() => null);
      if (!mRes.ok || !mJson || mJson.ok === false) {
        throw new Error((mJson && mJson.fehler) || "SEPA-Mandate konnten nicht geladen werden.");
      }
      if (!pRes.ok || !pJson || pJson.ok === false) {
        throw new Error((pJson && pJson.fehler) || "Vorankündigungen konnten nicht geladen werden.");
      }
      setMandateListe(Array.isArray(mJson.mandate) ? mJson.mandate : []);
      setPnListe(Array.isArray(pJson.preNotifications) ? pJson.preNotifications : []);
      setMeldung("Persistente SEPA-Mandate und Vorankündigungen geladen.");
    } catch (e) {
      setFehler(e.message || "SEPA-Bestand konnte nicht geladen werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const mandatErstellen = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    const mid = sepaMandantId.trim();
    if (!mid || !mandatForm.mandatReferenz.trim() || !mandatForm.kontoinhaber.trim() || !mandatForm.iban.trim()) {
      setFehler("Bitte Mandanten-ID, Mandatsreferenz, Kontoinhaber und Test-IBAN angeben.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch("/api/bank-abgleich/mandate", {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          raum: sepaRaum.trim() || "standard",
          mandantId: mid,
          vertragId: mandatForm.vertragId.trim() || undefined,
          mandatReferenz: mandatForm.mandatReferenz.trim(),
          schema: mandatForm.schema,
          unterschriftsDatum: mandatForm.unterschriftsDatum || undefined,
          kontoinhaber: mandatForm.kontoinhaber.trim(),
          iban: mandatForm.iban.trim(),
          idempotenzSchluessel: `ui-mndt-${mid}-${mandatForm.mandatReferenz.trim()}`.slice(0, 120),
          ...(mandatForm.nachweisReferenz.trim() ? {
            nachweis: {
              art: "digital_signiert",
              referenz: mandatForm.nachweisReferenz.trim(),
              datum: mandatForm.unterschriftsDatum || undefined,
            },
          } : {}),
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "SEPA-Mandat konnte nicht angelegt werden.");
      }
      setZweifaktorCode("");
      setMandatForm((f) => ({ ...f, iban: "", mandatReferenz: "", nachweisReferenz: "" }));
      setMeldung(`Mandat ${json.mandat?.mandatReferenz || ""} angelegt (${json.mandat?.status || "entwurf"}).`);
      await sepaBestandLaden();
    } catch (e) {
      setFehler(e.message || "SEPA-Mandat konnte nicht angelegt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const mandatStatusAendern = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    const mid = sepaMandantId.trim();
    if (!mid || !mandatStatusForm.mandatReferenz.trim()) {
      setFehler("Bitte Mandanten-ID und Mandatsreferenz angeben.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch("/api/bank-abgleich/mandate/status", {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          raum: sepaRaum.trim() || "standard",
          mandantId: mid,
          mandatReferenz: mandatStatusForm.mandatReferenz.trim(),
          zielStatus: mandatStatusForm.zielStatus,
          ...(mandatStatusForm.erwarteteVersion !== "" ? { erwarteteVersion: Number(mandatStatusForm.erwarteteVersion) } : {}),
          grund: mandatStatusForm.grund.trim() || undefined,
          pruefungBestaetigt: mandatStatusForm.pruefungBestaetigt === true,
          ...(mandatStatusForm.nachweisReferenz.trim() ? {
            nachweis: {
              art: mandatStatusForm.zielStatus === "widerrufen" ? "widerruf_schriftlich" : "bestaetigt",
              referenz: mandatStatusForm.nachweisReferenz.trim(),
            },
          } : {}),
          idempotenzSchluessel: `ui-mndt-st-${mid}-${mandatStatusForm.mandatReferenz.trim()}-${mandatStatusForm.zielStatus}`.slice(0, 120),
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Mandatsstatus konnte nicht geändert werden.");
      }
      setZweifaktorCode("");
      const hinweis = json.zahlungsartFallback?.hinweis ? ` (${json.zahlungsartFallback.hinweis})` : "";
      setMeldung(`Mandat ${json.mandat?.mandatReferenz || ""} auf ${json.mandat?.status || ""} gesetzt.${hinweis}`);
      await sepaBestandLaden();
    } catch (e) {
      setFehler(e.message || "Mandatsstatus konnte nicht geändert werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const vorankuendigungErstellen = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    const mid = sepaMandantId.trim();
    const betragCent = Math.trunc(Number(pnForm.betragCent) || 0);
    if (!mid || !pnForm.mandatReferenz.trim() || !pnForm.rechnungsNummer.trim() || betragCent <= 0) {
      setFehler("Bitte Mandanten-ID, Mandatsreferenz, Rechnungsnummer und Betrag (Cent) angeben.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch("/api/bank-abgleich/vorankuendigungen", {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          raum: sepaRaum.trim() || "standard",
          mandantId: mid,
          mandatReferenz: pnForm.mandatReferenz.trim(),
          rechnungsNummer: pnForm.rechnungsNummer.trim(),
          betragCent,
          versandDatum: pnForm.versandDatum,
          faelligkeitsDatum: pnForm.faelligkeitsDatum,
          idempotenzSchluessel: `ui-pn-${mid}-${pnForm.rechnungsNummer.trim()}`.slice(0, 120),
          ...(pnForm.zustellReferenz.trim() ? {
            zustellnachweis: {
              kanal: pnForm.zustellKanal,
              referenz: pnForm.zustellReferenz.trim(),
            },
          } : {}),
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Vorankündigung konnte nicht erstellt werden.");
      }
      setZweifaktorCode("");
      setPnForm((f) => ({ ...f, rechnungsNummer: "", betragCent: "", zustellReferenz: "" }));
      setMeldung(`Vorankündigung ${json.preNotification?.id || ""} erstellt.`);
      await sepaBestandLaden();
    } catch (e) {
      setFehler(e.message || "Vorankündigung konnte nicht erstellt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const vorankuendigungStatusAendern = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    const mid = sepaMandantId.trim();
    if (!mid || !pnStatusForm.idempotenzSchluessel.trim()) {
      setFehler("Bitte Mandanten-ID und Vorankündigungs-Schlüssel angeben.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch("/api/bank-abgleich/vorankuendigungen/status", {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          raum: sepaRaum.trim() || "standard",
          mandantId: mid,
          idempotenzSchluessel: pnStatusForm.idempotenzSchluessel.trim(),
          zielStatus: pnStatusForm.zielStatus,
          ...(pnStatusForm.zustellReferenz.trim() ? {
            zustellnachweis: {
              kanal: pnStatusForm.zustellKanal,
              referenz: pnStatusForm.zustellReferenz.trim(),
            },
          } : {}),
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Vorankündigungsstatus konnte nicht geändert werden.");
      }
      setZweifaktorCode("");
      setMeldung(`Vorankündigung auf ${json.preNotification?.status || ""} aktualisiert.`);
      await sepaBestandLaden();
    } catch (e) {
      setFehler(e.message || "Vorankündigungsstatus konnte nicht geändert werden.");
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <Card className="c15-bank-karte">
      <CardHead>Bank, SEPA &amp; Abgleich (gesperrt / Testmodus)</CardHead>

      <div className="c15-bank-kopf">
        <div className="c15-bank-kopf-gruppe">
          <Pill tone="neutral">{anbindung.bank || "GRENKE Business"}</Pill>
          <Pill tone="neutral">{anbindung.protokoll || "Nicht konfiguriert"}</Pill>
          <Pill tone={tonFuer(anbindung.verifizierungsstatus)}>{labelFuer(anbindung.verifizierungsstatus)}</Pill>
          <Pill tone="warn">{`Modus: ${anbindung.modus || "aus"}`}</Pill>
        </div>
        <div className="c15-bank-kopf-gruppe">
          {!istDemo && (
            <Btn size="sm" kind="quiet" disabled={laeuft || ladeStatus === "laedt"} onClick={laden}>
              Aktualisieren
            </Btn>
          )}
        </div>
      </div>

      {istDemo && (
        <p className="c15-bank-ok" role="status">
          Demo-Ansicht: Keine Live-Abfragen und keine Bankübertragung. Alle Zahlungssperren sind geschlossen.
        </p>
      )}
      {fehler && <p className="c15-bank-fehler" role="alert">{fehler}</p>}
      {meldung && <p className="c15-bank-ok" role="status" aria-live="polite">{meldung}</p>}

      {/* 10. Status der Bankanbindung & 9. Letzter erfolgreicher Bankdatenabruf */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-status`}>
        <h3 id={`${basisId}-status`} className="c15-bank-titel">
          Status der Bankanbindung &amp; letzter Bankdatenabruf
        </h3>
        <div className="c15-bank-kpis">
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Bankanbindung</span>
            <span className="c15-bank-kachel-wert">{anbindung.bank || "GRENKE Business"}</span>
            <span className="c15-bank-kachel-sub">{`${anbindung.protokoll || "Nicht konfiguriert"} · ${labelFuer(anbindung.verifizierungsstatus)}`}</span>
          </div>
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Betriebsmodus</span>
            <span className="c15-bank-kachel-wert">{anbindung.modus === "test" ? "Test" : "Aus"}</span>
            <span className="c15-bank-kachel-sub">
              {liveUebertragungAktiv ? "Live-Übertragung laut Serverstatus aktiv" : "Live-Übertragung gesperrt"}
            </span>
          </div>
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Letzter erfolgreicher Bankdatenabruf</span>
            <span className="c15-bank-kachel-wert">
              {daten.letzterBankabruf?.zeitpunkt ? zeitText(daten.letzterBankabruf.zeitpunkt) : "Noch kein Abruf"}
            </span>
            <span className="c15-bank-kachel-sub">
              {daten.letzterBankabruf?.quelle || "Keine Live-Verbindung aktiv"}
            </span>
          </div>
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">GRENKE-Bankprofil (nur lesend)</span>
            <span className="c15-bank-kachel-wert">
              {grenkeProfil.unbestaetigt !== false ? "Unbestätigt" : "Bestätigt (Live gesperrt)"}
            </span>
            <span className="c15-bank-kachel-sub">
              {`Live-Zulässigkeit: ${grenkeProfil.liveZulaessig === true ? "prüfen" : "gesperrt"} · ${fehlendeBankParameter.length} fehlende Parameter · ${anzahlUnbestaetigteFelder} unbestätigte Felder`}
            </span>
          </div>
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Bank-Sidecar-Bereitschaft</span>
            <span className="c15-bank-kachel-wert">
              {labelFuer(sidecar.status || "nicht_konfiguriert")}
            </span>
            <span className="c15-bank-kachel-sub">
              {`Modus: ${sidecar.modus || "aus"} · Produktiv: ${sidecar.produktivGesperrt !== false ? "gesperrt" : "prüfen"}${sidecar.host ? ` · Ziel: ${sidecar.host}` : " · Kein Sidecar-Endpunkt gesetzt"}`}
            </span>
          </div>
        </div>
        <div className="c15-bank-sperren" role="group" aria-label="Profil- und Sidecar-Status">
          <Pill tone={grenkeProfil.unbestaetigt !== false ? "neutral" : "accent"}>
            {`GRENKE-Profil: ${grenkeProfil.unbestaetigt !== false ? "unbestätigt" : "bestätigt"}`}
          </Pill>
          <Pill tone={grenkeProfil.liveZulaessig === true ? "danger" : "ok"}>
            {`liveZulaessig: ${grenkeProfil.liveZulaessig === true ? "true" : "false"}`}
          </Pill>
          <Pill tone={tonFuer(sidecar.status || "nicht_konfiguriert")}>
            {`Sidecar: ${labelFuer(sidecar.status || "nicht_konfiguriert")}`}
          </Pill>
          <Pill tone="neutral">
            {`Abrufarten: ${sidecarAbrufArten.join(", ")}`}
          </Pill>
        </div>
        {fehlendeBankParameter.length > 0 && (
          <p className="c15-bank-hinweis">
            {`Offene bankseitige GRENKE-Parameter: ${fehlendeBankParameter.join(", ")}. Es sind keine echten Zugangsdaten hinterlegt.`}
          </p>
        )}
        {sidecar.hinweis && (
          <p className="c15-bank-hinweis">{sidecar.hinweis}</p>
        )}
        <div className="c15-bank-sperren" role="group" aria-label="Harte Zahlungssperren">
          {Object.entries(sperren).map(([name, aktiv]) => (
            <Pill key={name} tone={aktiv ? "danger" : "ok"}>
              {`${name}: ${aktiv ? "offen" : "geschlossen"}`}
            </Pill>
          ))}
        </div>
      </section>

      {/* 1. Offene & bezahlte Rechnungen */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-rechnungen`}>
        <h3 id={`${basisId}-rechnungen`} className="c15-bank-titel">
          Offene &amp; bezahlte Posten
        </h3>
        <div className="c15-bank-kpis">
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Offen (inkl. überfällig / RL)</span>
            <span className="c15-bank-kachel-wert">{euroText(zusammen.offenEuro)}</span>
            <span className="c15-bank-kachel-sub">{`${zusammen.anzahlOffen || 0} Rechnungen`}</span>
          </div>
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Bezahlt</span>
            <span className="c15-bank-kachel-wert">{euroText(zusammen.bezahltEuro)}</span>
            <span className="c15-bank-kachel-sub">{`${zusammen.anzahlBezahlt || 0} Rechnungen`}</span>
          </div>
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Überfällig</span>
            <span className="c15-bank-kachel-wert">{euroText(zusammen.ueberfaelligEuro)}</span>
            <span className="c15-bank-kachel-sub">{`${zusammen.anzahlUeberfaellig || 0} Rechnungen`}</span>
          </div>
          <div className="c15-bank-kachel">
            <span className="c15-bank-kachel-label">Rücklastschriften</span>
            <span className="c15-bank-kachel-wert">{euroText(zusammen.ruecklastschriftEuro)}</span>
            <span className="c15-bank-kachel-sub">{`${zusammen.anzahlRuecklastschrift || 0} Vorgänge`}</span>
          </div>
        </div>
        <p className="c15-bank-hinweis">
          Quelle: lesende Zusammenfassung aus dem bestehenden Zahlungsstatus (kein paralleles Rechnungssystem).
        </p>
      </section>

      {/* Gemeinsames 2FA-Feld für Betreiber-Aktionen */}
      {!istDemo && (
        <section className="c15-bank-bereich" aria-labelledby={`${basisId}-2fa`}>
          <h3 id={`${basisId}-2fa`} className="c15-bank-titel">
            Bestätigungscode für Schreibaktionen (2FA)
          </h3>
          <div className="c15-bank-form-reihe">
            <Field label="Frischer Code aus der Authenticator-App">
              <Inp
                {...CODEFELD}
                value={zweifaktorCode}
                maxLength={16}
                placeholder="6-stelliger Code"
                onChange={(e) => setZweifaktorCode(e.target.value)}
              />
            </Field>
          </div>
          <p className="c15-bank-hinweis">
            Erforderlich für Vorschau-Lauf, manuellen XML-Import und manuelle Zuordnung.
          </p>
        </section>
      )}

      {/* 2. Vorbereitete Zahlungsläufe (nur Vorschau / gesperrt) */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-laeufe`}>
        <h3 id={`${basisId}-laeufe`} className="c15-bank-titel">
          Vorbereitete Zahlungsläufe (nur Vorschau / gesperrt)
        </h3>
        <form className="c15-bank-form" onSubmit={vorschauLaufVorbereiten}>
          <div className="c15-bank-form-reihe">
            <Field label="Vorschaumonat">
              <Inp
                type="month"
                value={laufMonat}
                onChange={(e) => setLaufMonat(e.target.value)}
              />
            </Field>
            <div className="c15-bank-aktionen">
              <Btn type="submit" size="sm" disabled={istDemo || laeuft}>
                Vorschau-Lauf vorbereiten
              </Btn>
              <Btn type="button" size="sm" kind="quiet" disabled>
                {liveUebertragungAktiv ? "Live-Übertragung aktiv (Serverstatus)" : "Live-Übertragung gesperrt"}
              </Btn>
            </div>
          </div>
        </form>
        {zahlungslaeufe.length === 0 ? (
          <Leer titel="Keine vorbereiteten Zahlungsläufe" text="Vorschau-Läufe werden lokal protokolliert und niemals automatisch an die Bank übertragen." />
        ) : (
          <div className="c15-bank-liste">
            {zahlungslaeufe.map((lauf) => (
              <div key={lauf.id} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{`${lauf.id} · Monat ${lauf.monat || "—"}`}</strong>
                  <span className="c15-bank-zeile-meta">{`${lauf.anzahl || 0} Rechnungen · ${zeitText(lauf.erstelltAm)}`}</span>
                  <Pill tone="neutral">{labelFuer(lauf.status || "vorschau_gesperrt")}</Pill>
                </div>
                <span className="c15-bank-betrag">{euroText(lauf.summeEuro)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Eingereichte & ausstehende Einzüge */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-einzuege`}>
        <h3 id={`${basisId}-einzuege`} className="c15-bank-titel">
          Eingereichte &amp; ausstehende Einzüge
        </h3>
        {(einzuege.eingereicht?.length || 0) === 0 && (einzuege.ausstehend?.length || 0) === 0 ? (
          <p className="c15-bank-hinweis">
            {`Aktuell keine eingereichten oder ausstehenden Einzüge (automatischer SEPA-Einzug ist ${sperren.SEPA_AUTO_EINZUG_ERLAUBT === true ? "freigegeben" : "gesperrt"}).`}
          </p>
        ) : (
          <div className="c15-bank-liste">
            {[...(einzuege.eingereicht || []), ...(einzuege.ausstehend || [])].map((e) => (
              <div key={e.id} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{e.referenz || e.id}</strong>
                  <span className="c15-bank-zeile-meta">{`${e.datum || "—"} · ${e.quelle || "—"}`}</span>
                  <Pill tone="neutral">{e.status || "ausstehend"}</Pill>
                </div>
                <span className="c15-bank-betrag">{euroText(e.betragEuro)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Erfolgreiche Zahlungseingänge */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-eingaenge`}>
        <h3 id={`${basisId}-eingaenge`} className="c15-bank-titel">
          Erfolgreiche Zahlungseingänge
        </h3>
        {eingaenge.length === 0 ? (
          <p className="c15-bank-hinweis">Noch keine verbuchten Zahlungseingänge vorhanden.</p>
        ) : (
          <div className="c15-bank-liste">
            {eingaenge.map((e) => (
              <div key={e.id} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{e.referenz || e.id}</strong>
                  <span className="c15-bank-zeile-meta">{`${e.datum || "—"} · Quelle: ${e.quelle || "—"}`}</span>
                </div>
                <span className="c15-bank-betrag">{euroText(e.betragEuro)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Rücklastschriften (inkl. R-Code, Gebühren & Mahnstatus) */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-rl`}>
        <h3 id={`${basisId}-rl`} className="c15-bank-titel">
          Rücklastschriften (inkl. R-Code)
        </h3>
        {ruecklasten.length === 0 ? (
          <p className="c15-bank-hinweis">Keine Rücklastschriften erfasst.</p>
        ) : (
          <div className="c15-bank-scroll" role="region" tabIndex={0} aria-label="Rücklastschriften">
            <table className="c15-bank-tabelle">
              <thead>
                <tr>
                  <th scope="col">Beleg / Vorgang</th>
                  <th scope="col">Datum</th>
                  <th scope="col">R-Code</th>
                  <th scope="col" className="c15-bank-zahl">Gebühren (Chrgs)</th>
                  <th scope="col">Mahnstatus</th>
                  <th scope="col" className="c15-bank-zahl">Betrag</th>
                </tr>
              </thead>
              <tbody>
                {ruecklasten.map((rl) => {
                  const normCode = rl.rCode || rl.grundcode || "sonstige";
                  const rohCode = rl.rohCode && rl.rohCode !== normCode ? rl.rohCode : null;
                  const gebCent = Number.isSafeInteger(rl.gebuehrenCent) && rl.gebuehrenCent >= 0
                    ? rl.gebuehrenCent
                    : (Number.isSafeInteger(rl.gebuehrCent) && rl.gebuehrCent >= 0 ? rl.gebuehrCent : 0);
                  const istMahnstopp = rl.mahnstopp === true || rl.mahnstatus === "mahnstopp";
                  const istWiederaufnahme = rl.mahnstopp === false && rl.wiederaufnahme === true;
                  return (
                    <tr key={rl.id}>
                      <td>
                        <strong>{rl.rechnungsNummer || rl.rechnungId || rl.id}</strong>
                        {rl.hinweis && <div className="c15-bank-zeile-meta">{rl.hinweis}</div>}
                      </td>
                      <td>{rl.datum || "—"}</td>
                      <td>
                        <Pill tone="danger">{`R-Code ${normCode}`}</Pill>
                        {rohCode && <div className="c15-bank-zeile-meta">{`Roh: ${rohCode}`}</div>}
                      </td>
                      <td className="c15-bank-zahl">
                        {gebCent > 0
                          ? <Pill tone="warn">{euroText(gebCent / 100)}</Pill>
                          : euroText(0)}
                      </td>
                      <td>
                        <Pill tone={istMahnstopp ? "warn" : (istWiederaufnahme ? "ok" : "neutral")}>
                          {istMahnstopp ? "Mahnstopp" : (istWiederaufnahme ? "Wiederaufnahme" : "Prüfen")}
                        </Pill>
                        {istMahnstopp && rl.mahnstoppGrund && (
                          <div className="c15-bank-zeile-meta">{rl.mahnstoppGrund}</div>
                        )}
                      </td>
                      <td className="c15-bank-zahl">{euroText(rl.betragEuro)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 6. Ungeklärte Zahlungsvorgänge + manuelle Zuordnung */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-ungeklaert`}>
        <h3 id={`${basisId}-ungeklaert`} className="c15-bank-titel">
          Ungeklärte Zahlungsvorgänge &amp; manuelle Zuordnung
        </h3>
        {ungeklaerte.length === 0 ? (
          <p className="c15-bank-hinweis">Keine ungeklärten Zahlungsvorgänge vorhanden.</p>
        ) : (
          <div className="c15-bank-liste">
            {ungeklaerte.map((v) => (
              <div key={v.id} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{v.referenz || v.id}</strong>
                  <span className="c15-bank-zeile-meta">{`${v.datum || "—"} · ${v.grund || "Ungeklärt"}`}</span>
                  <Pill tone={tonFuer(v.status)}>{labelFuer(v.status)}</Pill>
                  {v.zuordnung && (
                    <span className="c15-bank-zeile-meta">
                      {`Zugeordnet zu ${v.zuordnung.rechnungsNummer || v.zuordnung.rechnungId} · Begründung: ${v.zuordnung.begruendung}`}
                    </span>
                  )}
                </div>
                <span className="c15-bank-betrag">{euroText(v.betragEuro)}</span>
              </div>
            ))}
          </div>
        )}

        <form className="c15-bank-form" onSubmit={manuellZuordnen}>
          <div className="c15-bank-form-reihe">
            <Field label="Ungeklärter Vorgang">
              <Sel
                value={klaerVorgangId}
                onChange={(e) => {
                  const id = e.target.value;
                  setKlaerVorgangId(id);
                  const treffer = offeneUngeklaerte.find((u) => u && u.id === id);
                  if (treffer) {
                    if (treffer.art === "ruecklastschrift") setKlaerAufloesung("ruecklastschrift_zuordnen");
                    else if (treffer.art === "pain002_rjct") setKlaerAufloesung("ablehnung_bestaetigen");
                    else if (treffer.art === "sammel_unvollstaendig") setKlaerAufloesung("sammel_zuordnen");
                    else setKlaerAufloesung("zahlung_zuordnen");
                  }
                }}
                disabled={istDemo || offeneUngeklaerte.length === 0}
              >
                <option value="">Bitte wählen</option>
                {offeneUngeklaerte.map((v) => (
                  <option key={v.id} value={v.id}>{`${v.id} (${euroText(v.betragEuro)} · ${v.art || "unbekannt"})`}</option>
                ))}
              </Sel>
            </Field>
            <Field label="Auflösungsart">
              <Sel value={klaerAufloesung} onChange={(e) => setKlaerAufloesung(e.target.value)} disabled={istDemo || offeneUngeklaerte.length === 0}>
                {AUFLOESUNG_OPTIONEN.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </Sel>
            </Field>
            <Field label="Zielrechnung">
              <Sel value={klaerRechnungId} onChange={(e) => setKlaerRechnungId(e.target.value)} disabled={istDemo || ziele.length === 0}>
                <option value="">Bitte wählen</option>
                {ziele.map((z) => (
                  <option key={z.id} value={z.id}>{`${z.rechnungsNummer || z.id} (${euroText(z.bruttoEuro)})`}</option>
                ))}
              </Sel>
            </Field>
          </div>
          <Field label="Dokumentierte Begründung (mind. 10 Zeichen)">
            <textarea
              className="inp"
              rows={2}
              value={klaerBegruendung}
              maxLength={500}
              disabled={istDemo}
              placeholder="z. B. Überweisung ohne Rechnungsnummer, per Kontoauszug abgeglichen"
              onChange={(e) => setKlaerBegruendung(e.target.value)}
            />
          </Field>
          <div className="c15-bank-aktionen">
            <Btn type="submit" size="sm" disabled={istDemo || laeuft || offeneUngeklaerte.length === 0}>
              Manuell zuordnen
            </Btn>
          </div>
        </form>
      </section>

      {/* 7. Nächste Fälligkeiten */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-faellig`}>
        <h3 id={`${basisId}-faellig`} className="c15-bank-titel">
          Nächste Fälligkeiten
        </h3>
        {faelligkeiten.length === 0 ? (
          <p className="c15-bank-hinweis">Keine offenen Fälligkeiten.</p>
        ) : (
          <div className="c15-bank-liste">
            {faelligkeiten.map((f) => (
              <div key={f.rechnungId} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{f.rechnungsNummer || f.rechnungId}</strong>
                  <span className="c15-bank-zeile-meta">{`${f.mandantName || "—"} · fällig am ${f.faelligAm}`}</span>
                  <Pill tone={f.istUeberfaellig ? "danger" : "neutral"}>{f.istUeberfaellig ? "Überfällig" : "Fällig"}</Pill>
                </div>
                <span className="c15-bank-betrag">{euroText(f.bruttoEuro)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 8. Monatliche Zahlungssummen */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-monate`}>
        <h3 id={`${basisId}-monate`} className="c15-bank-titel">
          Monatliche Zahlungssummen
        </h3>
        {monate.length === 0 ? (
          <p className="c15-bank-hinweis">Noch keine monatlichen Zahlungssummen verfügbar.</p>
        ) : (
          <div className="c15-bank-scroll" role="region" tabIndex={0} aria-label="Monatliche Zahlungssummen">
            <table className="c15-bank-tabelle">
              <thead>
                <tr>
                  <th scope="col">Monat</th>
                  <th scope="col" className="c15-bank-zahl">Rechnungen</th>
                  <th scope="col" className="c15-bank-zahl">Offen</th>
                  <th scope="col" className="c15-bank-zahl">Bezahlt</th>
                  <th scope="col" className="c15-bank-zahl">Rücklastschrift</th>
                  <th scope="col" className="c15-bank-zahl">Eingänge</th>
                </tr>
              </thead>
              <tbody>
                {monate.map((m) => (
                  <tr key={m.monat}>
                    <td>{m.monat}</td>
                    <td className="c15-bank-zahl">{m.rechnungenAnzahl || 0}</td>
                    <td className="c15-bank-zahl">{euroText(m.offenEuro)}</td>
                    <td className="c15-bank-zahl">{euroText(m.bezahltEuro)}</td>
                    <td className="c15-bank-zahl">{euroText(m.ruecklastschriftEuro)}</td>
                    <td className="c15-bank-zahl">{euroText(m.eingaengeEuro)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SEPA-Mandate & Vorankündigungen (Pre-Notifications) */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-mandate`}>
        <h3 id={`${basisId}-mandate`} className="c15-bank-titel">
          SEPA-Mandate &amp; Vorankündigungen (Pre-Notifications)
        </h3>
        <p className="c15-bank-hinweis">
          Live-Zahlungen und automatischer SEPA-Einzug bleiben geschlossen (LIVE_ZAHLUNG_FREIGEGEBEN: {sperren.LIVE_ZAHLUNG_FREIGEGEBEN ? "offen" : "geschlossen"}, SEPA_AUTO_EINZUG_ERLAUBT: {sperren.SEPA_AUTO_EINZUG_ERLAUBT ? "offen" : "geschlossen"}). Solange die Sperren geschlossen sind, werden ausschließlich synthetische Test-IBANs akzeptiert und niemals Klartext-IBANs im Hauptspeicher abgelegt.
        </p>
        <div className="c15-bank-form-reihe">
          <Field label="Mandanten-ID">
            {Array.isArray(mandanten) && mandanten.length > 0 ? (
              <Sel value={sepaMandantId} onChange={(e) => setSepaMandantId(e.target.value)} disabled={istDemo}>
                <option value="">Bitte wählen</option>
                {mandanten.map((m) => (
                  <option key={m.id} value={m.id}>{m.name || m.id}</option>
                ))}
              </Sel>
            ) : (
              <Inp value={sepaMandantId} onChange={(e) => setSepaMandantId(e.target.value)} disabled={istDemo} placeholder="z. B. m-beispiel" />
            )}
          </Field>
          <Field label="Datenraum">
            <Inp value={sepaRaum} onChange={(e) => setSepaRaum(e.target.value)} disabled={istDemo} placeholder="standard" />
          </Field>
          <div className="c15-bank-aktionen">
            <Btn type="button" size="sm" kind="quiet" disabled={istDemo || laeuft} onClick={sepaBestandLaden}>
              Mandate &amp; Vorankündigungen laden
            </Btn>
          </div>
        </div>

        {mandateListe.length > 0 && (
          <div className="c15-bank-liste">
            {mandateListe.map((m) => (
              <div key={m.mandatReferenz} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{`${m.mandatReferenz} · ${m.schema || "CORE"} · v${m.version || 1}`}</strong>
                  <span className="c15-bank-zeile-meta">
                    {`${m.ibanMaskiert || "—"} · Unterschrift: ${m.unterschriftsDatum || "—"}`}
                    {m.widerrufsGrund ? ` · Widerruf: ${m.widerrufsGrund}` : ""}
                    {m.aussetzungsGrund && !m.widerrufsGrund ? ` · Ausgesetzt: ${m.aussetzungsGrund}` : ""}
                    {m.zahlungsartFallback?.hinweis ? ` · ${m.zahlungsartFallback.hinweis}` : ""}
                  </span>
                </div>
                <Pill tone={m.status === "aktiv" ? "ok" : (m.status === "widerrufen" ? "danger" : (m.status === "ausgesetzt" ? "warn" : "neutral"))}>
                  {m.status}
                </Pill>
              </div>
            ))}
          </div>
        )}

        <form className="c15-bank-form" onSubmit={mandatErstellen}>
          <div className="c15-bank-form-reihe">
            <Field label="Neue Mandatsreferenz">
              <Inp value={mandatForm.mandatReferenz} onChange={(e) => setMandatForm({ ...mandatForm, mandatReferenz: e.target.value })} disabled={istDemo} placeholder="CENTRIC-2027-001" />
            </Field>
            <Field label="Vertrags-ID (optional)">
              <Inp value={mandatForm.vertragId} onChange={(e) => setMandatForm({ ...mandatForm, vertragId: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Schema">
              <Sel value={mandatForm.schema} onChange={(e) => setMandatForm({ ...mandatForm, schema: e.target.value })} disabled={istDemo}>
                <option value="CORE">CORE</option>
                <option value="B2B">B2B</option>
              </Sel>
            </Field>
            <Field label="Unterschriftsdatum">
              <Inp type="date" value={mandatForm.unterschriftsDatum} onChange={(e) => setMandatForm({ ...mandatForm, unterschriftsDatum: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Kontoinhaber">
              <Inp value={mandatForm.kontoinhaber} onChange={(e) => setMandatForm({ ...mandatForm, kontoinhaber: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Synthetische Test-IBAN">
              <Inp value={mandatForm.iban} onChange={(e) => setMandatForm({ ...mandatForm, iban: e.target.value })} disabled={istDemo} placeholder="Nur Test-IBAN solange Live gesperrt" />
            </Field>
            <Field label="Nachweis-Referenz">
              <Inp value={mandatForm.nachweisReferenz} onChange={(e) => setMandatForm({ ...mandatForm, nachweisReferenz: e.target.value })} disabled={istDemo} />
            </Field>
          </div>
          <div className="c15-bank-aktionen">
            <Btn type="submit" size="sm" disabled={istDemo || laeuft}>Mandat anlegen (Entwurf)</Btn>
          </div>
        </form>

        <form className="c15-bank-form" onSubmit={mandatStatusAendern}>
          <div className="c15-bank-form-reihe">
            <Field label="Mandatsreferenz (Statuswechsel)">
              <Inp value={mandatStatusForm.mandatReferenz} onChange={(e) => setMandatStatusForm({ ...mandatStatusForm, mandatReferenz: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Zielstatus">
              <Sel value={mandatStatusForm.zielStatus} onChange={(e) => setMandatStatusForm({ ...mandatStatusForm, zielStatus: e.target.value })} disabled={istDemo}>
                <option value="angefragt">angefragt</option>
                <option value="aktiv">aktiv</option>
                <option value="ausgesetzt">ausgesetzt</option>
                <option value="widerrufen">widerrufen</option>
              </Sel>
            </Field>
            <Field label="Erwartete Version">
              <Inp type="number" min="1" step="1" value={mandatStatusForm.erwarteteVersion} onChange={(e) => setMandatStatusForm({ ...mandatStatusForm, erwarteteVersion: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Nachweis-Referenz">
              <Inp value={mandatStatusForm.nachweisReferenz} onChange={(e) => setMandatStatusForm({ ...mandatStatusForm, nachweisReferenz: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Begründung">
              <Inp value={mandatStatusForm.grund} onChange={(e) => setMandatStatusForm({ ...mandatStatusForm, grund: e.target.value })} disabled={istDemo} />
            </Field>
          </div>
          <label className="c15-zahl-check">
            <input type="checkbox" checked={mandatStatusForm.pruefungBestaetigt === true} onChange={(e) => setMandatStatusForm({ ...mandatStatusForm, pruefungBestaetigt: e.target.checked })} disabled={istDemo} />
            Mandatsprüfung ausdrücklich bestätigt (für Status aktiv erforderlich)
          </label>
          <div className="c15-bank-aktionen">
            <Btn type="submit" size="sm" disabled={istDemo || laeuft}>Mandatsstatus wechseln</Btn>
          </div>
        </form>

        {pnListe.length > 0 && (
          <div className="c15-bank-liste">
            {pnListe.map((pn) => (
              <div key={pn.id} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{`${pn.rechnungsNummer} · ${pn.mandatReferenz} · ${pn.idempotenzSchluessel}`}</strong>
                  <span className="c15-bank-zeile-meta">
                    {`Versand: ${pn.versandDatum || "—"} · Fällig: ${pn.faelligkeitsDatum || "—"} · Vorlauf: ${pn.vorlaufTage ?? "—"} Tage`}
                    {pn.zustellnachweis?.referenz ? ` · Nachweis: ${pn.zustellnachweis.referenz}` : ""}
                  </span>
                </div>
                <div className="c15-bank-kopf-gruppe">
                  <span className="c15-bank-betrag">{euroText((pn.betragCent || 0) / 100)}</span>
                  <Pill tone={pn.status === "zugestellt" ? "ok" : (pn.status === "unklar" || pn.status === "fehlgeschlagen" ? "danger" : "neutral")}>
                    {pn.status}
                  </Pill>
                </div>
              </div>
            ))}
          </div>
        )}

        <form className="c15-bank-form" onSubmit={vorankuendigungErstellen}>
          <div className="c15-bank-form-reihe">
            <Field label="Mandatsreferenz (Vorankündigung)">
              <Inp value={pnForm.mandatReferenz} onChange={(e) => setPnForm({ ...pnForm, mandatReferenz: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Rechnungsnummer">
              <Inp value={pnForm.rechnungsNummer} onChange={(e) => setPnForm({ ...pnForm, rechnungsNummer: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Betrag (Cent)">
              <Inp type="number" min="1" step="1" value={pnForm.betragCent} onChange={(e) => setPnForm({ ...pnForm, betragCent: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Versanddatum">
              <Inp type="date" value={pnForm.versandDatum} onChange={(e) => setPnForm({ ...pnForm, versandDatum: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Fälligkeitsdatum">
              <Inp type="date" value={pnForm.faelligkeitsDatum} onChange={(e) => setPnForm({ ...pnForm, faelligkeitsDatum: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Zustellkanal">
              <Sel value={pnForm.zustellKanal} onChange={(e) => setPnForm({ ...pnForm, zustellKanal: e.target.value })} disabled={istDemo}>
                <option value="email">email</option>
                <option value="post">post</option>
                <option value="portal">portal</option>
                <option value="test">test</option>
              </Sel>
            </Field>
            <Field label="Zustellnachweis-Ref.">
              <Inp value={pnForm.zustellReferenz} onChange={(e) => setPnForm({ ...pnForm, zustellReferenz: e.target.value })} disabled={istDemo} />
            </Field>
          </div>
          <div className="c15-bank-aktionen">
            <Btn type="submit" size="sm" disabled={istDemo || laeuft}>Vorankündigung anlegen</Btn>
          </div>
        </form>

        <form className="c15-bank-form" onSubmit={vorankuendigungStatusAendern}>
          <div className="c15-bank-form-reihe">
            <Field label="Vorankündigungs-Schlüssel (idempotenzSchluessel)">
              <Inp value={pnStatusForm.idempotenzSchluessel} onChange={(e) => setPnStatusForm({ ...pnStatusForm, idempotenzSchluessel: e.target.value })} disabled={istDemo} />
            </Field>
            <Field label="Zustellstatus (inkl. Abstimmung von unklar)">
              <Sel value={pnStatusForm.zielStatus} onChange={(e) => setPnStatusForm({ ...pnStatusForm, zielStatus: e.target.value })} disabled={istDemo}>
                <option value="versendet">versendet</option>
                <option value="zugestellt">zugestellt</option>
                <option value="fehlgeschlagen">fehlgeschlagen</option>
                <option value="unklar">unklar</option>
                <option value="storniert">storniert</option>
              </Sel>
            </Field>
            <Field label="Zustellkanal">
              <Sel value={pnStatusForm.zustellKanal} onChange={(e) => setPnStatusForm({ ...pnStatusForm, zustellKanal: e.target.value })} disabled={istDemo}>
                <option value="email">email</option>
                <option value="post">post</option>
                <option value="portal">portal</option>
                <option value="test">test</option>
              </Sel>
            </Field>
            <Field label="Zustellnachweis-Ref.">
              <Inp value={pnStatusForm.zustellReferenz} onChange={(e) => setPnStatusForm({ ...pnStatusForm, zustellReferenz: e.target.value })} disabled={istDemo} />
            </Field>
          </div>
          <div className="c15-bank-aktionen">
            <Btn type="submit" size="sm" disabled={istDemo || laeuft}>Vorankündigungsstatus aktualisieren</Btn>
          </div>
        </form>
      </section>

      {/* 11. Übersicht der erforderlichen Freigaben */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-freigaben`}>
        <h3 id={`${basisId}-freigaben`} className="c15-bank-titel">
          Erforderliche Freigaben (technisch / persönlich / bankseitig)
        </h3>
        <div className="c15-bank-freigaben">
          {[
            { schluessel: "technisch", titel: "Technisch" },
            { schluessel: "persoenlich", titel: "Persönlich" },
            { schluessel: "bankseitig", titel: "Bankseitig" },
          ].map(({ schluessel, titel }) => (
            <div key={schluessel} className="c15-bank-freigabe-spalte">
              <strong>{titel}</strong>
              {(Array.isArray(freigaben[schluessel]) ? freigaben[schluessel] : []).map((punkt) => (
                <div key={punkt.id} className="c15-bank-zeile-info">
                  <span className="c15-bank-zeile-meta">{punkt.bezeichnung}</span>
                  <Pill tone={tonFuer(punkt.status)}>{labelFuer(punkt.status)}</Pill>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* 12. Manueller XML-Dateiimport (camt.052/053/054, pain.002) & CSV-Kontoauszug */}
      <section className="c15-bank-bereich" aria-labelledby={`${basisId}-import`}>
        <h3 id={`${basisId}-import`} className="c15-bank-titel">
          Manueller XML-Dateiimport (camt.052/053/054, pain.002) &amp; CSV-Kontoauszug
        </h3>
        <p className="c15-bank-hinweis">
          Rückfallebene ohne automatischen Bankabruf (max. 512 KB, inkl. CSV-Kontoauszug).
          {anbindung.parserVerfuegbar
            ? " Parser aktiv."
            : " Parser in diesem Stand noch nicht eingebunden (fail-closed)."}
        </p>
        <form className="c15-bank-form" onSubmit={xmlImportieren}>
          <div className="c15-bank-form-reihe">
            <Field label="Dateiformat">
              <Sel value={xmlFormat} onChange={(e) => setXmlFormat(e.target.value)} disabled={istDemo}>
                {XML_FORMATE.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </Sel>
            </Field>
            <Field label={xmlFormat === "csv" ? "CSV-Datei auswählen (.csv, max. 512 KB)" : "XML-Datei auswählen (.xml, max. 512 KB)"}>
              <input
                ref={dateiInputRef}
                type="file"
                accept=".xml,.csv,application/xml,text/xml,text/csv"
                className="c15-bank-datei"
                disabled={istDemo}
                onChange={xmlDateiAuswaehlen}
              />
            </Field>
          </div>
          <div className="c15-bank-aktionen">
            <Btn type="submit" size="sm" disabled={istDemo || laeuft || !xmlInhalt.trim()}>
              {xmlFormat === "csv" ? "CSV prüfen & importieren" : "XML prüfen & importieren"}
            </Btn>
            {xmlDateiname && <Pill tone="neutral">{xmlDateiname}</Pill>}
          </div>
        </form>
        {importe.length > 0 && (
          <div className="c15-bank-liste">
            {importe.map((imp) => (
              <div key={imp.id} className="c15-bank-zeile">
                <div className="c15-bank-zeile-info">
                  <strong>{`${imp.format} · ${imp.dateiname}`}</strong>
                  <span className="c15-bank-zeile-meta">
                    {`${zeitText(imp.importiertAm)} · ${imp.buchungenAnzahl || 0} Eingänge · ${imp.ungeklaertAnzahl || 0} ungeklärt`}
                  </span>
                </div>
                <Pill tone="ok">{labelFuer(imp.ergebnis || "ok")}</Pill>
              </div>
            ))}
          </div>
        )}
      </section>
    </Card>
  );
}

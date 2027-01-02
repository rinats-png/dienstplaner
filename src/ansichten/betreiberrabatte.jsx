/* Crystal 1.5 Betreiberansicht: Individuelle Rabattverwaltung & Aktionen (W62-RABATTE-AKTIONEN).
   Keine Inline-Stile, keine Farb-Literale (alle Farben über src/crystal15/rabatte.css & --v4-* / --c15-*). */
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import * as SP from "../speicher.js";
import { H1, Btn, Card, CardHead, Leer, Pill, Inp, Sel, Field } from "../ui/bausteine.jsx";
import { eur } from "../lib/format.js";
import { vorschauRumpfFuer } from "../lib/vorschau-rumpf.js";
import {
  AKTUELLE_PREISVERSION,
  PILOT_FREITAGE,
  datumGueltig,
  pilotVertragsbeginn,
  pilotrabattZulaessig,
  preisversion,
  preisversionFuer,
  preisversionImMonat,
  testphaseZustand,
} from "../../server/lib/preise.mjs";
import { pilotAktiv, pilotModusVon } from "../../server/lib/paketstand.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { fDatum } from "../lib/datum.js";
import { PAKET_ANZEIGENAMEN } from "../../server/lib/tarifempfehlung.mjs";
import {
  vorschauPostenFuerMandant,
  basisKonditionenFuerMandant,
  abgeschlosseneMonateFuerMandant,
} from "../../server/lib/rabatt-abrechnung.mjs";
import { betreiberMandantenAuswahl } from "../lib/eigene-datenraeume.js";
import { CODEFELD } from "../lib/eingabefelder.js";
import "../crystal15/rabatte.css";

function faktorFehlerText(e, fallback) {
  const status = e && e.status;
  const msg = e && typeof e.message === "string" ? e.message.trim() : "";
  if (msg && msg !== "Das hat nicht geklappt.") return msg;
  if (status === 401) return "Einmalcode ungültig, abgelaufen oder Anmeldung nicht mehr frisch (401). Bitte aktuellen Code aus der App prüfen oder neu anmelden.";
  if (status === 403) return "Aktion nicht erlaubt (403). Bitte Betreiberrolle und eingerichteten zweiten Faktor prüfen.";
  return msg || fallback;
}

const ART_LABEL = {
  prozentnachlass: "Prozentnachlass",
  freimonate: "Freimonate",
  aktionspaket: "Aktionspaket",
  kiGuthaben: "KI-Guthaben",
  erweiterung: "Zeitliche Erweiterung",
};

const BEREICH_LABEL = {
  grundtarif: "Grundtarif",
  gesamt: "Gesamt (rabattfähig)",
  paket: "Branchenpakete",
};

const PAKET_LABEL = {
  sicherheit: "Sicherheit",
  pflege: "Pflege",
  klinik: "Klinik",
  industrie: "Industrie",
  ambulante_pflege: "Ambulante Pflege",
  logistik: "Logistik",
  werk_objektschutz: "Werk- & Objektschutz",
  komplexe_wechselschicht: "Komplexe Wechselschicht",
};

const STUFE_TON = (stufe) => (stufe <= 0 ? "danger" : stufe <= 1 ? "danger" : stufe <= 7 ? "warn" : "accent");
const STUFE_TEXT = (stufe) => (stufe <= 0 ? "abgelaufen" : `noch ${stufe} Tag${stufe === 1 ? "" : "e"}`);

export function aktuellerMonat(jetzt) {
  return betriebstag(jetzt).slice(0, 7);
}

const istPilotObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/* Einheitliche 60-Tage-Pilotstatus- und Vertragsverknüpfungs-Ableitung (ID 63, fail-closed, ohne personenbezogene Daten). */
export function pilotStatusInfo(m, stichtag = betriebstag()) {
  const obj = istPilotObjekt(m) ? m : null;
  if (!obj) {
    return {
      hatBezug: false,
      zustand: "keiner",
      label: "Kein Pilotbetrieb",
      tone: undefined,
      detail: "Kein Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft.",
      verknuepfung: "noch nicht mit Vertrag verknüpft",
      seit: null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }
  const pg = istPilotObjekt(obj.preisgestaltung) ? obj.preisgestaltung : {};
  const pilotRoh = istPilotObjekt(pg.pilot) ? pg.pilot : null;
  const aktiv = pilotAktiv(obj);
  const hist = Array.isArray(pg.pilotHistorie)
    ? pg.pilotHistorie.filter((h) => istPilotObjekt(h) && datumGueltig(h.seit))
    : [];
  const letzterHist = hist.length
    ? [...hist].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1)
    : null;
  const prRoh = istPilotObjekt(pg.pilotrabatt) ? pg.pilotrabatt : null;
  const versionId = preisversionFuer(obj);
  const version = preisversion(versionId);
  const prGueltig = !!(prRoh && datumGueltig(prRoh.seit) && pilotrabattZulaessig(prRoh.nummer, version));
  const prNummer = prRoh && Number.isInteger(prRoh.nummer) && prRoh.nummer >= 1 ? prRoh.nummer : null;
  const modus = aktiv ? pilotModusVon(obj) : null;
  const modusText = modus === "fuehrend" ? " · führend" : modus === "parallelbetrieb" ? " · Parallelbetrieb" : "";

  const seit = aktiv ? pg.pilot.seit : (letzterHist ? letzterHist.seit : null);
  const bis = !aktiv && letzterHist && datumGueltig(letzterHist.bis) ? letzterHist.bis : null;
  const vertragsbeginn = seit ? pilotVertragsbeginn(versionId, seit) : null;
  const bezugstag = typeof stichtag === "string" && datumGueltig(stichtag) ? stichtag : betriebstag();

  const verknuepfung = (() => {
    if (prGueltig) {
      if (vertragsbeginn && prRoh.seit === vertragsbeginn) {
        return `Verknüpft mit Pilotvertrag #${prRoh.nummer} (ab ${fDatum(prRoh.seit)})`;
      }
      if (vertragsbeginn) {
        return `Pilotvertrag #${prRoh.nummer} ab ${fDatum(prRoh.seit)} (weicht von ${fDatum(vertragsbeginn)} ab)`;
      }
      return `Pilotrabatt #${prRoh.nummer} ab ${fDatum(prRoh.seit)}`;
    }
    if (prRoh) {
      return prNummer !== null
        ? `Pilotrabatt-Verknüpfung #${prNummer} unvollständig — noch nicht gültig mit Vertrag verknüpft`
        : "Pilotrabatt-Verknüpfung unvollständig — noch nicht gültig mit Vertrag verknüpft";
    }
    return "noch nicht mit Vertrag verknüpft";
  })();

  if (aktiv && seit) {
    if (!vertragsbeginn) {
      return {
        hatBezug: true,
        zustand: "aktiv_ohne_60",
        label: `Pilotbetrieb aktiv${modusText}`,
        tone: "accent",
        detail: `Pilotstart ${fDatum(seit)} · Preisversion ${versionId} ohne 60-Tage-Frist hinterlegt · ${verknuepfung}.`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn: null,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: null,
        tagNr: null,
        modus,
      };
    }
    const z = testphaseZustand({ istPilot: true, startDatum: seit, stichtag: bezugstag });
    if (z.tagNr === 0) {
      return {
        hatBezug: true,
        zustand: "geplant",
        label: `Pilot geplant${modusText}`,
        tone: "accent",
        detail: `60-Tage-Pilotphase startet am ${fDatum(seit)} · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung} (keine automatische Umwandlung).`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: null,
        tagNr: 0,
        modus,
      };
    }
    if (z.aktiv) {
      const restLabel = z.restTage === 0
        ? `letzter Tag (${z.tagNr}/${PILOT_FREITAGE})`
        : `noch ${z.restTage} Tag${z.restTage === 1 ? "" : "e"} (${z.tagNr}/${PILOT_FREITAGE})`;
      return {
        hatBezug: true,
        zustand: "aktiv",
        label: `Pilot · ${restLabel}`,
        tone: z.restTage <= 7 ? "warn" : "accent",
        detail: `Seit ${fDatum(seit)}${modusText} · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung} (keine automatische Umwandlung).`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: z.restTage,
        tagNr: z.tagNr,
        modus,
      };
    }
    if (z.abgelaufen) {
      return {
        hatBezug: true,
        zustand: "abgelaufen",
        label: "Pilot · 60 Tage abgelaufen",
        tone: "warn",
        detail: `Seit ${fDatum(seit)}${modusText} · 60-Tage-Frist beendet · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung} (keine automatische Umwandlung).`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: 0,
        tagNr: z.tagNr,
        modus,
      };
    }
    return {
      hatBezug: true,
      zustand: "aktiv_ohne_60",
      label: `Pilotbetrieb aktiv${modusText}`,
      tone: "accent",
      detail: `Pilotstart ${fDatum(seit)} · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung}.`,
      verknuepfung,
      seit,
      bis: null,
      vertragsbeginn,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus,
    };
  }

  if (letzterHist && seit) {
    const vbTeil = vertragsbeginn
      ? ` · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)}`
      : ` · Preisversion ${versionId} ohne 60-Tage-Frist`;
    return {
      hatBezug: true,
      zustand: "beendet",
      label: "Pilotphase beendet",
      tone: "neutral",
      detail: `Pilotzeitraum ${fDatum(seit)}${bis ? ` bis ${fDatum(bis)}` : ""}${vbTeil} · ${verknuepfung}.`,
      verknuepfung,
      seit,
      bis,
      vertragsbeginn,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  if (pilotRoh) {
    return {
      hatBezug: true,
      zustand: "unvollstaendig",
      label: "Pilotstart unvollständig",
      tone: "warn",
      detail: `Eintrag im Pilotfeld unvollständig (Startdatum/Grund erforderlich) · ${verknuepfung}.`,
      verknuepfung,
      seit: datumGueltig(pilotRoh.seit) ? pilotRoh.seit : null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  if (prRoh) {
    return {
      hatBezug: true,
      zustand: "nur_rabatt",
      label: prGueltig ? `Pilotrabatt #${prRoh.nummer}` : "Pilotrabatt unvollständig",
      tone: prGueltig ? "accent" : "warn",
      detail: `Kein 60-Tage-Pilotstart hinterlegt · ${verknuepfung}.`,
      verknuepfung,
      seit: null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  return {
    hatBezug: obj.status === "test",
    zustand: "keiner",
    label: obj.status === "test" ? "Noch nicht mit Vertrag verknüpft" : "Kein Pilotbetrieb",
    tone: undefined,
    detail: obj.status === "test"
      ? "Kein 60-Tage-Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft."
      : "Kein Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft.",
    verknuepfung: "noch nicht mit Vertrag verknüpft",
    seit: null,
    bis: null,
    vertragsbeginn: null,
    pilotNummer: null,
    restTage: null,
    tagNr: null,
    modus: null,
  };
}

function konditionKurzbeschreibung(k) {
  if (k.art === "prozentnachlass") {
    const modusText = k.individuell === true && k.kombinationsModus === "ersetzen"
      ? " · Einzelvereinbarung (ersetzt Standard)"
      : (k.individuell === true && k.kombinationsModus === "zusaetzlich"
        ? " · Einzelvereinbarung (zusätzlich / Kaskade)"
        : " · Standard (höchster gilt)");
    return `${k.prozent} % auf ${BEREICH_LABEL[k.anwendungsbereich] || k.anwendungsbereich}${modusText}`;
  }
  if (k.art === "freimonate") {
    const varianteText = k.freimonateVariante === "laufzeitverlaengerung" ? "Laufzeitverlängerung" : "Preisreduzierung";
    return `${k.anzahlMonate} Monat${k.anzahlMonate === 1 ? "" : "e"} ab ${k.startMonat} (${varianteText}, verbleibend: ${k.verbleibend ?? k.anzahlMonate})`;
  }
  if (k.art === "aktionspaket") {
    const label = Object.hasOwn(PAKET_ANZEIGENAMEN, k.paketId) ? PAKET_ANZEIGENAMEN[k.paketId] : k.paketId;
    return `Paket ${label} kostenlos (verdrängt keinen Inklusivplatz)`;
  }
  if (k.art === "kiGuthaben") {
    const rest = k.verbleibend ?? Math.max(0, (k.kontingent || 0) - (k.verbraucht || 0));
    return `${rest} von ${k.kontingent} Einheiten frei (verbraucht: ${k.verbraucht || 0})`;
  }
  if (k.art === "erweiterung") {
    const teile = [];
    if (k.zusatzPlaner > 0) teile.push(`+${k.zusatzPlaner} Planer`);
    if (k.zusatzStandorte > 0) teile.push(`+${k.zusatzStandorte} Standort${k.zusatzStandorte === 1 ? "" : "e"}`);
    return teile.join(", ") || "Zusatzkontingent";
  }
  return k.art;
}

export function beispielPostenFuerMandant(db, mandant, monat) {
  const vollstaendig = !!(mandant && Array.isArray(mandant.personen) && db);
  if (vollstaendig) {
    const rumpf = vorschauRumpfFuer(db, mandant, monat);
    return {
      preisversion: rumpf.preisversion || AKTUELLE_PREISVERSION,
      posten: rumpf.posten,
      basisKonditionen: rumpf.basisKonditionen,
      abgeschlosseneMonate: rumpf.abgeschlosseneMonate,
    };
  }
  const hatVersion = mandant && typeof mandant === "object"
    && (Boolean(mandant.preisversion)
      || (Array.isArray(mandant.preisversionZustimmungen) && mandant.preisversionZustimmungen.length > 0));
  const versionId = hatVersion && /^\d{4}-(0[1-9]|1[0-2])$/.test(monat)
    ? preisversionImMonat(mandant, monat)
    : AKTUELLE_PREISVERSION;
  return {
    preisversion: versionId,
    posten: vorschauPostenFuerMandant(mandant, monat, null),
    basisKonditionen: basisKonditionenFuerMandant(mandant, monat, null),
    abgeschlosseneMonate: abgeschlosseneMonateFuerMandant(db && db.rechnungen, mandant && mandant.id),
  };
}

export function BetreiberRabatte({ db }) {
  const mandantenListe = useMemo(() => betreiberMandantenAuswahl(db), [db]);

  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [filterMandant, setFilterMandant] = useState("");
  const [vorschau, setVorschau] = useState(null);
  const [vorschauMonat, setVorschauMonat] = useState(aktuellerMonat);
  const [codeAnlegen, setCodeAnlegen] = useState("");
  const [codeAblauf, setCodeAblauf] = useState("");
  const [offeneAktion, setOffeneAktion] = useState(null);
  const [aktionForm, setAktionForm] = useState({ begruendung: "", gueltigBis: "", prozent: "", kombinationsModus: "standard", freimonateVariante: "preisreduzierung", nachbuchen: "", einheiten: "1" });
  const [codeAktion, setCodeAktion] = useState("");
  const sperreRef = useRef(false);

  const [form, setForm] = useState({
    mandantId: mandantenListe[0] ? mandantenListe[0].id : "",
    art: "prozentnachlass",
    prozent: "15",
    anwendungsbereich: "grundtarif",
    individuell: false,
    kombinationsModus: "standard",
    freimonateVariante: "preisreduzierung",
    anzahlMonate: "3",
    startMonat: aktuellerMonat(),
    paketId: "sicherheit",
    kontingent: "1000",
    zusatzPlaner: "2",
    zusatzStandorte: "0",
    gueltigAb: "",
    gueltigBis: "",
    begruendung: "",
  });

  useEffect(() => {
    if (!form.mandantId && mandantenListe[0]) {
      setForm((f) => ({ ...f, mandantId: mandantenListe[0].id }));
    }
  }, [mandantenListe, form.mandantId]);

  const laden = useCallback(async () => {
    setFehler(null);
    try {
      const res = await SP.rabatteLesen(filterMandant || undefined);
      setDaten(res && typeof res === "object" ? res : null);
    } catch (e) {
      setFehler(e?.message || "Rabatte konnten nicht geladen werden.");
    }
  }, [filterMandant]);

  useEffect(() => { laden(); }, [laden]);

  const alleMandanten = useMemo(() => {
    const map = new Map();
    for (const m of mandantenListe) map.set(m.id, m);
    const konditionen = Array.isArray(daten?.konditionen) ? daten.konditionen.filter((k) => k && typeof k === "object") : [];
    for (const k of konditionen) {
      if (!map.has(k.mandantId)) map.set(k.mandantId, { id: k.mandantId, name: k.mandantName || k.mandantId, tarif: "pro", preisversion: AKTUELLE_PREISVERSION });
    }
    return [...map.values()];
  }, [mandantenListe, daten]);

  const aktMandant = alleMandanten.find((m) => m.id === (filterMandant || form.mandantId)) || null;

  const meldungTimerRef = useRef(null);
  useEffect(() => () => { if (meldungTimerRef.current) clearTimeout(meldungTimerRef.current); }, []);
  const zeigeMeldung = (text) => {
    setMeldung(text);
    if (meldungTimerRef.current) clearTimeout(meldungTimerRef.current);
    meldungTimerRef.current = setTimeout(() => { meldungTimerRef.current = null; setMeldung(null); }, 4000);
  };

  const aktionSchliessen = () => {
    setOffeneAktion(null);
    setCodeAktion("");
    setAktionForm({ begruendung: "", gueltigBis: "", prozent: "", kombinationsModus: "standard", freimonateVariante: "preisreduzierung", nachbuchen: "", einheiten: "1" });
  };

  const aktionOeffnen = (k, typ) => {
    setFehler(null);
    setCodeAktion("");
    setOffeneAktion({ id: k.id, typ });
    setAktionForm({
      begruendung: typ === "beenden" ? "In der Betreiberkonsole beendet" : (k.begruendung || ""),
      gueltigBis: k.gueltigBis || "",
      prozent: k.prozent !== undefined && k.prozent !== null ? String(k.prozent) : "",
      kombinationsModus: k.individuell === true && (k.kombinationsModus === "zusaetzlich" || k.kombinationsModus === "ersetzen")
        ? k.kombinationsModus
        : "standard",
      freimonateVariante: k.freimonateVariante === "laufzeitverlaengerung" ? "laufzeitverlaengerung" : "preisreduzierung",
      nachbuchen: "",
      einheiten: "1",
    });
  };

  const anlegen = async (ev) => {
    ev.preventDefault();
    if (sperreRef.current) return;
    const faktor = codeAnlegen.trim();
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setLaeuft(true);
    try {
      const gewaehlt = alleMandanten.find((m) => m.id === form.mandantId);
      const rumpf = {
        mandantId: form.mandantId.trim(),
        mandantName: gewaehlt ? gewaehlt.name : form.mandantId.trim(),
        art: form.art,
        gueltigAb: form.gueltigAb || undefined,
        gueltigBis: form.gueltigBis || undefined,
        begruendung: form.begruendung.trim(),
        zweifaktor: faktor,
      };
      if (form.art === "prozentnachlass") {
        rumpf.prozent = Number(form.prozent);
        rumpf.anwendungsbereich = form.anwendungsbereich;
        if (form.kombinationsModus === "zusaetzlich" || form.kombinationsModus === "ersetzen") {
          rumpf.individuell = true;
          rumpf.kombinationsModus = form.kombinationsModus;
        } else {
          rumpf.individuell = false;
        }
      } else if (form.art === "freimonate") {
        rumpf.anzahlMonate = Number.parseInt(form.anzahlMonate, 10);
        rumpf.startMonat = form.startMonat;
        rumpf.freimonateVariante = form.freimonateVariante === "laufzeitverlaengerung" ? "laufzeitverlaengerung" : "preisreduzierung";
      } else if (form.art === "aktionspaket") {
        rumpf.paketId = form.paketId;
      } else if (form.art === "kiGuthaben") {
        rumpf.kontingent = Number.parseInt(form.kontingent, 10);
      } else if (form.art === "erweiterung") {
        rumpf.zusatzPlaner = Number.parseInt(form.zusatzPlaner || "0", 10);
        rumpf.zusatzStandorte = Number.parseInt(form.zusatzStandorte || "0", 10);
      }
      await SP.rabattAnlegen(rumpf);
      setForm((f) => ({ ...f, begruendung: "" }));
      zeigeMeldung("Kondition gespeichert.");
      await laden();
    } catch (e) {
      setFehler(faktorFehlerText(e, "Kondition konnte nicht angelegt werden."));
    } finally {
      setCodeAnlegen("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };

  const aendern = async (ev, k) => {
    ev.preventDefault();
    if (sperreRef.current) return;
    const faktor = codeAktion.trim();
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    const rumpf = { id: k.id, zweifaktor: faktor };
    if (aktionForm.begruendung.trim()) rumpf.begruendung = aktionForm.begruendung.trim();
    if (aktionForm.gueltigBis !== (k.gueltigBis || "")) {
      rumpf.gueltigBis = aktionForm.gueltigBis || null;
    }
    if (k.art === "prozentnachlass" && aktionForm.prozent !== "") {
      rumpf.prozent = Number(aktionForm.prozent);
    }
    if (k.art === "prozentnachlass") {
      if (aktionForm.kombinationsModus === "zusaetzlich" || aktionForm.kombinationsModus === "ersetzen") {
        rumpf.individuell = true;
        rumpf.kombinationsModus = aktionForm.kombinationsModus;
      } else {
        rumpf.individuell = false;
        rumpf.kombinationsModus = null;
      }
    }
    if (k.art === "freimonate") {
      rumpf.freimonateVariante = aktionForm.freimonateVariante === "laufzeitverlaengerung" ? "laufzeitverlaengerung" : "preisreduzierung";
    }
    if (k.art === "kiGuthaben" && aktionForm.nachbuchen !== "") {
      rumpf.nachbuchen = Number.parseInt(aktionForm.nachbuchen, 10);
    }
    sperreRef.current = true;
    setFehler(null);
    setLaeuft(true);
    try {
      await SP.rabattAendern(rumpf);
      aktionSchliessen();
      zeigeMeldung("Kondition geändert.");
      await laden();
    } catch (e) {
      setFehler(faktorFehlerText(e, "Änderung fehlgeschlagen."));
    } finally {
      setCodeAktion("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };

  const kiVerbrauchBuchen = async (ev, k) => {
    ev.preventDefault();
    if (sperreRef.current) return;
    const faktor = codeAktion.trim();
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    const einheiten = Number.parseInt(aktionForm.einheiten, 10);
    if (!Number.isInteger(einheiten) || einheiten <= 0) {
      setFehler("Bitte eine positive ganze Zahl an Einheiten eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setLaeuft(true);
    try {
      await SP.rabattKiVerbrauch({ mandantId: k.mandantId, konditionId: k.id, einheiten, zweifaktor: faktor });
      aktionSchliessen();
      zeigeMeldung("KI-Verbrauch verbucht.");
      await laden();
    } catch (e) {
      setFehler(faktorFehlerText(e, "KI-Verbrauch konnte nicht verbucht werden."));
    } finally {
      setCodeAktion("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };

  const beenden = async (ev, id) => {
    ev.preventDefault();
    if (sperreRef.current) return;
    const faktor = codeAktion.trim();
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setLaeuft(true);
    try {
      await SP.rabattBeenden({
        id,
        begruendung: aktionForm.begruendung.trim() || "In der Betreiberkonsole beendet",
        zweifaktor: faktor,
      });
      aktionSchliessen();
      zeigeMeldung("Kondition beendet. Historische Rechnungen bleiben unverändert.");
      await laden();
    } catch (e) {
      setFehler(faktorFehlerText(e, "Beenden fehlgeschlagen."));
    } finally {
      setCodeAktion("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };

  const ablaufPruefen = async () => {
    if (sperreRef.current) return;
    const faktor = codeAblauf.trim();
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App für die Ablaufprüfung eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setLaeuft(true);
    try {
      const res = await SP.rabatteAblaufPruefen({ zweifaktor: faktor });
      zeigeMeldung(res.neuErzeugt > 0
        ? `${res.neuErzeugt} neue Ablaufbenachrichtigung${res.neuErzeugt === 1 ? "" : "en"} erzeugt.`
        : "Keine neuen Ablaufbenachrichtigungen fällig.");
      await laden();
    } catch (e) {
      setFehler(faktorFehlerText(e, "Ablaufprüfung fehlgeschlagen."));
    } finally {
      setCodeAblauf("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };

  const vorschauLaden = async () => {
    const zielId = filterMandant || form.mandantId;
    if (!zielId) return;
    setFehler(null);
    setLaeuft(true);
    try {
      const m = alleMandanten.find((x) => x.id === zielId);
      const { preisversion, posten, basisKonditionen, abgeschlosseneMonate } = beispielPostenFuerMandant(db, m, vorschauMonat);
      const res = await SP.rabatteVorschau({
        mandantId: zielId,
        abrechnungsMonat: vorschauMonat,
        ...(preisversion ? { preisversion } : {}),
        posten,
        ...(basisKonditionen.length ? { basisKonditionen } : {}),
        ...(abgeschlosseneMonate.length ? { abgeschlosseneMonate } : {}),
      });
      setVorschau(res);
    } catch (e) {
      setFehler(e?.message || "Vorschau konnte nicht berechnet werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const konditionen = Array.isArray(daten?.konditionen) ? daten.konditionen.filter((k) => k && typeof k === "object") : [];
  const aktive = konditionen.filter((k) => k.status === "aktiv");
  const beendete = konditionen.filter((k) => k.status !== "aktiv");
  const meldungen = Array.isArray(daten?.benachrichtigungen) ? daten.benachrichtigungen.filter((b) => b && typeof b === "object") : [];
  const heuteTag = betriebstag();
  const aktPilot = aktMandant && !aktMandant.eigenerDatenraum ? pilotStatusInfo(aktMandant, heuteTag) : null;
  const weiterePiloten = !filterMandant
    ? alleMandanten
      .filter((m) => !m.eigenerDatenraum && (!aktMandant || m.id !== aktMandant.id))
      .map((m) => ({ mandant: m, info: pilotStatusInfo(m, heuteTag) }))
      .filter((x) => x.info.hatBezug)
    : [];

  return (
    <div className="c15-rab-seite">
      <div className="c15-rab-kopf">
        <H1
          rubrik="Betreiber"
          sub="Prozentnachlässe, Freimonate, kostenlose zeitlich begrenzte Pakete, KI-Guthaben und Ablaufbenachrichtigungen (nur hier im Tab, kein automatischer E-Mail-Versand). Historische Rechnungen werden niemals rückwirkend geändert."
        >
          Rabatte &amp; Aktionen
        </H1>
        <div className="c15-rab-filter">
          <Field label="Mandant filtern">
            <Sel aria-label="Mandant filtern" value={filterMandant} onChange={(e) => setFilterMandant(e.target.value)}>
              <option value="">Alle Mandanten</option>
              {alleMandanten.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.eigenerDatenraum ? `${m.name} (eigener Datenraum)` : m.name}
                </option>
              ))}
            </Sel>
          </Field>
          <Field label="Code aus der Authenticator-App (2FA)">
            <Inp {...CODEFELD} className="c15-rab-code" aria-label="Zweiter Faktor für Ablaufprüfung"
              value={codeAblauf} maxLength={24} onChange={(e) => setCodeAblauf(e.target.value)} placeholder="6-stelliger Code" />
          </Field>
          <Btn size="sm" disabled={laeuft || !codeAblauf.trim()} onClick={ablaufPruefen}>Jetzt prüfen</Btn>
        </div>
      </div>

      {fehler && <div role="alert" className="c15-rab-fehler">{fehler}</div>}
      {meldung && <div role="status" aria-live="polite" className="c15-rab-erfolg">{meldung}</div>}

      <div className="c15-rab-grid">
        {/* Anlageformular */}
        <Card className="c15-glas" data-c15-reflex="1">
          <CardHead>Neue Kondition anlegen</CardHead>
          <form className="c15-rab-form" onSubmit={anlegen}>
            <div className="c15-rab-form-reihe">
              <Field label="Mandant">
                {alleMandanten.length > 0 ? (
                  <Sel aria-label="Mandant" value={form.mandantId} onChange={(e) => setForm({ ...form, mandantId: e.target.value })}>
                    {alleMandanten.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.eigenerDatenraum ? `${m.name} (eigener Datenraum)` : m.name}
                </option>
              ))}
                  </Sel>
                ) : (
                  <Inp aria-label="Mandant-ID" placeholder="z. B. m-beispiel" value={form.mandantId}
                    onChange={(e) => setForm({ ...form, mandantId: e.target.value })} required />
                )}
              </Field>
              <Field label="Art der Kondition">
                <Sel aria-label="Art der Kondition" value={form.art} onChange={(e) => setForm({ ...form, art: e.target.value })}>
                  {Object.entries(ART_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Sel>
              </Field>
            </div>

            {form.art === "prozentnachlass" && (
              <div className="c15-rab-form-reihe">
                <Field label="Nachlass (%)">
                  <Inp type="number" min="0" max="100" step="0.01" aria-label="Prozentnachlass"
                    value={form.prozent} onChange={(e) => setForm({ ...form, prozent: e.target.value })} required />
                </Field>
                <Field label="Anwendungsbereich">
                  <Sel aria-label="Anwendungsbereich" value={form.anwendungsbereich}
                    onChange={(e) => setForm({ ...form, anwendungsbereich: e.target.value })}>
                    {Object.entries(BEREICH_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Sel>
                </Field>
                <Field label="Rabattmodus" hint="Standard konkurriert (höchster gilt); Einzelvereinbarung erfordert Start- und Enddatum.">
                  <Sel aria-label="Rabattmodus" value={form.kombinationsModus}
                    onChange={(e) => setForm({
                      ...form,
                      kombinationsModus: e.target.value,
                      individuell: e.target.value !== "standard",
                    })}>
                    <option value="standard">Standard (höchster gilt)</option>
                    <option value="zusaetzlich">Einzelvereinbarung: zusätzlich (Kaskade)</option>
                    <option value="ersetzen">Einzelvereinbarung: ersetzt Standard</option>
                  </Sel>
                </Field>
              </div>
            )}

            {form.art === "freimonate" && (
              <div className="c15-rab-form-reihe">
                <Field label="Anzahl Monate">
                  <Inp type="number" min="1" max="60" step="1" aria-label="Anzahl Freimonate"
                    value={form.anzahlMonate} onChange={(e) => setForm({ ...form, anzahlMonate: e.target.value })} required />
                </Field>
                <Field label="Startmonat">
                  <Inp type="month" aria-label="Startmonat"
                    value={form.startMonat} onChange={(e) => setForm({ ...form, startMonat: e.target.value })} required />
                </Field>
                <Field label="Freimonat-Variante" hint="Keine Kombination von Preisreduzierung und Laufzeitverlängerung.">
                  <Sel aria-label="Freimonat-Variante" value={form.freimonateVariante}
                    onChange={(e) => setForm({ ...form, freimonateVariante: e.target.value })}>
                    <option value="preisreduzierung">Preisreduzierung</option>
                    <option value="laufzeitverlaengerung">Laufzeitverlängerung</option>
                  </Sel>
                </Field>
              </div>
            )}

            {form.art === "aktionspaket" && (
              <div className="c15-rab-form-reihe">
                <Field label="Branchenpaket" hint="Verdrängt niemals einen Enterprise-Inklusivplatz.">
                  <Sel aria-label="Branchenpaket" value={form.paketId}
                    onChange={(e) => setForm({ ...form, paketId: e.target.value })}>
                    {Object.entries(PAKET_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Sel>
                </Field>
              </div>
            )}

            {form.art === "kiGuthaben" && (
              <div className="c15-rab-form-reihe">
                <Field label="Kontingent (Einheiten)">
                  <Inp type="number" min="1" max="1000000" step="1" aria-label="KI-Guthaben Einheiten"
                    value={form.kontingent} onChange={(e) => setForm({ ...form, kontingent: e.target.value })} required />
                </Field>
              </div>
            )}

            {form.art === "erweiterung" && (
              <div className="c15-rab-form-reihe">
                <Field label="Zusatz-Planer">
                  <Inp type="number" min="0" max="1000" step="1" aria-label="Zusatz-Planer"
                    value={form.zusatzPlaner} onChange={(e) => setForm({ ...form, zusatzPlaner: e.target.value })} />
                </Field>
                <Field label="Zusatz-Standorte">
                  <Inp type="number" min="0" max="1000" step="1" aria-label="Zusatz-Standorte"
                    value={form.zusatzStandorte} onChange={(e) => setForm({ ...form, zusatzStandorte: e.target.value })} />
                </Field>
              </div>
            )}

            <div className="c15-rab-form-reihe">
              <Field label="Gültig ab">
                <Inp type="date" aria-label="Gültig ab" value={form.gueltigAb}
                  required={form.art === "prozentnachlass" && form.kombinationsModus !== "standard"}
                  onChange={(e) => setForm({ ...form, gueltigAb: e.target.value })} />
              </Field>
              <Field label="Gültig bis">
                <Inp type="date" aria-label="Gültig bis" value={form.gueltigBis}
                  required={["aktionspaket", "kiGuthaben", "erweiterung"].includes(form.art) || (form.art === "prozentnachlass" && form.kombinationsModus !== "standard")}
                  onChange={(e) => setForm({ ...form, gueltigBis: e.target.value })} />
              </Field>
            </div>

            <Field label="Begründung (Pflicht)">
              <Inp aria-label="Begründung" maxLength={500} placeholder="z. B. Pilotvereinbarung Q1"
                value={form.begruendung} onChange={(e) => setForm({ ...form, begruendung: e.target.value })} required />
            </Field>

            <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
              <Inp {...CODEFELD} aria-label="Zweiter Faktor für Anlage" maxLength={24}
                value={codeAnlegen} onChange={(e) => setCodeAnlegen(e.target.value)} placeholder="6-stelliger Code" required />
            </Field>

            <div className="c15-rab-aktionen">
              <Btn kind="primary" type="submit" disabled={laeuft || !form.mandantId || !form.begruendung.trim() || !codeAnlegen.trim()}>
                Kondition anlegen
              </Btn>
            </div>
          </form>
        </Card>

        {/* Monatsvorschau */}
        <Card className="c15-glas" data-c15-reflex="2">
          <CardHead>Vorschau Monatsbetrag</CardHead>
          <div className="c15-rab-form">
            <div className="c15-rab-form-reihe">
              <Field label="Abrechnungsmonat">
                <Inp type="month" aria-label="Vorschau Abrechnungsmonat" value={vorschauMonat}
                  onChange={(e) => setVorschauMonat(e.target.value)} />
              </Field>
              <Field label="Mandant">
                <div className="c15-rab-meta">{aktMandant ? aktMandant.name : "Bitte Mandant wählen"}</div>
              </Field>
            </div>
            <div className="c15-rab-aktionen">
              <Btn size="sm" disabled={laeuft || !(filterMandant || form.mandantId)} onClick={vorschauLaden}>
                Auswirkung berechnen
              </Btn>
            </div>
          </div>
          {vorschau && (
            <div className="c15-rab-vorschau-box">
              <div className="c15-rab-summen">
                <div>
                  <div className="c15-rab-label">Zwischensumme</div>
                  <div className="c15-rab-summe-wert">{eur(vorschau.zwischensummeEuro)}</div>
                </div>
                <div>
                  <div className="c15-rab-label">Rabattabzug</div>
                  <div className="c15-rab-summe-rabatt">−{eur(vorschau.rabattBetragEuro)}</div>
                </div>
                <div>
                  <div className="c15-rab-label">Endbetrag</div>
                  <div className="c15-rab-summe-wert">{eur(vorschau.endsummeEuro)}</div>
                </div>
              </div>
              <div className="c15-rab-liste">
                {(Array.isArray(vorschau.posten) ? vorschau.posten : []).map((p, idx) => (
                  <div key={`${p.text}-${idx}`} className="c15-rab-zeile">
                    <div className="c15-rab-zeile-info">
                      <span className="c15-rab-titel">{p.text}</span>
                      {Array.isArray(p.hinweise) && p.hinweise.length > 0 && (
                        <span className="c15-rab-meta">{p.hinweise.join(" · ")}</span>
                      )}
                    </div>
                    <span className="c15-zahl">{eur(p.endbetragEuro)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Pilotstatus & Vertragsverknüpfung (ID 63) */}
      <Card className="c15-glas" data-c15-reflex="6">
        <CardHead>Pilotstatus &amp; Vertragsverknüpfung (60-Tage-Pilotphase)</CardHead>
        {!aktMandant && weiterePiloten.length === 0 ? (
          <div className="c15-rab-leer">Keine Mandanten vorhanden.</div>
        ) : (
          <div className="c15-rab-liste">
            {aktMandant && aktMandant.eigenerDatenraum && (
              <div className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm">Eigener Datenraum</Pill>
                    <span className="c15-rab-titel">{aktMandant.name}</span>
                  </div>
                  <span className="c15-rab-meta">
                    Pilotstatus, 60-Tage-Laufzeit und Vertragsverknüpfung liegen isoliert im Datenraum und werden hier nicht geschätzt.
                  </span>
                </div>
              </div>
            )}
            {aktMandant && aktPilot && (
              <div className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm" tone={aktPilot.tone}>{aktPilot.label}</Pill>
                    <span className="c15-rab-titel">{aktMandant.name}</span>
                  </div>
                  <span className="c15-rab-meta">{aktPilot.detail}</span>
                </div>
                {aktPilot.vertragsbeginn && (
                  <span className="c15-rab-meta c15-zahl">Vertragsbeginn {fDatum(aktPilot.vertragsbeginn)}</span>
                )}
              </div>
            )}
            {weiterePiloten.map(({ mandant: pm, info }) => (
              <div key={pm.id} className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm" tone={info.tone}>{info.label}</Pill>
                    <span className="c15-rab-titel">{pm.name}</span>
                  </div>
                  <span className="c15-rab-meta">{info.detail}</span>
                </div>
                {info.vertragsbeginn && (
                  <span className="c15-rab-meta c15-zahl">Vertragsbeginn {fDatum(info.vertragsbeginn)}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Ablaufbenachrichtigungen */}
      <Card className="c15-glas" data-c15-reflex="3">
        <CardHead>
          Ablaufbenachrichtigungen (14 / 7 / 1 Tag &amp; Ablauf)
        </CardHead>
        <div className="c15-rab-leer">
          Hinweis: Ablaufhinweise erscheinen derzeit ausschließlich hier im Tab „Rabatte &amp; Aktionen“ — ein automatischer Postfach- oder E-Mail-Versand ist nicht aktiv.
        </div>
        {!codeAblauf.trim() && (
          <div className="c15-rab-leer">
            Für die manuelle Ablaufprüfung („Jetzt prüfen“) oben den aktuellen 6-stelligen 2FA-Code (oder Wiederherstellungscode) eingeben.
          </div>
        )}
        {meldungen.length === 0 ? (
          <div className="c15-rab-leer">Keine Ablaufbenachrichtigungen vorhanden.</div>
        ) : (
          <div className="c15-rab-liste">
            {meldungen.map((b) => (
              <div key={b.id} className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm" tone={STUFE_TON(b.stufe)}>{STUFE_TEXT(b.stufe)}</Pill>
                    <span className="c15-rab-titel">{b.titel}</span>
                  </div>
                  <span className="c15-rab-meta">{b.text}</span>
                </div>
                <span className="c15-rab-meta c15-zahl">bis {b.gueltigBis}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Aktive Konditionen */}
      <Card className="c15-glas" data-c15-reflex="4">
        <CardHead>Aktive Konditionen ({aktive.length})</CardHead>
        {!daten && !fehler ? (
          <Leer titel="Wird geladen." />
        ) : aktive.length === 0 ? (
          <div className="c15-rab-leer">Keine aktiven Rabatte oder Aktionen hinterlegt.</div>
        ) : (
          <div className="c15-rab-liste">
            {aktive.map((k) => {
              const offenTyp = offeneAktion && offeneAktion.id === k.id ? offeneAktion.typ : null;
              return (
              <div key={k.id} className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm" tone="ok">{ART_LABEL[k.art] || k.art}</Pill>
                    <span className="c15-rab-titel">{k.mandantName || k.mandantId}</span>
                  </div>
                  <span className="c15-rab-meta">{konditionKurzbeschreibung(k)}</span>
                  <span className="c15-rab-meta">
                    Gültig {k.gueltigAb}{k.gueltigBis ? ` bis ${k.gueltigBis}` : " (unbefristet)"} · {k.begruendung}
                  </span>
                </div>
                {!offenTyp && (
                  <div className="c15-rab-aktionen">
                    <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => aktionOeffnen(k, "aendern")}>Ändern</Btn>
                    {k.art === "kiGuthaben" && (
                      <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => aktionOeffnen(k, "kiVerbrauch")}>KI-Verbrauch</Btn>
                    )}
                    <Btn size="sm" disabled={laeuft} onClick={() => aktionOeffnen(k, "beenden")}>Beenden</Btn>
                  </div>
                )}
                {offenTyp === "aendern" && (
                  <form className="c15-rab-inline-form" onSubmit={(ev) => aendern(ev, k)}>
                    <div className="c15-rab-form-reihe">
                      <Field label="Begründung">
                        <Inp aria-label="Änderung Begründung" maxLength={500} value={aktionForm.begruendung}
                          onChange={(e) => setAktionForm((f) => ({ ...f, begruendung: e.target.value }))} />
                      </Field>
                      <Field label="Gültig bis">
                        <Inp type="date" aria-label="Änderung Gültig bis" value={aktionForm.gueltigBis}
                          onChange={(e) => setAktionForm((f) => ({ ...f, gueltigBis: e.target.value }))} />
                      </Field>
                      {k.art === "prozentnachlass" && (
                        <>
                          <Field label="Nachlass (%)">
                            <Inp type="number" min="0" max="100" step="0.01" aria-label="Änderung Prozentnachlass"
                              value={aktionForm.prozent} onChange={(e) => setAktionForm((f) => ({ ...f, prozent: e.target.value }))} />
                          </Field>
                          <Field label="Rabattmodus">
                            <Sel aria-label="Änderung Rabattmodus" value={aktionForm.kombinationsModus}
                              onChange={(e) => setAktionForm((f) => ({ ...f, kombinationsModus: e.target.value }))}>
                              <option value="standard">Standard (höchster gilt)</option>
                              <option value="zusaetzlich">Einzelvereinbarung: zusätzlich (Kaskade)</option>
                              <option value="ersetzen">Einzelvereinbarung: ersetzt Standard</option>
                            </Sel>
                          </Field>
                        </>
                      )}
                      {k.art === "freimonate" && (
                        <Field label="Freimonat-Variante">
                          <Sel aria-label="Änderung Freimonat-Variante" value={aktionForm.freimonateVariante}
                            onChange={(e) => setAktionForm((f) => ({ ...f, freimonateVariante: e.target.value }))}>
                            <option value="preisreduzierung">Preisreduzierung</option>
                            <option value="laufzeitverlaengerung">Laufzeitverlängerung</option>
                          </Sel>
                        </Field>
                      )}
                      {k.art === "kiGuthaben" && (
                        <Field label="Einheiten nachbuchen">
                          <Inp type="number" min="1" max="1000000" step="1" aria-label="KI-Einheiten nachbuchen"
                            value={aktionForm.nachbuchen} onChange={(e) => setAktionForm((f) => ({ ...f, nachbuchen: e.target.value }))} />
                        </Field>
                      )}
                    </div>
                    <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
                      <Inp {...CODEFELD} aria-label="Zweiter Faktor für Änderung" maxLength={24}
                        value={codeAktion} onChange={(e) => setCodeAktion(e.target.value)} placeholder="6-stelliger Code" required />
                    </Field>
                    <div className="c15-rab-aktionen">
                      <Btn size="sm" kind="quiet" disabled={laeuft} onClick={aktionSchliessen}>Abbrechen</Btn>
                      <Btn size="sm" kind="primary" type="submit" disabled={laeuft || !codeAktion.trim()}>Änderung speichern</Btn>
                    </div>
                  </form>
                )}
                {offenTyp === "kiVerbrauch" && (
                  <form className="c15-rab-inline-form" onSubmit={(ev) => kiVerbrauchBuchen(ev, k)}>
                    <div className="c15-rab-form-reihe">
                      <Field label="Einheiten">
                        <Inp type="number" min="1" max="1000000" step="1" aria-label="KI-Verbrauch Einheiten"
                          value={aktionForm.einheiten} onChange={(e) => setAktionForm((f) => ({ ...f, einheiten: e.target.value }))} required />
                      </Field>
                      <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
                        <Inp {...CODEFELD} aria-label="Zweiter Faktor für KI-Verbrauch" maxLength={24}
                          value={codeAktion} onChange={(e) => setCodeAktion(e.target.value)} placeholder="6-stelliger Code" required />
                      </Field>
                    </div>
                    <div className="c15-rab-aktionen">
                      <Btn size="sm" kind="quiet" disabled={laeuft} onClick={aktionSchliessen}>Abbrechen</Btn>
                      <Btn size="sm" kind="primary" type="submit" disabled={laeuft || !codeAktion.trim()}>Verbrauch buchen</Btn>
                    </div>
                  </form>
                )}
                {offenTyp === "beenden" && (
                  <form className="c15-rab-inline-form" onSubmit={(ev) => beenden(ev, k.id)}>
                    <div className="c15-rab-form-reihe">
                      <Field label="Begründung">
                        <Inp aria-label="Beendigungsgrund" maxLength={500} value={aktionForm.begruendung}
                          onChange={(e) => setAktionForm((f) => ({ ...f, begruendung: e.target.value }))} />
                      </Field>
                      <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
                        <Inp {...CODEFELD} aria-label="Zweiter Faktor für Beenden" maxLength={24}
                          value={codeAktion} onChange={(e) => setCodeAktion(e.target.value)} placeholder="6-stelliger Code" required />
                      </Field>
                    </div>
                    <div className="c15-rab-aktionen">
                      <Btn size="sm" kind="quiet" disabled={laeuft} onClick={aktionSchliessen}>Abbrechen</Btn>
                      <Btn size="sm" kind="danger" type="submit" disabled={laeuft || !codeAktion.trim()}>Beenden bestätigen</Btn>
                    </div>
                  </form>
                )}
              </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Beendete Konditionen */}
      {beendete.length > 0 && (
        <Card className="c15-glas" data-c15-reflex="5">
          <CardHead>Beendete Konditionen ({beendete.length})</CardHead>
          <div className="c15-rab-liste">
            {beendete.map((k) => (
              <div key={k.id} className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm">{ART_LABEL[k.art] || k.art}</Pill>
                    <span className="c15-rab-titel">{k.mandantName || k.mandantId}</span>
                  </div>
                  <span className="c15-rab-meta">{konditionKurzbeschreibung(k)}</span>
                  <span className="c15-rab-meta">
                    Beendet{typeof k.beendetAm === "string" ? ` am ${k.beendetAm.slice(0, 10)}` : ""}{k.beendetGrund ? ` · ${k.beendetGrund}` : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

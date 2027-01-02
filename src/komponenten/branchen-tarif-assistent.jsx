/* Geführter Assistent zur kundenautonomen Einrichtung von Branchenregelwerken.
   Ausschließlich Tokens über automatisierung-ui.css & CrystalFormen.jsx:
   0 Inline-Stile, 0 Farb-Literale, 0 tarifdaten/*-Importe, 44-px-Touch-Ziele, vollständige ARIA-Auszeichnung. */
import { useId, useMemo, useState } from "react";
import { CrystalKarte, CrystalEinlass } from "../crystal15/CrystalFormen.jsx";
import { Btn, Pill, Sel, Inp, Field } from "../ui/bausteine.jsx";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  QUELLE_GESETZ,
  Z5_BRANCHENPAKET_PROFILE,
  berechneRegelwerkPruefsumme,
} from "../../server/lib/branchenregelwerke.mjs";
import {
  branchenregelwerkAktivieren,
  branchenregelwerkDeaktivieren,
  branchenregelwerkParameterAktualisieren,
} from "../speicher.js";
import { fDatum } from "../lib/datum.js";
import "../crystal15/automatisierung-ui.css";

const TAG_ISO_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const TARIF_ABLAUF_WARN_TAGE = 60;

/** Die sechs verbindlichen Parameter-Zustände mit verständlicher Herkunfts- und Prüfbewertung. */
export const PARAMETER_ZUSTAENDE = Object.freeze({
  zentral_geprueft: Object.freeze({
    id: "zentral_geprueft",
    label: "Zentral geprüft",
    tone: "ok",
    herkunftStandard: "Zentrale Vorlage oder Gesetz",
    ausVollstaendigkeitAusgenommen: false,
    begruendungPflicht: false,
    aufNeueZeitraeumeAnwendbar: true,
    hinweis: "Verifizierter Vorgabewert aus zentraler Vorlage oder gesetzlicher Untergrenze.",
  }),
  betrieblich_bestaetigt: Object.freeze({
    id: "betrieblich_bestaetigt",
    label: "Betrieblich bestätigt",
    tone: "ok",
    herkunftStandard: "Betriebliche Bestätigung",
    ausVollstaendigkeitAusgenommen: false,
    begruendungPflicht: false,
    aufNeueZeitraeumeAnwendbar: true,
    hinweis: "Vom Betrieb mit Fundstelle oder Beschluss geprüft und bestätigt.",
  }),
  nicht_anwendbar: Object.freeze({
    id: "nicht_anwendbar",
    label: "Nicht anwendbar",
    tone: "neutral",
    herkunftStandard: "Betriebliche Abgrenzung",
    ausVollstaendigkeitAusgenommen: true,
    begruendungPflicht: true,
    aufNeueZeitraeumeAnwendbar: false,
    hinweis: "Begründet für diesen Betrieb ausgeschlossen; wird aus der Vollständigkeitsprüfung ausgenommen.",
  }),
  noch_ungeklaert: Object.freeze({
    id: "noch_ungeklaert",
    label: "Noch ungeklärt",
    tone: "warn",
    herkunftStandard: "Prüfung offen",
    ausVollstaendigkeitAusgenommen: false,
    begruendungPflicht: false,
    aufNeueZeitraeumeAnwendbar: false,
    hinweis: "Offener oder unbekannter Stand; wird niemals still als Zahlenwert 0 oder als Verzicht gedeutet.",
  }),
  abgelaufen: Object.freeze({
    id: "abgelaufen",
    label: "Abgelaufen",
    tone: "danger",
    herkunftStandard: "Historischer Stand",
    ausVollstaendigkeitAusgenommen: false,
    begruendungPflicht: false,
    aufNeueZeitraeumeAnwendbar: false,
    hinweis: "Geltungszeitraum überschritten; keine Anwendung auf neue Zeiträume, Historie bleibt erhalten.",
  }),
  bewusst_nicht_vereinbart: Object.freeze({
    id: "bewusst_nicht_vereinbart",
    label: "Bewusst nicht vereinbart",
    tone: "accent",
    herkunftStandard: "Betriebliche Entscheidung",
    ausVollstaendigkeitAusgenommen: true,
    begruendungPflicht: true,
    aufNeueZeitraeumeAnwendbar: true,
    hinweis: "Ausdrücklicher Verzicht auf eine Vereinbarung; streng getrennt von leer/unbekannt und vom Zahlenwert 0.",
  }),
});

export const PARAMETER_ZUSTAND_REIHENFOLGE = Object.freeze([
  "zentral_geprueft",
  "betrieblich_bestaetigt",
  "nicht_anwendbar",
  "noch_ungeklaert",
  "abgelaufen",
  "bewusst_nicht_vereinbart",
]);

export const TARIFGRUNDLAGEN_OPTIONEN = Object.freeze([
  "zentrale_vorlage",
  "regionales_tarifgebiet",
  "haustarif_bv_sonder",
]);

function tarifgrundlageOptionenFuer(istSicherheitsMandant, istPflegeMandant) {
  const regionalLabel = istSicherheitsMandant && istPflegeMandant
    ? "Regionales BDSW- oder AVR-Tarifgebiet"
    : istSicherheitsMandant
      ? "Regionales BDSW-Tarifgebiet"
      : istPflegeMandant
        ? "Regionales AVR-Tarifgebiet"
        : "Regionales Tarifgebiet";
  return [
    {
      id: "zentrale_vorlage",
      label: "Zentrale Vorlage",
      hinweis: "Startet vom hinterlegten Branchen-Grundgerüst mit ehrlicher Kennzeichnung offener Werte.",
    },
    {
      id: "regionales_tarifgebiet",
      label: regionalLabel,
      hinweis: "Bezug auf ein regionales Tarifgebiet oder einen Landesrahmenvertrag (vom Betrieb belegt).",
    },
    {
      id: "haustarif_bv_sonder",
      label: "Haustarif, Betriebsvereinbarung oder Sonderregelung",
      hinweis: "Betriebsindividuelle Vereinbarung oberhalb der gesetzlichen Grenzen.",
    },
  ];
}

function tagGueltig(tag) {
  if (typeof tag !== "string" || !TAG_ISO_RE.test(tag)) return false;
  const d = new Date(`${tag}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === tag;
}

/** Berechnet ganze Tage zwischen Stichtag und Ablaufdatum (negativ = bereits abgelaufen). */
export function tageBisAblauf(gueltigBis, stichtag) {
  if (!tagGueltig(gueltigBis) || !tagGueltig(stichtag)) return null;
  const msBis = Date.parse(`${gueltigBis}T00:00:00Z`);
  const msHeute = Date.parse(`${stichtag}T00:00:00Z`);
  return Math.round((msBis - msHeute) / 86400000);
}

function sicherePruefsumme(regelwerk) {
  if (!regelwerk || typeof regelwerk !== "object") return "";
  try {
    return berechneRegelwerkPruefsumme(regelwerk);
  } catch {
    return "";
  }
}

function istWertLeer(wert) {
  return wert === undefined || wert === null || (typeof wert === "string" && wert.trim() === "");
}

/** Ermittelt den maßgeblichen Zustand eines einzelnen Parameters (fail-closed). */
export function ermittleParameterZustand(feld, eintrag = null, stichtag = null) {
  if (!feld || typeof feld !== "object") return "noch_ungeklaert";
  const serverZustand = (eintrag && typeof eintrag.parameterStatus === "string" && eintrag.parameterStatus)
    || (eintrag && typeof eintrag.zustand === "string" && eintrag.zustand)
    || null;
  const feldZustand = (typeof feld.parameterStatus === "string" && feld.parameterStatus)
    || (typeof feld.zustand === "string" && feld.zustand)
    || null;
  const gewuenscht = serverZustand || feldZustand;
  const ablaufTag = (eintrag && typeof eintrag.gueltigBis === "string" && eintrag.gueltigBis)
    || (typeof feld.gueltigBis === "string" && feld.gueltigBis)
    || null;
  const restTage = ablaufTag && stichtag ? tageBisAblauf(ablaufTag, stichtag) : null;

  if (gewuenscht === "abgelaufen" || feld.pruefstatus === "abgelaufen") return "abgelaufen";
  if (restTage !== null && restTage < 0) return "abgelaufen";
  if (gewuenscht === "nicht_anwendbar") return "nicht_anwendbar";
  if (gewuenscht === "bewusst_nicht_vereinbart") return "bewusst_nicht_vereinbart";
  if (feld.quelle === QUELLE_GESETZ) return "zentral_geprueft";
  if (gewuenscht === "zentral_geprueft") {
    return istWertLeer(feld.wert) ? "noch_ungeklaert" : "zentral_geprueft";
  }
  if (gewuenscht === "betrieblich_bestaetigt") {
    return istWertLeer(feld.wert) ? "noch_ungeklaert" : "betrieblich_bestaetigt";
  }
  if (istWertLeer(feld.wert)) return "noch_ungeklaert";
  if (feld.pruefstatus === "geprueft" && typeof feld.fundstelle === "string" && feld.fundstelle.trim()) {
    return "betrieblich_bestaetigt";
  }
  return "noch_ungeklaert";
}

function einheitText(einheit) {
  switch (einheit) {
    case "prozent": return "%";
    case "eur_je_stunde": return "€/Std.";
    case "stunden": return "Std.";
    case "minuten": return "Min.";
    case "tage": return "Tage";
    case "wochen": return "Wochen";
    case "faktor": return "Faktor";
    case "uhrzeit": return "HH:MM";
    default: return "";
  }
}

/** Formatiert Parameterwerte und trennt leer/unbekannt, ausdrückliche 0 und bewussten Verzicht sauber. */
export function formatiereParameterWert(feld, zustand) {
  if (zustand === "bewusst_nicht_vereinbart") {
    return "Bewusst nicht vereinbart (kein Zahlenwert)";
  }
  if (zustand === "nicht_anwendbar") {
    return "Nicht anwendbar";
  }
  if (!feld || typeof feld !== "object" || feld.wert === undefined || feld.wert === null) {
    return "Offen / unbekannt (nicht eingetragen)";
  }
  if (typeof feld.wert === "boolean") {
    return feld.wert ? "Ja" : "Nein";
  }
  if (typeof feld.wert === "number") {
    if (!Number.isFinite(feld.wert)) return "Offen / unbekannt (nicht eingetragen)";
    const einheit = einheitText(feld.einheit);
    const zahlText = String(feld.wert).replace(".", ",");
    if (feld.wert === 0) {
      return einheit ? `0 ${einheit} (ausdrücklicher Zahlenwert)` : "0 (ausdrücklicher Zahlenwert)";
    }
    return einheit ? `${zahlText} ${einheit}` : zahlText;
  }
  const text = String(feld.wert).trim();
  return text === "" ? "Offen / unbekannt (nicht eingetragen)" : text;
}

function herkunftLabel(feld, zustand, eintrag = null) {
  if (eintrag && typeof eintrag.herkunft === "string" && eintrag.herkunft.trim()) {
    return eintrag.herkunft.trim();
  }
  if (feld && feld.quelle === QUELLE_GESETZ) return "Gesetzliche Untergrenze (ArbZG)";
  if (feld && typeof feld.fundstelle === "string" && feld.fundstelle.trim()) {
    return `Beleg: ${feld.fundstelle.trim()}`;
  }
  return PARAMETER_ZUSTAENDE[zustand]?.herkunftStandard || "Unbekannt";
}

function sammleParameter(regelwerk, parameterZustaendeServer, stichtag, optionen) {
  if (!regelwerk || typeof regelwerk !== "object") return [];
  const { istBdsw, istGesetzlich, istSicherheitsMandant, aktivesPaket, feldLabels = {} } = optionen;
  const labelFuer = (key, feld) => (feld && typeof feld.bezeichnung === "string" && feld.bezeichnung) || feldLabels[key] || key;
  const serverMap = parameterZustaendeServer && typeof parameterZustaendeServer === "object"
    ? parameterZustaendeServer
    : {};
  const liste = [];
  const add = (gruppeId, pfad, label, feld, erzwungenerZustand = null) => {
    if (!feld || typeof feld !== "object") return;
    const eintrag = serverMap[pfad] || null;
    const zustand = erzwungenerZustand || ermittleParameterZustand(feld, eintrag, stichtag);
    const gueltigBis = (eintrag && typeof eintrag.gueltigBis === "string" && eintrag.gueltigBis)
      || (typeof feld.gueltigBis === "string" && feld.gueltigBis)
      || null;
    const gueltigAb = (eintrag && typeof eintrag.gueltigAb === "string" && eintrag.gueltigAb)
      || (typeof feld.gueltigAb === "string" && feld.gueltigAb)
      || null;
    const restTage = gueltigBis && stichtag ? tageBisAblauf(gueltigBis, stichtag) : null;
    const begruendung = (eintrag && typeof eintrag.begruendung === "string" ? eintrag.begruendung : "")
      || (typeof feld.begruendung === "string" ? feld.begruendung : "");
    const grundlage = (eintrag && typeof eintrag.grundlage === "string" ? eintrag.grundlage : "")
      || (typeof feld.grundlage === "string" ? feld.grundlage : "");
    liste.push({
      pfad,
      gruppeId,
      label,
      einheit: feld.einheit || "text",
      wert: feld.wert,
      hart: feld.hart === true || feld.quelle === QUELLE_GESETZ,
      zustand,
      wertAnzeige: formatiereParameterWert(feld, zustand),
      herkunft: herkunftLabel(feld, zustand, eintrag),
      grundlage,
      fundstelle: (eintrag && typeof eintrag.fundstelle === "string" ? eintrag.fundstelle : "")
        || (typeof feld.fundstelle === "string" ? feld.fundstelle : ""),
      begruendung,
      gueltigAb,
      gueltigBis,
      restTage,
      laeuftBaldAb: restTage !== null && restTage >= 0 && restTage <= TARIF_ABLAUF_WARN_TAGE,
    });
  };

  if (regelwerk.pausenUndRuhezeit && typeof regelwerk.pausenUndRuhezeit === "object") {
    for (const [k, f] of Object.entries(regelwerk.pausenUndRuhezeit)) {
      add("pausenUndRuhezeit", `pausenUndRuhezeit.${k}`, labelFuer(k, f), f);
    }
  }
  if (regelwerk.schichtKorridore && typeof regelwerk.schichtKorridore === "object") {
    for (const [k, f] of Object.entries(regelwerk.schichtKorridore)) {
      add("schichtKorridore", `schichtKorridore.${k}`, labelFuer(k, f), f);
    }
  }
  if (regelwerk.ausgleich && typeof regelwerk.ausgleich === "object") {
    for (const [k, f] of Object.entries(regelwerk.ausgleich)) {
      add("ausgleich", `ausgleich.${k}`, labelFuer(k, f), f);
    }
  }
  if (regelwerk.zuschlaege && typeof regelwerk.zuschlaege === "object") {
    for (const [k, f] of Object.entries(regelwerk.zuschlaege)) {
      add("zuschlaege", `zuschlaege.${k}`, labelFuer(k, f), f);
    }
  }
  if (!istBdsw && Array.isArray(regelwerk.bereitschaftsdienstStufen)) {
    regelwerk.bereitschaftsdienstStufen.forEach((s, idx) => {
      if (!s || typeof s !== "object") return;
      const stufe = typeof s.stufe === "string" && s.stufe.trim() ? s.stufe.trim() : String(idx + 1);
      add("bereitschaftsdienstStufen", `bereitschaftsdienstStufen.${stufe}.einsatzanteilVonProzent`, `Stufe ${stufe} Einsatzanteil von`, s.einsatzanteilVonProzent);
      add("bereitschaftsdienstStufen", `bereitschaftsdienstStufen.${stufe}.einsatzanteilBisProzent`, `Stufe ${stufe} Einsatzanteil bis`, s.einsatzanteilBisProzent);
      add("bereitschaftsdienstStufen", `bereitschaftsdienstStufen.${stufe}.bewertungsFaktor`, `Stufe ${stufe} Bewertungsfaktor`, s.bewertungsFaktor);
    });
  }
  if (!istBdsw && regelwerk.rufbereitschaft && typeof regelwerk.rufbereitschaft === "object") {
    for (const [k, f] of Object.entries(regelwerk.rufbereitschaft)) {
      add("rufbereitschaft", `rufbereitschaft.${k}`, labelFuer(k, f), f);
    }
  }
  if (!istBdsw && !istGesetzlich && regelwerk.pflegePersonalbemessungS113c && typeof regelwerk.pflegePersonalbemessungS113c === "object") {
    const pb = regelwerk.pflegePersonalbemessungS113c;
    const istAmb = aktivesPaket === "ambulante_pflege" || (Array.isArray(regelwerk.branchen) && regelwerk.branchen.includes("ambulante_pflege"));
    const nichtAnwendbar = istAmb || pb.anwendbar === false || pb.versorgungsform === "ambulant";
    add("pflegePersonalbemessungS113c", "pflegePersonalbemessungS113c.fachkraftAnteilZiel", "Fachkraft-Zielanteil", {
      wert: pb.fachkraftAnteilZiel,
      einheit: "faktor",
      quelle: "betrieblich_zu_pflegen",
      fundstelle: pb.fundstelle || null,
      gueltigBis: pb.gueltigBis || null,
      pruefstatus: pb.pruefstatus || "vorlaeufig",
      begruendung: nichtAnwendbar ? "Für die ambulante Pflege nicht anwendbar (strenge Trennung zum vollstationären Bereich)." : "",
    }, nichtAnwendbar ? "nicht_anwendbar" : null);
    liste[liste.length - 1].nurEditor = true;
    liste[liste.length - 1].nichtAnwendbarHinweis = nichtAnwendbar;
  }
  if (istBdsw && istSicherheitsMandant && regelwerk.qualifikationS34a?.pruefungAktivieren) {
    add("qualifikationS34a", "qualifikationS34a.pruefungAktivieren", "§ 34a-Prüfprofil vorsehen", regelwerk.qualifikationS34a.pruefungAktivieren);
  }
  return liste;
}

/** Ermittelt Ablaufhinweise für Regelwerk, Felder und gespeicherte Fassungen (≤ 60 Tage). */
export function ermittleAblaufHinweise(regelwerk, gespeicherte = [], stichtag = null, schwelleTage = TARIF_ABLAUF_WARN_TAGE) {
  if (!tagGueltig(stichtag)) return [];
  const hinweise = [];
  const pruefe = (ziel, titel, datum, kontext) => {
    const tage = tageBisAblauf(datum, stichtag);
    if (tage === null) return;
    if (tage < 0) {
      hinweise.push({
        id: `${kontext}-${ziel}-abgelaufen`,
        schwere: "danger",
        tage,
        gueltigBis: datum,
        titel,
        text: `${titel} ist seit dem ${fDatum(datum)} abgelaufen — keine Anwendung auf neue Zeiträume, Historie bleibt erhalten.`,
      });
    } else if (tage <= schwelleTage) {
      hinweise.push({
        id: `${kontext}-${ziel}-bald`,
        schwere: "warn",
        tage,
        gueltigBis: datum,
        titel,
        text: `${titel} läuft in ${tage} ${tage === 1 ? "Tag" : "Tagen"} am ${fDatum(datum)} ab — bitte Nachfolgefassung vorbereiten.`,
      });
    }
  };
  if (regelwerk && typeof regelwerk === "object" && regelwerk.gueltigBis) {
    pruefe(regelwerk.id || "aktiv", `Aktuelles Regelwerk „${regelwerk.name || regelwerk.id || "Entwurf"}“`, regelwerk.gueltigBis, "aktiv");
  }
  for (const e of Array.isArray(gespeicherte) ? gespeicherte : []) {
    if (!e || typeof e !== "object" || !e.gueltigBis) continue;
    if (regelwerk && e.id === regelwerk.id && e.gueltigBis === regelwerk.gueltigBis) continue;
    pruefe(e.id || "gespeichert", `Gespeicherte Fassung „${e.name || e.id}“`, e.gueltigBis, "gespeichert");
  }
  return hinweise.sort((a, b) => a.tage - b.tage);
}

/** Bildet die unabhängige Gruppenübersicht inkl. Teilfreigabe-Status und Auswirkungsvorschau. */
export function baueRegelgruppenUebersicht(parameterListe, optionen = {}) {
  const { istBdsw, istGesetzlich, istSicherheitsMandant, aktivesPaket, hatPebem, hatBereitschaft, hatRufbereitschaft } = optionen;
  const gruppenMeta = [
    {
      id: "pausenUndRuhezeit",
      titel: "Pausen und Ruhezeiten",
      pflicht: true,
      auswirkung: "Wirkt auf Schicht-, Pausen- und Ruhezeitprüfung; gesetzliche Mindestwerte bleiben unveränderlich.",
    },
    {
      id: "schichtKorridore",
      titel: "Schichtkorridore und Nachtfenster",
      pflicht: true,
      auswirkung: "Begrenzt tägliche Höchstarbeitszeiten, Nachtfolgen und Ausgleichszeiträume in der Planprüfung.",
    },
    {
      id: "ausgleich",
      titel: "Ausgleich, Ersatzruhetage und Urlaub",
      pflicht: true,
      auswirkung: "Prüft Ersatzruhetage für Sonn- und Feiertagsarbeit sowie betriebliche Ausgleichs- und Urlaubsvorgaben.",
    },
    {
      id: "zuschlaege",
      titel: "Zuschläge",
      pflicht: false,
      auswirkung: "Bereitet Zuschlagsauswertungen vor; bewusst nicht vereinbarte oder offene Zuschläge bleiben inaktiv.",
    },
  ];
  if (!istBdsw && hatBereitschaft) {
    gruppenMeta.push({
      id: "bereitschaftsdienstStufen",
      titel: "Bereitschaftsdienst-Schablonen",
      pflicht: false,
      auswirkung: "Steuert Bewertungsfaktoren und Einsatzanteile der Bereitschaftsdienststufen ohne Überschreiben aktiver Stufen.",
    });
  }
  if (!istBdsw && hatRufbereitschaft) {
    gruppenMeta.push({
      id: "rufbereitschaft",
      titel: "Rufbereitschaft",
      pflicht: false,
      auswirkung: "Definiert Pauschalen, Mindestanrechnung und Ruhezeit nach Inanspruchnahme.",
    });
  }
  if (!istBdsw && !istGesetzlich && hatPebem) {
    const istAmb = aktivesPaket === "ambulante_pflege";
    gruppenMeta.push({
      id: "pflegePersonalbemessungS113c",
      titel: "Personalbemessung (stationäre Pflege)",
      pflicht: false,
      auswirkung: istAmb
        ? "Für die ambulante Pflege nicht anwendbar (strenge Trennung zum vollstationären Bereich)."
        : "Rein hinweisgebende Quote ohne harte Plansperre.",
      standardNichtAnwendbar: istAmb,
    });
  }
  if (istBdsw && istSicherheitsMandant) {
    gruppenMeta.push({
      id: "qualifikationS34a",
      titel: "§ 34a-Nachweisprofil",
      pflicht: false,
      auswirkung: "Verknüpft tätigkeitsbezogene Nachweise mit dem Einsatzbereich im Betrieb.",
    });
  }
  if (aktivesPaket === "logistik") {
    gruppenMeta.push({
      id: "lenk_ruhezeiten",
      titel: "Lenk- und Ruhezeiten (Fahrpersonalrecht)",
      pflicht: false,
      auswirkung: "Keine automatische Tachografen-Übernahme: Lenk- und Ruhezeiten müssen separat erfasst und geprüft werden.",
      standardNichtAnwendbar: false,
      nurHinweis: true,
    });
  }

  return gruppenMeta.map((meta) => {
    const felder = parameterListe.filter((p) => p.gruppeId === meta.id);
    const zaehler = {
      zentral_geprueft: 0,
      betrieblich_bestaetigt: 0,
      nicht_anwendbar: 0,
      noch_ungeklaert: 0,
      abgelaufen: 0,
      bewusst_nicht_vereinbart: 0,
    };
    let baldAb = 0;
    for (const f of felder) {
      if (Object.prototype.hasOwnProperty.call(zaehler, f.zustand)) zaehler[f.zustand] += 1;
      if (f.laeuftBaldAb) baldAb += 1;
    }
    const alleNichtAnwendbar = meta.standardNichtAnwendbar === true
      || (felder.length > 0 && zaehler.nicht_anwendbar === felder.length);
    const teilfreigabeStatus = alleNichtAnwendbar
      ? "nicht_anwendbar"
      : zaehler.abgelaufen > 0
        ? "abgelaufen"
        : zaehler.noch_ungeklaert > 0
          ? "teilweise_offen"
          : felder.length > 0
            ? "bereit"
            : "offen";
    return {
      ...meta,
      anzahlFelder: felder.length,
      zaehler,
      offenAnzahl: zaehler.noch_ungeklaert,
      ausgenommenAnzahl: zaehler.nicht_anwendbar,
      baldAb,
      teilfreigabeStatus,
      nichtAnwendbar: alleNichtAnwendbar,
    };
  });
}

function teilfreigabePill(status) {
  switch (status) {
    case "bereit": return { ton: "ok", label: "Teilfreigabe bereit" };
    case "nicht_anwendbar": return { ton: "neutral", label: "Nicht anwendbar" };
    case "abgelaufen": return { ton: "danger", label: "Abgelaufen" };
    case "teilweise_offen": return { ton: "warn", label: "Teilweise offen" };
    default: return { ton: "warn", label: "Prüfung offen" };
  }
}

/** Übersetzt Fehlercodes in verständliche Meldungen mit konkreter Abhilfe. */
export function uebersetzeTarifFehler(err) {
  const code = err && typeof err.code === "string" ? err.code : "";
  const basis = (err && typeof err.message === "string" && err.message.trim())
    || (err && typeof err.fehler === "string" && err.fehler.trim())
    || "Die Aktion konnte nicht ausgeführt werden.";
  const serverAbhilfe = err && typeof err.abhilfe === "string" && err.abhilfe.trim()
    ? err.abhilfe.trim()
    : "";
  const map = {
    ZWEIFAKTOR_PFLICHT: "Für diese Aktion ist eine Anmeldung mit zweitem Faktor und ein frischer sechsstelliger Code aus der Authenticator-App erforderlich.",
    ZWEIFAKTOR_ERFORDERLICH: "Bitte einen aktuellen sechsstelligen Bestätigungscode aus Ihrer Authenticator-App eingeben.",
    ZWEIFAKTOR_UNGUELTIG: "Der Bestätigungscode wurde abgewiesen. Bitte den nächsten frischen Code eingeben und erneut absenden.",
    ZWEIFAKTOR_FALSCH: "Der Bestätigungscode wurde abgewiesen. Bitte den nächsten frischen Code eingeben und erneut absenden.",
    ZWEIFAKTOR_NICHT_PRUEFBAR: "Der Bestätigungscode kann derzeit nicht geprüft werden. Bitte später erneut versuchen.",
    ZU_VIELE_VERSUCHE: "Zu viele Versuche in kurzer Zeit. Bitte kurz warten und danach erneut versuchen.",
    ZENTRAL_GEPRUEFT_GESPERRT: "Der Status „Zentral geprüft“ darf für betriebliche Felder nicht selbst gesetzt werden. Bitte „Betrieblich bestätigt“ verwenden.",
    PFAD_UNGUELTIG: "Dieses Feld wird nicht über die einzelne Statusänderung gespeichert. Bitte den zugehörigen Editor-Abschnitt nutzen und „Speichern“ wählen.",
    PFAD_NICHT_GEFUNDEN: "Das Parameterfeld wurde in der gespeicherten Fassung nicht gefunden. Bitte die Ansicht neu laden.",
    HISTORIE_VOLL: "Die Änderungshistorie hat ihre Obergrenze erreicht. Bitte eine neue Nachfolgefassung anlegen.",
    PRUEFSUMME_ABWEICHUNG: "Das Regelwerk wurde zwischenzeitlich geändert. Bitte die Ansicht neu laden und die Prüfung wiederholen.",
    PRUEFSUMME_VERALTET: "Das Regelwerk wurde zwischenzeitlich geändert. Bitte die aktuelle Fassung neu laden und erneut prüfen.",
    PRUEFSUMME_FEHLT: "Die Prüfsummenbindung fehlt. Bitte die Fassung zuerst speichern oder neu laden.",
    INTEGRITAET_VERLETZT: "Die gespeicherte Prüfsumme stimmt nicht überein. Bitte das Regelwerk prüfen und nicht ungeprüft aktivieren.",
    MITBESTIMMUNG_FEHLT: "Bitte die Mitbestimmungsgrundlage angeben (z. B. Betriebsvereinbarung, Dienstvereinbarung oder gesetzlicher Rahmen).",
    MITBESTIMMUNGSGRUNDLAGE_FEHLT: "Bitte die Mitbestimmungsgrundlage angeben (mindestens 3 Zeichen, z. B. Betriebs- oder Dienstvereinbarung).",
    ANWENDBARKEIT_UNBESTAETIGT: "Bitte bestätigen, dass die ausgewählten Regelgruppen für diesen Betrieb anwendbar sind.",
    ANWENDBARKEIT_NICHT_BESTAETIGT: "Bitte die betriebliche Anwendbarkeit aktiv über das Kontrollkästchen bestätigen.",
    BEGRUENDUNG_FEHLT: "Bitte eine nachvollziehbare Begründung mit mindestens 3 Zeichen erfassen.",
    GRUNDLAGE_FEHLT: "Für bestätigte oder zentral geprüfte Werte bitte die Grundlage (mindestens 3 Zeichen) angeben.",
    FUNDSTELLE_FEHLT: "Für bestätigte oder zentral geprüfte Werte bitte die konkrete Fundstelle (mindestens 3 Zeichen) angeben.",
    WERT_ERFORDERLICH: "Für diesen Zustand ist ein ausdrücklicher Wert erforderlich (0 ist zulässig, leer jedoch nicht).",
    WERT_UNGUELTIG: "Bitte einen gültigen Wert passend zur Einheit (Zahl, Uhrzeit HH:MM oder Ja/Nein) eingeben.",
    ZEITRAUM_UNGUELTIG: "Bitte Gültig ab und Gültig bis im Format JJJJ-MM-TT angeben (Ende nicht vor Beginn).",
    GESETZLICHES_FELD_GESPERRT: "Gesetzliche Arbeitszeit- oder Ruhezeitgrenzen dürfen betrieblich nicht geändert werden.",
    PARAMETER_STATUS_UNGUELTIG: "Bitte einen der sechs verbindlichen Parameter-Zustände auswählen.",
    GRUPPEN_UNGUELTIG: "Bitte mindestens eine gültige Regelgruppe auswählen.",
    GRUPPEN_NICHT_BEREIT: "Mindestens eine gewählte Regelgruppe enthält noch offene oder abgelaufene Parameter. Bitte nur bereite Gruppen aktivieren.",
    KEINE_GRUPPE_AKTIVIERBAR: "Am gewählten Stichtag ist noch keine Regelgruppe bereit zur Aktivierung.",
    REGELREGISTER_NICHT_WIRKSAM: "Die zentrale Freigabe ist derzeit nicht aktiv oder durch einen Not-Aus gesperrt. Es gelten die gesetzlichen Grenzen.",
    ANKER_FEHLT: "Die unabhängige Prüfsicherung für das Regelregister ist noch nicht eingerichtet.",
    MONAT_ABGESCHLOSSEN: "Abgeschlossene Abrechnungsmonate dürfen nicht rückwirkend geändert werden. Bitte einen offenen Stichtag wählen.",
    ARBZG_VERLETZUNG: "Gesetzliche Arbeitszeit- oder Ruhezeitgrenzen dürfen nicht unterschritten werden. Bitte den Wert korrigieren.",
    STICHTAG_UNGUELTIG: "Bitte ein gültiges Datum im Format JJJJ-MM-TT wählen.",
    KEINE_BERECHTIGUNG: "Diese Aktion ist ausschließlich der Leitung vorbehalten.",
    DEMO_GESPERRT: "Im Vorführbetrieb sind Änderungen und Aktivierungen gesperrt.",
    PARAMETER_UNGUELTIG: "Bitte den gewählten Parameterzustand, den Wert und den Zeitraum prüfen.",
    NOCH_NICHT_FREIGEGEBEN: "Diese Funktion ist serverseitig noch nicht freigegeben. Bestehende gesetzliche Grenzen gelten unverändert weiter.",
  };
  return {
    titel: basis,
    abhilfe: serverAbhilfe || map[code] || "Bitte die Eingaben prüfen und bei Bedarf das Regelwerk zuerst speichern oder neu laden.",
    code,
  };
}

function klassifiziereFassung(eintrag, stichtag) {
  if (!eintrag || typeof eintrag !== "object") return { ton: "warn", label: "Unklar" };
  if (eintrag.aktiv === false || eintrag.deaktiviert === true || eintrag.status === "deaktiviert") {
    return { ton: "neutral", label: "Deaktiviert" };
  }
  const ab = typeof eintrag.gueltigAb === "string" ? eintrag.gueltigAb : null;
  const bis = typeof eintrag.gueltigBis === "string" ? eintrag.gueltigBis : null;
  if (tagGueltig(stichtag)) {
    if (bis && tagGueltig(bis) && stichtag > bis) return { ton: "danger", label: "Historisch / abgelaufen" };
    if (ab && tagGueltig(ab) && stichtag < ab) return { ton: "warn", label: "Zukünftig" };
    if (bis && tagGueltig(bis)) {
      const rest = tageBisAblauf(bis, stichtag);
      if (rest !== null && rest >= 0 && rest <= TARIF_ABLAUF_WARN_TAGE) {
        return { ton: "warn", label: `Aktuell (läuft in ${rest} T. ab)` };
      }
    }
  }
  if (eintrag.betrieblichAktiviert === true || eintrag.aktiv === true || eintrag.status === "aktiv") {
    return { ton: "ok", label: "Aktuell aktiv" };
  }
  return { ton: "accent", label: "Aktuell gespeichert" };
}

/** Geführter Assistent zur Einrichtung, Prüfung und geschützten Aktivierung von Branchenregelwerken. */
export function BranchenTarifAssistent({
  regelwerk,
  gespeicherte = [],
  paketAuswahl = "",
  onPaketAuswahlChange = null,
  onPaketLaden = null,
  sichtbarePakete = AKTIVE_Z5_BRANCHENPAKETE,
  paketProfile = Z5_BRANCHENPAKET_PROFILE,
  tarifdatenKatalog = null,
  istSicherheitsMandant = true,
  istPflegeMandant = true,
  darfSchreiben = false,
  istDemo = false,
  istBetriebsrat = false,
  stichtag = "",
  parameterZustaendeServer = null,
  aktivierungsStatusServer = null,
  apiAktionen = null,
  onServerErgebnis = null,
  onFassungOeffnen = null,
  onNachfolgefassung = null,
  feldLabels = {},
}) {
  const uid = useId();
  const aktivesPaket = sichtbarePakete.includes(paketAuswahl)
    ? paketAuswahl
    : (Array.isArray(regelwerk?.branchen) && sichtbarePakete.includes(regelwerk.branchen[0])
      ? regelwerk.branchen[0]
      : (sichtbarePakete[0] || ""));
  const istBdsw = regelwerk?.familie === "bdsw";
  const istGesetzlich = regelwerk?.familie === "gesetzlich";
  const darfAktivieren = Boolean(darfSchreiben && !istDemo && !istBetriebsrat);
  const pruefsumme = useMemo(() => sicherePruefsumme(regelwerk), [regelwerk]);

  const [tarifgrundlage, setTarifgrundlage] = useState("zentrale_vorlage");
  const [tarifgrundlageHinweis, setTarifgrundlageHinweis] = useState("");
  const [zustandFilter, setZustandFilter] = useState("alle");
  const [ausgewaehlteGruppen, setAusgewaehlteGruppen] = useState(() => ({
    pausenUndRuhezeit: true,
    schichtKorridore: true,
    ausgleich: true,
    zuschlaege: false,
    bereitschaftsdienstStufen: false,
    rufbereitschaft: false,
    pflegePersonalbemessungS113c: false,
    qualifikationS34a: false,
  }));
  const [mitbestimmungsgrundlage, setMitbestimmungsgrundlage] = useState("");
  const [anwendbarkeitBestaetigt, setAnwendbarkeitBestaetigt] = useState(false);
  const [code, setCode] = useState("");
  const [deaktivierungGrund, setDeaktivierungGrund] = useState("");
  const [paramEntwuerfe, setParamEntwuerfe] = useState({});
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [fehler, setFehler] = useState(null);

  const aktionen = apiAktionen || {
    parameterAktualisieren: branchenregelwerkParameterAktualisieren,
    aktivieren: branchenregelwerkAktivieren,
    deaktivieren: branchenregelwerkDeaktivieren,
  };

  const grundlagenOptionen = useMemo(
    () => tarifgrundlageOptionenFuer(istSicherheitsMandant, istPflegeMandant),
    [istSicherheitsMandant, istPflegeMandant],
  );
  const gewaehlteGrundlage = grundlagenOptionen.find((o) => o.id === tarifgrundlage) || grundlagenOptionen[0];

  const parameterListe = useMemo(
    () => sammleParameter(regelwerk, parameterZustaendeServer, stichtag, {
      istBdsw,
      istGesetzlich,
      istSicherheitsMandant,
      aktivesPaket,
      feldLabels,
    }),
    [regelwerk, parameterZustaendeServer, stichtag, istBdsw, istGesetzlich, istSicherheitsMandant, aktivesPaket, feldLabels],
  );

  const gesamtZaehler = useMemo(() => {
    const out = {
      zentral_geprueft: 0,
      betrieblich_bestaetigt: 0,
      nicht_anwendbar: 0,
      noch_ungeklaert: 0,
      abgelaufen: 0,
      bewusst_nicht_vereinbart: 0,
    };
    for (const p of parameterListe) {
      if (Object.prototype.hasOwnProperty.call(out, p.zustand)) out[p.zustand] += 1;
    }
    return out;
  }, [parameterListe]);

  const gruppenUebersicht = useMemo(
    () => baueRegelgruppenUebersicht(parameterListe, {
      istBdsw,
      istGesetzlich,
      istSicherheitsMandant,
      aktivesPaket,
      hatPebem: Boolean(regelwerk?.pflegePersonalbemessungS113c),
      hatBereitschaft: Array.isArray(regelwerk?.bereitschaftsdienstStufen) && regelwerk.bereitschaftsdienstStufen.length > 0,
      hatRufbereitschaft: Boolean(regelwerk?.rufbereitschaft),
    }),
    [parameterListe, istBdsw, istGesetzlich, istSicherheitsMandant, aktivesPaket, regelwerk],
  );

  const ablaufHinweise = useMemo(
    () => ermittleAblaufHinweise(regelwerk, gespeicherte, stichtag, TARIF_ABLAUF_WARN_TAGE),
    [regelwerk, gespeicherte, stichtag],
  );

  const gefilterteParameter = useMemo(
    () => (zustandFilter === "alle" ? parameterListe : parameterListe.filter((p) => p.zustand === zustandFilter)),
    [parameterListe, zustandFilter],
  );

  const aktivierbareGruppen = gruppenUebersicht
    .filter((g) => !g.nichtAnwendbar && !g.nurHinweis && g.teilfreigabeStatus !== "abgelaufen")
    .map((g) => g.id);
  const aktivierteGruppenListe = aktivierbareGruppen.filter((id) => ausgewaehlteGruppen[id] === true);
  const hatRegionaleReferenz = Boolean(
    tarifdatenKatalog && typeof tarifdatenKatalog === "object"
    && ((istSicherheitsMandant && tarifdatenKatalog.bdsw) || (istPflegeMandant && tarifdatenKatalog.avr)),
  );

  const holeEntwurf = (p) => paramEntwuerfe[p.pfad] || {
    zustand: p.zustand,
    wert: p.wert === undefined || p.wert === null ? "" : (typeof p.wert === "boolean" ? (p.wert ? "ja" : "nein") : String(p.wert)),
    begruendung: p.begruendung || "",
    grundlage: p.grundlage || "",
    fundstelle: p.fundstelle || "",
    gueltigBis: p.gueltigBis || "",
  };

  const setzeEntwurf = (p, aenderung) => {
    setParamEntwuerfe((prev) => ({
      ...prev,
      [p.pfad]: { ...holeEntwurf(p), ...aenderung },
    }));
  };

  const parameterSpeichern = async (p) => {
    if (!darfAktivieren || laeuft) return;
    setFehler(null);
    setMeldung(null);
    const entwurf = holeEntwurf(p);
    const zInfo = PARAMETER_ZUSTAENDE[entwurf.zustand];
    if (!zInfo) {
      setFehler({
        titel: "Unbekannter Parameterzustand.",
        abhilfe: "Bitte einen der sechs verbindlichen Zustände auswählen.",
      });
      return;
    }
    const istBestaetigt = entwurf.zustand === "zentral_geprueft" || entwurf.zustand === "betrieblich_bestaetigt";
    if (entwurf.begruendung.trim().length < 3) {
      setFehler({
        titel: `Für „${zInfo.label}“ fehlt die Begründung.`,
        abhilfe: `Bitte beim Parameter „${p.label}“ eine Begründung mit mindestens 3 Zeichen eintragen.`,
      });
      return;
    }
    if (istBestaetigt && entwurf.grundlage.trim().length < 3) {
      setFehler({
        titel: `Für „${zInfo.label}“ fehlt die Grundlage.`,
        abhilfe: "Bitte Tarifgrundlage, Betriebsvereinbarung oder Rechtsquelle (mindestens 3 Zeichen) angeben.",
      });
      return;
    }
    if (istBestaetigt && entwurf.fundstelle.trim().length < 3) {
      setFehler({
        titel: `Für „${zInfo.label}“ fehlt die Fundstelle.`,
        abhilfe: "Bitte die konkrete Fundstelle (mindestens 3 Zeichen) ergänzen.",
      });
      return;
    }
    let wert = null;
    if (entwurf.zustand === "bewusst_nicht_vereinbart" || entwurf.zustand === "nicht_anwendbar") {
      wert = null;
    } else {
      const roh = String(entwurf.wert ?? "").trim();
      if (roh === "") {
        wert = null;
      } else if (p.einheit === "boolean") {
        wert = roh === "ja" ? true : roh === "nein" ? false : null;
      } else if (p.einheit === "uhrzeit") {
        wert = roh;
      } else {
        const zahl = Number(roh.replace(",", "."));
        if (!Number.isFinite(zahl)) {
          setFehler({
            titel: `Ungültige Zahl bei „${p.label}“.`,
            abhilfe: "Bitte eine gültige Zahl eingeben oder das Feld leer lassen.",
          });
          return;
        }
        wert = zahl;
      }
    }
    if (istBestaetigt && wert === null) {
      setFehler({
        titel: `Für „${zInfo.label}“ ist ein Wert erforderlich.`,
        abhilfe: "Bitte einen ausdrücklichen Wert eingeben (0 ist zulässig, leer jedoch nicht).",
      });
      return;
    }
    setLaeuft(true);
    try {
      const grundlageText = entwurf.grundlage.trim() || gewaehlteGrundlage.label;
      const ergebnis = await aktionen.parameterAktualisieren({
        id: regelwerk?.id || "",
        pfad: p.pfad,
        parameterStatus: entwurf.zustand,
        wert,
        begruendung: entwurf.begruendung.trim(),
        ...(grundlageText ? { grundlage: grundlageText } : {}),
        ...(entwurf.fundstelle.trim() ? { fundstelle: entwurf.fundstelle.trim() } : {}),
        ...(entwurf.gueltigBis.trim() ? { gueltigBis: entwurf.gueltigBis.trim() } : {}),
        erwartetePruefsumme: pruefsumme,
        stichtag,
      });
      setMeldung(`Parameter „${p.label}“ auf „${zInfo.label}“ aktualisiert.`);
      if (onServerErgebnis) onServerErgebnis("parameter_aktualisieren", ergebnis);
    } catch (err) {
      setFehler(uebersetzeTarifFehler(err));
    } finally {
      setLaeuft(false);
    }
  };

  const regelwerkFreischalten = async () => {
    if (!darfAktivieren || laeuft) return;
    setFehler(null);
    setMeldung(null);
    if (!regelwerk?.id) {
      setFehler({
        titel: "Kein Regelwerk ausgewählt.",
        abhilfe: "Bitte zuerst ein Branchenpaket wählen und speichern.",
      });
      return;
    }
    if (!aktivierteGruppenListe.length) {
      setFehler({
        titel: "Keine Regelgruppe ausgewählt.",
        abhilfe: "Bitte mindestens eine anwendbare Regelgruppe zur Aktivierung markieren.",
      });
      return;
    }
    if (!mitbestimmungsgrundlage.trim()) {
      setFehler({
        titel: "Mitbestimmungsgrundlage fehlt.",
        abhilfe: "Bitte Betriebsvereinbarung, Dienstvereinbarung, Beschluss oder gesetzliche Grundlage angeben.",
      });
      return;
    }
    if (!anwendbarkeitBestaetigt) {
      setFehler({
        titel: "Anwendbarkeit noch nicht bestätigt.",
        abhilfe: "Bitte die Bestätigung der betrieblichen Anwendbarkeit aktiv anhaken.",
      });
      return;
    }
    if (!code.trim()) {
      setFehler({
        titel: "Frischer Bestätigungscode fehlt.",
        abhilfe: "Bitte den aktuellen sechsstelligen Code aus Ihrer Authenticator-App eingeben.",
      });
      return;
    }
    setLaeuft(true);
    try {
      const ergebnis = await aktionen.aktivieren({
        id: regelwerk.id,
        erwartetePruefsumme: pruefsumme,
        aktivierteGruppen: aktivierteGruppenListe,
        tarifgrundlage,
        ...(tarifgrundlageHinweis.trim() ? { tarifgrundlageHinweis: tarifgrundlageHinweis.trim() } : {}),
        mitbestimmungsgrundlage: mitbestimmungsgrundlage.trim(),
        anwendbarkeitBestaetigt: true,
        code: code.trim(),
        stichtag,
      });
      setCode("");
      setMeldung("Ausgewählte Regelgruppen wurden geschützt aktiviert.");
      if (onServerErgebnis) onServerErgebnis("aktivieren", ergebnis);
    } catch (err) {
      setFehler(uebersetzeTarifFehler(err));
    } finally {
      setLaeuft(false);
    }
  };

  const regelwerkAbschalten = async () => {
    if (!darfAktivieren || laeuft) return;
    setFehler(null);
    setMeldung(null);
    if (!regelwerk?.id) {
      setFehler({
        titel: "Kein Regelwerk ausgewählt.",
        abhilfe: "Bitte zuerst eine gespeicherte Fassung auswählen.",
      });
      return;
    }
    if (deaktivierungGrund.trim().length < 3) {
      setFehler({
        titel: "Begründung für die Deaktivierung fehlt.",
        abhilfe: "Bitte einen kurzen Anlass mit mindestens 3 Zeichen angeben.",
      });
      return;
    }
    if (!code.trim()) {
      setFehler({
        titel: "Frischer Bestätigungscode fehlt.",
        abhilfe: "Bitte zur Deaktivierung einen aktuellen Bestätigungscode eingeben.",
      });
      return;
    }
    setLaeuft(true);
    try {
      const ergebnis = await aktionen.deaktivieren({
        id: regelwerk.id,
        erwartetePruefsumme: pruefsumme,
        begruendung: deaktivierungGrund.trim(),
        code: code.trim(),
        stichtag,
      });
      setCode("");
      setDeaktivierungGrund("");
      setMeldung("Regelwerk deaktiviert — es gelten wieder ausschließlich die gesetzlichen Grenzen.");
      if (onServerErgebnis) onServerErgebnis("deaktivieren", ergebnis);
    } catch (err) {
      setFehler(uebersetzeTarifFehler(err));
    } finally {
      setLaeuft(false);
    }
  };

  if (!regelwerk || typeof regelwerk !== "object") return null;

  return (
    <CrystalKarte className="p0-karte" aria-labelledby={`${uid}-assistent-titel`}>
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 id={`${uid}-assistent-titel`} className="p0-titel">Geführte Tarif-Einrichtung</h2>
          <p className="p0-unter">
            Selbstverwaltung ohne Betreiberfreigabe je Kunde: Branchenpaket wählen, Tarifgrundlage festlegen, Parameter-Zustände prüfen und Regelgruppen geschützt aktivieren.
          </p>
        </div>
        <div className="p0-auto-pills">
          {aktivierungsStatusServer?.aktiv === true ? (
            <Pill size="sm" tone="ok">Kundenaktivierung aktiv</Pill>
          ) : (
            <Pill size="sm" tone="warn">Entwurf / Teilprüfung</Pill>
          )}
          {ablaufHinweise.length > 0 && (
            <Pill size="sm" tone={ablaufHinweise.some((h) => h.schwere === "danger") ? "danger" : "warn"}>
              {ablaufHinweise.length} Ablaufhinweis(e)
            </Pill>
          )}
          <Pill size="sm" tone="accent">{parameterListe.length} Parameter erfasst</Pill>
        </div>
      </div>

      {meldung && (
        <div role="status" aria-live="polite" className="p0-auto-bestaetigung">
          <b>Gespeichert</b>
          <p className="p0-hinweis">{meldung}</p>
        </div>
      )}

      {fehler && (
        <div role="alert" aria-live="assertive" className="p0-auto-bestaetigung">
          <b>{fehler.titel}</b>
          <p className="p0-hinweis">Abhilfe: {fehler.abhilfe}</p>
        </div>
      )}

      <CrystalEinlass className="p0-einlass">
        <h3 className="p0-feldtag">1. Branchenpaket und Tarifgrundlage</h3>
        <div className="p0-raster">
          <Field
            label="Aktives Branchenpaket"
            hint={paketProfile[aktivesPaket]?.hinweis || "Wählen Sie das passende Branchenpaket für Ihren Betrieb."}
          >
            <Sel
              id={`${uid}-assistent-paket`}
              aria-label="Branchenpaket im Assistenten wählen"
              value={aktivesPaket}
              disabled={laeuft}
              onChange={(e) => onPaketAuswahlChange && onPaketAuswahlChange(e.target.value)}
            >
              {sichtbarePakete.map((pid) => (
                <option key={pid} value={pid}>{paketProfile[pid]?.label || pid}</option>
              ))}
            </Sel>
          </Field>
          <Field
            label="Tarifgrundlage"
            hint={gewaehlteGrundlage.hinweis}
          >
            <Sel
              id={`${uid}-tarifgrundlage`}
              aria-label="Tarifgrundlage wählen"
              value={tarifgrundlage}
              disabled={laeuft || !darfAktivieren}
              onChange={(e) => setTarifgrundlage(e.target.value)}
            >
              {grundlagenOptionen.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </Sel>
          </Field>
          <Field
            label="Bezug / Tarifgebiet (optional)"
            hint={hatRegionaleReferenz
              ? "Regionalbezug aus dem schreibgeschützten Referenzregister übernehmen oder betriebliche Bezeichnung eintragen."
              : "Eigene Bezeichnung der zugrunde gelegten Regelung oder Betriebsvereinbarung."}
          >
            <Inp
              id={`${uid}-tarifgrundlage-hinweis`}
              aria-label="Tarifgebiet oder Vereinbarungsbezug"
              placeholder="z. B. Manteltarif, Haustarif oder Beschluss"
              value={tarifgrundlageHinweis}
              disabled={laeuft || !darfAktivieren}
              onChange={(e) => setTarifgrundlageHinweis(e.target.value)}
            />
          </Field>
        </div>
        {onPaketLaden && (
          <div className="p0-aktionen">
            <Btn kind="plain" disabled={laeuft} onClick={() => onPaketLaden(aktivesPaket)}>
              Ausgewähltes Paket-Grundgerüst laden
            </Btn>
          </div>
        )}
        {aktivesPaket === "ambulante_pflege" && (
          <p className="p0-hinweis">
            Hinweis zur Abgrenzung: In der ambulanten Pflege greift die stationäre Personalbemessung nicht (getrennter Bereich).
          </p>
        )}
        {aktivesPaket === "logistik" && (
          <p className="p0-hinweis">
            Hinweis zur Abgrenzung: Lenk- und Ruhezeiten nach Fahrpersonalrecht werden nicht automatisch über Tachografendaten übernommen.
          </p>
        )}
      </CrystalEinlass>

      <CrystalEinlass className="p0-einlass">
        <h3 className="p0-feldtag">2. Parameter-Zustände und Herkunft</h3>
        <p className="p0-hinweis">
          Jeder Parameter trägt genau einen der sechs verbindlichen Zustände. „Bewusst nicht vereinbart“ bleibt strikt getrennt von offen/unbekannt und vom ausdrücklichen Zahlenwert 0.
        </p>
        <div className="p0-auto-pills" role="group" aria-label="Parameter nach Zustand filtern">
          <Btn
            size="sm"
            kind={zustandFilter === "alle" ? "primary" : "plain"}
            aria-pressed={zustandFilter === "alle"}
            onClick={() => setZustandFilter("alle")}
          >
            Alle ({parameterListe.length})
          </Btn>
          {PARAMETER_ZUSTAND_REIHENFOLGE.map((zk) => {
            const z = PARAMETER_ZUSTAENDE[zk];
            return (
              <Btn
                key={zk}
                size="sm"
                kind={zustandFilter === zk ? "primary" : "plain"}
                aria-pressed={zustandFilter === zk}
                onClick={() => setZustandFilter(zk)}
              >
                {z.label} ({gesamtZaehler[zk]})
              </Btn>
            );
          })}
        </div>
        <details className="p0-details" open>
          <summary>Parameterliste anzeigen ({gefilterteParameter.length} Einträge)</summary>
          {gefilterteParameter.length === 0 ? (
            <p className="p0-hinweis">Für diesen Filter liegen aktuell keine Parameter vor.</p>
          ) : (
            <ul className="p0-reife-liste">
              {gefilterteParameter.map((p) => {
                const zInfo = PARAMETER_ZUSTAENDE[p.zustand];
                const entwurf = holeEntwurf(p);
                const eInfo = PARAMETER_ZUSTAENDE[entwurf.zustand] || zInfo;
                return (
                  <li key={p.pfad} className="p0-reife-zeile" data-prio={p.zustand === "abgelaufen" ? "kritisch" : p.zustand === "noch_ungeklaert" ? "hoch" : undefined}>
                    <div className="p0-reife-text">
                      <div className="p0-auto-pills">
                        <b>{p.label}</b>
                        <Pill size="sm" tone={zInfo.tone}>{zInfo.label}</Pill>
                        {p.laeuftBaldAb && (
                          <Pill size="sm" tone="warn">Läuft in {p.restTage} T. ab</Pill>
                        )}
                      </div>
                      <small>Wert: {p.wertAnzeige}</small>
                      <small>Herkunft: {p.herkunft}</small>
                      {p.gueltigBis && <small>Gültig bis: {fDatum(p.gueltigBis)}</small>}
                      {p.begruendung && <small>Begründung: {p.begruendung}</small>}
                      {darfAktivieren && p.nurEditor && !p.nichtAnwendbarHinweis && (
                        <small>Pflege über den Abschnitt „Personalbemessung (§ 113c SGB XI)“ unten und „Speichern“.</small>
                      )}
                      {darfAktivieren && !p.hart && !p.nurEditor && (
                        <details className="p0-details">
                          <summary>Zustand ändern ({p.label})</summary>
                          <CrystalEinlass className="p0-einlass">
                            <div className="p0-raster">
                              <Field label={`Zustand (${p.label})`} hint={eInfo.hinweis}>
                                <Sel
                                  id={`${uid}-pz-${p.pfad}`}
                                  value={entwurf.zustand}
                                  disabled={laeuft}
                                  onChange={(e) => setzeEntwurf(p, { zustand: e.target.value })}
                                >
                                  {PARAMETER_ZUSTAND_REIHENFOLGE.map((zk) => (
                                    <option key={zk} value={zk}>{PARAMETER_ZUSTAENDE[zk].label}</option>
                                  ))}
                                </Sel>
                              </Field>
                              {entwurf.zustand !== "bewusst_nicht_vereinbart" && entwurf.zustand !== "nicht_anwendbar" && (
                                <Field label={`Wert (${p.label})`} hint="Leer lassen für offen/unbekannt; 0 zählt als ausdrücklicher Zahlenwert.">
                                  {p.einheit === "boolean" ? (
                                    <Sel
                                      id={`${uid}-pw-${p.pfad}`}
                                      value={entwurf.wert}
                                      disabled={laeuft}
                                      onChange={(e) => setzeEntwurf(p, { wert: e.target.value })}
                                    >
                                      <option value="">Offen / unbekannt</option>
                                      <option value="ja">Ja</option>
                                      <option value="nein">Nein</option>
                                    </Sel>
                                  ) : (
                                    <Inp
                                      id={`${uid}-pw-${p.pfad}`}
                                      type={p.einheit === "uhrzeit" ? "text" : "number"}
                                      step="any"
                                      placeholder="Offen / unbekannt"
                                      value={entwurf.wert}
                                      disabled={laeuft}
                                      onChange={(e) => setzeEntwurf(p, { wert: e.target.value })}
                                    />
                                  )}
                                </Field>
                              )}
                              <Field label={`Begründung (${p.label})`} hint="Pflichtfeld (mindestens 3 Zeichen) für jede Statusänderung.">
                                <Inp
                                  id={`${uid}-pb-${p.pfad}`}
                                  placeholder="Begründung erforderlich"
                                  value={entwurf.begruendung}
                                  disabled={laeuft}
                                  onChange={(e) => setzeEntwurf(p, { begruendung: e.target.value })}
                                />
                              </Field>
                              <Field label={`Grundlage (${p.label})`} hint={entwurf.zustand === "zentral_geprueft" || entwurf.zustand === "betrieblich_bestaetigt" ? "Pflichtfeld (z. B. Manteltarif oder Betriebsvereinbarung)." : "Optionaler Verweis auf Tarif oder Beschluss."}>
                                <Inp
                                  id={`${uid}-pgr-${p.pfad}`}
                                  placeholder="z. B. Betriebsvereinbarung oder Haustarif"
                                  value={entwurf.grundlage}
                                  disabled={laeuft}
                                  onChange={(e) => setzeEntwurf(p, { grundlage: e.target.value })}
                                />
                              </Field>
                              <Field label={`Fundstelle (${p.label})`} hint={entwurf.zustand === "zentral_geprueft" || entwurf.zustand === "betrieblich_bestaetigt" ? "Pflichtfeld (mindestens 3 Zeichen)." : "Optionaler Nachweis."}>
                                <Inp
                                  id={`${uid}-pf-${p.pfad}`}
                                  placeholder="Tarifvertrag, Anlage oder Beschluss"
                                  value={entwurf.fundstelle}
                                  disabled={laeuft}
                                  onChange={(e) => setzeEntwurf(p, { fundstelle: e.target.value })}
                                />
                              </Field>
                              <Field label={`Gültig bis (${p.label})`}>
                                <Inp
                                  id={`${uid}-pg-${p.pfad}`}
                                  type="date"
                                  value={entwurf.gueltigBis}
                                  disabled={laeuft}
                                  onChange={(e) => setzeEntwurf(p, { gueltigBis: e.target.value })}
                                />
                              </Field>
                            </div>
                            <div className="p0-aktionen">
                              <Btn kind="primary" disabled={laeuft} onClick={() => parameterSpeichern(p)}>
                                Parameterstatus speichern
                              </Btn>
                            </div>
                          </CrystalEinlass>
                        </details>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </details>
      </CrystalEinlass>

      <CrystalEinlass className="p0-einlass">
        <h3 className="p0-feldtag">3. Regelgruppen und Teilfreigabe</h3>
        <p className="p0-hinweis">
          Jede Regelgruppe wird eigenständig bewertet. Als „Nicht anwendbar“ begründete Einträge werden aus der Vollständigkeitsprüfung ausgenommen.
        </p>
        <ul className="p0-reife-liste">
          {gruppenUebersicht.map((g) => {
            const pInfo = teilfreigabePill(g.teilfreigabeStatus);
            const waehlbar = darfAktivieren && !g.nichtAnwendbar && !g.nurHinweis && g.teilfreigabeStatus !== "abgelaufen";
            const checkId = `${uid}-grp-${g.id}`;
            return (
              <li key={g.id} className="p0-reife-zeile" data-prio={g.teilfreigabeStatus === "abgelaufen" ? "kritisch" : g.teilfreigabeStatus === "teilweise_offen" ? "hoch" : undefined}>
                <div className="p0-reife-text">
                  <div className="p0-auto-pills">
                    {waehlbar ? (
                      <label htmlFor={checkId} className="p0-check-zeile">
                        <input
                          id={checkId}
                          type="checkbox"
                          checked={ausgewaehlteGruppen[g.id] === true}
                          disabled={laeuft}
                          onChange={(e) => setAusgewaehlteGruppen((prev) => ({ ...prev, [g.id]: e.target.checked }))}
                        />
                        <b>{g.titel}</b>
                      </label>
                    ) : (
                      <b>{g.titel}</b>
                    )}
                    <Pill size="sm" tone={g.pflicht ? "accent" : "neutral"}>{g.pflicht ? "Pflichtgruppe" : "Optional"}</Pill>
                    <Pill size="sm" tone={pInfo.ton}>{pInfo.label}</Pill>
                    {g.baldAb > 0 && <Pill size="sm" tone="warn">{g.baldAb} bald ablaufend</Pill>}
                  </div>
                  <small>Auswirkungsvorschau: {g.auswirkung}</small>
                  <small>
                    {`Geprüft/bestätigt: ${g.zaehler.zentral_geprueft + g.zaehler.betrieblich_bestaetigt} · Offen: ${g.offenAnzahl} · Bewusst nicht vereinbart: ${g.zaehler.bewusst_nicht_vereinbart} · Nicht anwendbar (ausgenommen): ${g.ausgenommenAnzahl} · Abgelaufen: ${g.zaehler.abgelaufen}`}
                  </small>
                </div>
              </li>
            );
          })}
        </ul>
        {ablaufHinweise.length > 0 && (
          <div role="status" className="p0-auto-bestaetigung">
            <b>Hinweise auf ablaufende oder abgelaufene Tarifstände (≤ {TARIF_ABLAUF_WARN_TAGE} Tage)</b>
            <ul className="p0-liste">
              {ablaufHinweise.map((h) => (
                <li key={h.id} className="p0-zeile" data-prio={h.schwere === "danger" ? "kritisch" : "hoch"}>{h.text}</li>
              ))}
            </ul>
            {darfAktivieren && onNachfolgefassung && (
              <div className="p0-aktionen">
                <Btn kind="plain" disabled={laeuft} onClick={onNachfolgefassung}>
                  Nachfolgefassung vorbereiten
                </Btn>
              </div>
            )}
          </div>
        )}
      </CrystalEinlass>

      <CrystalEinlass className="p0-einlass">
        <h3 className="p0-feldtag">4. Geschützte Aktivierung und Deaktivierung</h3>
        {!darfAktivieren ? (
          <p className="p0-zeile-rechtehinweis">
            {istDemo
              ? "Im Vorführbetrieb sind Aktivierung und Deaktivierung gesperrt."
              : istBetriebsrat
                ? "Lesender Zugriff (Betriebsrat, personenfrei): Aktivierung und Deaktivierung sind der Leitung vorbehalten."
                : "Nur die Leitung darf Regelgruppen aktivieren oder deaktivieren (mit Bestätigungscode und Prüfsummenbindung)."}
          </p>
        ) : (
          <>
            <p className="p0-hinweis">
              Keine Betreiberfreigabe je Kunde erforderlich. Aktivierung bindet die gewählten Regelgruppen an die aktuelle Prüfsumme und erfordert einen frischen Bestätigungscode.
            </p>
            <div className="p0-raster">
              <Field
                label="Mitbestimmungsgrundlage"
                hint="z. B. Betriebsvereinbarung, Dienstvereinbarung, Beschluss oder gesetzlicher Rahmen."
              >
                <Inp
                  id={`${uid}-mitbestimmung`}
                  aria-label="Mitbestimmungsgrundlage"
                  placeholder="Vereinbarung oder Grundlage eintragen"
                  value={mitbestimmungsgrundlage}
                  disabled={laeuft}
                  onChange={(e) => setMitbestimmungsgrundlage(e.target.value)}
                />
              </Field>
              <Field
                label="Bestätigungscode"
                hint="Frischer sechsstelliger Code aus der Authenticator-App."
              >
                <Inp
                  id={`${uid}-code-2fa`}
                  aria-label="Frischer Bestätigungscode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={12}
                  placeholder="000000"
                  value={code}
                  disabled={laeuft}
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
              <Field
                label="Prüfsummenbindung"
                hint="Schützt gegen gleichzeitige oder unbemerkte Änderungen vor der Freischaltung."
              >
                <Inp
                  id={`${uid}-pruefsumme`}
                  aria-label="Erwartete Prüfsumme"
                  readOnly
                  value={pruefsumme || "wird nach Korrektur berechnet"}
                />
              </Field>
              <Field
                label="Begründung bei Deaktivierung"
                hint="Pflichtfeld beim Deaktivieren (mindestens 3 Zeichen, wird protokolliert)."
              >
                <Inp
                  id={`${uid}-deaktivierung-grund`}
                  aria-label="Begründung für Deaktivierung"
                  placeholder="Anlass der Deaktivierung"
                  value={deaktivierungGrund}
                  disabled={laeuft}
                  onChange={(e) => setDeaktivierungGrund(e.target.value)}
                />
              </Field>
            </div>
            <div className="p0-auto-pills">
              <label htmlFor={`${uid}-anwendbarkeit`} className="p0-check-zeile">
                <input
                  id={`${uid}-anwendbarkeit`}
                  type="checkbox"
                  checked={anwendbarkeitBestaetigt}
                  disabled={laeuft}
                  onChange={(e) => setAnwendbarkeitBestaetigt(e.target.checked)}
                />
                <span>Ich bestätige die betriebliche Anwendbarkeit der ausgewählten Regelgruppen ({aktivierteGruppenListe.length} gewählt).</span>
              </label>
            </div>
            <div className="p0-aktionen">
              <Btn
                kind="primary"
                disabled={laeuft || !pruefsumme}
                onClick={regelwerkFreischalten}
              >
                Ausgewählte Gruppen aktivieren
              </Btn>
              <Btn
                kind="danger"
                disabled={laeuft || !pruefsumme}
                onClick={regelwerkAbschalten}
              >
                Regelwerk deaktivieren
              </Btn>
            </div>
          </>
        )}
      </CrystalEinlass>

      <CrystalEinlass className="p0-einlass">
        <h3 className="p0-feldtag">5. Aktuelle und historische Fassungen</h3>
        {!Array.isArray(gespeicherte) || gespeicherte.length === 0 ? (
          <p className="p0-hinweis">Es wurden noch keine Fassungen im Betrieb gespeichert.</p>
        ) : (
          <ul className="p0-reife-liste">
            {gespeicherte.map((e) => {
              if (!e || typeof e !== "object") return null;
              const status = klassifiziereFassung(e, stichtag);
              return (
                <li key={e.id || e.name} className="p0-reife-zeile">
                  <div className="p0-reife-text">
                    <div className="p0-auto-pills">
                      <b>{e.name || e.id}</b>
                      <Pill size="sm" tone={status.ton}>{status.label}</Pill>
                    </div>
                    <small>
                      {`Kennung: ${e.id || "unbekannt"}`}
                      {e.gueltigAb ? ` · ab ${fDatum(e.gueltigAb)}` : ""}
                      {e.gueltigBis ? ` bis ${fDatum(e.gueltigBis)}` : ""}
                      {e.geaendertDurchRolle ? ` · Rolle: ${e.geaendertDurchRolle}` : ""}
                      {!istBetriebsrat && e.geaendertDurchId ? ` · Autor-ID: ${e.geaendertDurchId}` : ""}
                    </small>
                  </div>
                  {onFassungOeffnen && e.regelwerk && (
                    <div className="p0-zeile-aktion">
                      <Btn size="sm" kind="plain" disabled={laeuft} onClick={() => onFassungOeffnen(e)}>
                        Öffnen
                      </Btn>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CrystalEinlass>
    </CrystalKarte>
  );
}

export default BranchenTarifAssistent;

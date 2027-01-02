/* ==========================================================================
   RECHTSTEXTE

   Impressum, Datenschutzerklärung, AGB, Auftragsverarbeitung und
   Verarbeitungsverzeichnis lagen als Markdown-Dateien im Ordner
   `rechtliches/` — richtig abgelegt, aber für niemanden erreichbar, der die
   Anwendung benutzt. Ein Impressum, das nur im Quelltext steht, erfüllt § 5
   DDG nicht: Es muss „leicht erkennbar, unmittelbar erreichbar und ständig
   verfügbar" sein.

   Diese Datei holt die Texte zur Bauzeit in das Bündel (`?raw`) und stellt
   sie dar. Damit gibt es genau eine Quelle: Wer `rechtliches/impressum.md`
   ändert, ändert die Seite.

   Warum kein Markdown-Paket? Weil hier fünf Textsorten vorkommen —
   Überschrift, Absatz, Liste, Tabelle, Trennlinie — und ein Paket dafür
   mehr Gewicht mitbringt als der ganze Rest dieser Datei. Der Zeichensatz
   ist bekannt, die Dateien liegen im selben Baum, und was nicht erkannt
   wird, erscheint als gewöhnlicher Absatz statt zu verschwinden.
   ========================================================================== */

import React, { useState, useEffect, useRef } from "react";
import { C } from "./farben.js";
import { Icon } from "./gestalt/icons.jsx";
import { RECHTSTEXTE_ANGEZEIGT } from "./rechtstexte-anzeige.js";
import { useDialogFokus } from "./ui/dialogfokus.js";
import { KI_DATENSCHUTZ_HINWEIS } from "./lib/ki-datenschutz-hinweis.js";
import { oeffentlichesImpressumAusBetreiberdaten } from "../server/lib/steuerkennungen.mjs";

import impressumMd from "../rechtliches/impressum.md?raw";
import datenschutzMd from "../rechtliches/datenschutz.md?raw";
import ausgabe from "./lib/rechtstext-ausgabe.json";
import { RECHTSTEXT_STAND } from "./lib/rechtstext-stand.js";

/** Alle Texte in der Reihenfolge, in der sie jemand vermutlich sucht. */
export const ALLE_RECHTSTEXTE = [
  { id: "impressum", titel: "Impressum",
    kurz: "Anbieterkennzeichnung nach § 5 DDG", text: impressumMd },
  { id: "datenschutz", titel: "Datenschutzerklärung",
    kurz: "Information nach Artikel 13 DSGVO", text: datenschutzMd },
  { id: "agb", titel: "Allgemeine Geschäftsbedingungen",
    kurz: "Vertragsbedingungen für die Nutzung", text: ausgabe.agb ?? "" },
  { id: "avv", titel: "Auftragsverarbeitung",
    kurz: "Vertrag nach Artikel 28 DSGVO mit Anlagen", text: ausgabe.avv ?? "" },
  { id: "vvz", titel: "Verarbeitungsverzeichnis",
    kurz: "Verzeichnis nach Artikel 30 DSGVO", text: "" },
];

/** Angezeigt wird nur, was rechtstexte-anzeige.js freigibt (D-01, Vorschlag A). */
export const RECHTSTEXTE = ALLE_RECHTSTEXTE.filter((t) => RECHTSTEXTE_ANGEZEIGT.includes(t.id));

/** Zurückgehaltene Texte, damit die Anwendung das ausspricht, statt sie stillschweigend wegzulassen. */
export const RECHTSTEXTE_ZURUECKGEHALTEN = ALLE_RECHTSTEXTE.filter((t) => !RECHTSTEXTE_ANGEZEIGT.includes(t.id));

function ZurueckgehaltenHinweis() {
  if (!RECHTSTEXTE_ZURUECKGEHALTEN.length) return null;
  return (
    <p style={{ margin: "14px 0 0", fontSize: 12.5, lineHeight: 1.55, color: C.dimmer }}>
      {RECHTSTEXTE_ZURUECKGEHALTEN.map((t) => t.titel).join(", ")}: bis zur rechtlichen Prüfung hier nicht angezeigt.
    </p>);
}

/** Enthält ein Text noch Beispieldaten? Dann muss das oben stehen. */
export const hatPlatzhalter = (t) => /\[BEISPIEL-|\[ZU_KLAEREN|\[OFFEN:|Status:\s*ENTWURF/i.test(String(t || ""));
/* Legal-Revision 2026-11-07: offene Betreiberangaben ([ZU_KLAEREN …]) und der Entwurfsstatus zählen mit, sonst erschiene ein Entwurf ohne Warnhinweis. */

const KI_DATENSCHUTZ_ABSATZ =
  `Für eine aktivierte Produktivnutzung von CENTRIC Intelligence gelten folgende Bedingungen: Anbieter ist ${KI_DATENSCHUTZ_HINWEIS.provider} (nicht Anthropic/Claude für den Produktivbetrieb; Entwicklungswerkzeuge wie Claude Code und Google Antigravity sind strikt von der produktiven Kundendatenverarbeitung getrennt). ${KI_DATENSCHUTZ_HINWEIS.abuseMonitoringNote} Optionales API-Logging ist ${KI_DATENSCHUTZ_HINWEIS.optionalLogging}; unter Paid Services erfolgt kein Modelltraining. Es besteht keine Zero-Data-Retention-Zusage (keine 0-Tage-Löschzusage) und keine ausschließliche EU-Datenresidenz-Zusage (internationale Verarbeitung außerhalb der EU, u. a. in den USA, ist möglich). Übermittlungsgrundlage sind das Google Data Processing Addendum (${KI_DATENSCHUTZ_HINWEIS.links.googleDpa}), EU-US Data Privacy Framework (DPF) / EU-Standardvertragsklauseln (SCCs) sowie technische Schutzmaßnahmen einschließlich Klarnamen-Übermittlung nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus) und ausnahmslosem Ausschluss von ${KI_DATENSCHUTZ_HINWEIS.forbiddenData.join(", ")}. ${KI_DATENSCHUTZ_HINWEIS.humanOversight} ${KI_DATENSCHUTZ_HINWEIS.avvStatus}`;

const KI_AGB_ABSATZ =
  `für eine aktivierte und freigegebene Nutzung von CENTRIC Intelligence gilt: Anbieter ist ${KI_DATENSCHUTZ_HINWEIS.provider} (Anthropic/Claude ist kein Produktiv-KI-Anbieter; Entwicklungswerkzeuge sind strikt getrennt). Es gelten ${KI_DATENSCHUTZ_HINWEIS.abuseMonitoringDays} Tage Aufbewahrung ausschließlich zur Missbrauchs- und Richtlinienprüfung (Betreiberentscheidung 28.12.2026), optionales API-Logging ${KI_DATENSCHUTZ_HINWEIS.optionalLogging}, kein Modelltraining, keine Zero-Data-Retention-Zusage und keine ausschließliche EU-Datenresidenz-Zusage (internationale Verarbeitung möglich). Grundlage sind das Google Data Processing Addendum (${KI_DATENSCHUTZ_HINWEIS.links.googleDpa}), EU-US DPF / EU-SCCs, Klarnamen-Übermittlung nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus) sowie der ausnahmslose Ausschluss von ${KI_DATENSCHUTZ_HINWEIS.forbiddenData.join(", ")}; ${KI_DATENSCHUTZ_HINWEIS.humanOversight} ${KI_DATENSCHUTZ_HINWEIS.avvStatus}`;

const KI_AVV_ZEILE =
  `| KI-Anbieter (Produktivlaufzeit): ${KI_DATENSCHUTZ_HINWEIS.provider} | keine Live-Anbindung freigegeben (nicht live); internationale Verarbeitung möglich (keine ausschließliche EU-Residenz, keine ZDR-Zusage) | nicht aktiv, nicht genehmigt; ${KI_DATENSCHUTZ_HINWEIS.abuseMonitoringDays} Tage Missbrauchs- und Richtlinienprüfung (Betreiberentscheidung 28.12.2026), optionales API-Logging ${KI_DATENSCHUTZ_HINWEIS.optionalLogging}, kein Modelltraining, Google DPA (${KI_DATENSCHUTZ_HINWEIS.links.googleDpa}), EU-US DPF / EU-SCCs, Klarnamen nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist, Interactions-API-Speicherung aus), keine ${KI_DATENSCHUTZ_HINWEIS.forbiddenData.join(", ")}; kein unterzeichnetes AVV-Datum unterstellt |`;

/** Entfernt interne Redaktions-Prüflisten und Dateiverweise vor der öffentlichen Anzeige; Rohdaten bleiben für hatPlatzhalter erhalten. */
export function oeffentlicherRechtstext(quelle, id) {
  const zeilen = String(quelle || "").split("\n");
  const aus = [];
  let ueberspringen = false;
  for (const z of zeilen) {
    const u = /^##\s+(.*)$/.exec(z.trim());
    if (u) {
      ueberspringen = /^Prüfliste\s+vor\s+Veröffentlichung\b/i.test(u[1].trim());
    }
    if (!ueberspringen) {
      aus.push(
        z
          .replace(/\s*Offene Rechtsfragen für die (?:externe Prüfung|persönliche Betreiber-Abschlussprüfung) stehen gesammelt in `docs\/legal\/RECHTSTEXTE-PRUEFPUNKTE\.md`\./g, "")
          .replace(/\s*Den technischen Abgleich der Datenflüsse enthält `docs\/legal\/DATENFLUSSBERICHT\.md` \(Abschnitt „Abgleich 09\.12\.2026“\)\./g, "")
          .replace(/,\s*`docs\/legal\/DATENFLUSSBERICHT\.md`/g, "")
          .replace(/,\s*siehe `PLATZHALTER\.md`/g, ""),
      );
    }
  }
  let text = aus.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  /* Interne Dateiverweise im Impressum entfernen (Rohdatei und Entwurf-Status bleiben für hatPlatzhalter unverändert). */
  if (!id || id === "impressum") {
    text = text
      .replace(/,\s*siehe `rechtsquellen\.md`(?!\s+und\b)/g, "")
      .replace(/ \(`website\/build\.py`\)/g, "");
  }
  /* Idempotente Angleichung überholter KI-Entwurfssätze (7 Tage / ZDR / Anthropic-Laufzeit) an den verifizierten Gemini-Stand. */
  if (!id || id === "datenschutz") {
    text = text.replace(
      /;\s*interne Kalkulation BE-02 `2026-12-24`: `apiBudget: 8 \/ 20 \/ 35 €` sowie `\+4 €` Zusatzpaket, historische Altversion `2026-12-21`: `apiBudget: null`/g,
      "",
    );
    text = text.replace(
      /Für eine künftige Produktivschaltung sind eine anbieterseitige Höchstspeicherfrist von 7 Tagen \(bevorzugt Zero Data Retention mit 0 Tagen\), eine Tag-6-Erinnerung und Tag-7-Auto-Pause sowie eine Namenspolitik unter Ausschluss von Gesundheits-, Diagnose- und Bankdaten vorgesehen; Anbieter, Region, Vertrag \(AVV\/ZDR\), Drittlandgrundlage und Rechtsfreigabe sind vorher abzuschließen und diese Erklärung wird entsprechend aktualisiert\./g,
      KI_DATENSCHUTZ_ABSATZ,
    );
  }
  if (!id || id === "agb") {
    text = text.replace(
      /für die geplante Anbindung gelten eine maximale anbieterseitige Speicherfrist von 7 Tagen \(bevorzugt Zero Data Retention mit 0 Tagen\), eine Tag-6-Erinnerung und Tag-7-Auto-Pause sowie eine Namenspolitik unter Ausschluss von Gesundheits-, Diagnose- und Bankdaten \(Rechtsprüfung und Anbieterfreigabe offen\); siehe `ki-verordnung-intelligence\.md`\./g,
      KI_AGB_ABSATZ,
    );
  }
  if (!id || id === "avv") {
    text = text.replace(
      /^\| KI-Anbieter \(Anthropic direkt oder über Cloud-Plattform\) \|[^\n]*\|$/gm,
      KI_AVV_ZEILE,
    );
  }
  return text;
}

/* --------------------------------------------------------------------------
   Markdown, so weit diese Texte reichen
   -------------------------------------------------------------------------- */

/** Fettdruck und Schrägstriche in einer Zeile. Alles andere bleibt Text. */
function inline(roh, schluessel) {
  const teile = [];
  let rest = String(roh);
  let n = 0;
  /* Fett vor kursiv, sonst frisst der einzelne Stern das Sternpaar. */
  const muster = /\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*/;
  let treffer;
  while ((treffer = muster.exec(rest))) {
    if (treffer.index > 0) teile.push(rest.slice(0, treffer.index));
    const k = `${schluessel}-${n++}`;
    if (treffer[1]) teile.push(<strong key={k} style={{ fontWeight: 640 }}>{treffer[1]}</strong>);
    else if (treffer[2]) teile.push(
      <code key={k} style={{ fontFamily: "ui-monospace, monospace", fontSize: "0.92em",
        background: C.flaecheStill, padding: "1px 5px", borderRadius: "var(--v4-r-mikro)" }}>{treffer[2]}</code>);
    else teile.push(<em key={k}>{treffer[3]}</em>);
    rest = rest.slice(treffer.index + treffer[0].length);
  }
  if (rest) teile.push(rest);
  return teile;
}

/** Eine Tabellenzeile in Zellen zerlegen. */
const zellen = (zeile) => zeile.replace(/^\||\|$/g, "").split("|").map((z) => z.trim());

/**
 * Wandelt Markdown in Elemente. Bewusst zeilenweise: Die Texte sind
 * handgeschrieben und halten sich an einfache Formen.
 */
export function markdown(quelle) {
  const zeilen = String(quelle).split("\n");
  const aus = [];
  let absatz = [];
  let liste = null;
  let i = 0;

  const absatzSchliessen = () => {
    if (!absatz.length) return;
    const t = absatz.join(" ");
    aus.push(<p key={`p${aus.length}`} style={{ margin: "0 0 14px", fontSize: 14.5,
      lineHeight: 1.68, color: C.text }}>{inline(t, `p${aus.length}`)}</p>);
    absatz = [];
  };
  const listeSchliessen = () => {
    if (!liste) return;
    const eintraege = liste.eintraege;
    aus.push(React.createElement(liste.geordnet ? "ol" : "ul", {
      key: `l${aus.length}`,
      style: { margin: "0 0 16px", paddingLeft: 22, fontSize: 14.5, lineHeight: 1.68, color: C.text },
    }, eintraege.map((e, k) => <li key={k} style={{ marginBottom: 5 }}>{inline(e, `li${k}`)}</li>)));
    liste = null;
  };
  const alleSchliessen = () => { absatzSchliessen(); listeSchliessen(); };

  while (i < zeilen.length) {
    const z = zeilen[i];
    const roh = z.trim();

    /* Leerzeile trennt Absätze. */
    if (!roh) { alleSchliessen(); i++; continue; }

    /* Trennlinie */
    if (/^---+$/.test(roh)) {
      alleSchliessen();
      aus.push(<hr key={`hr${aus.length}`} style={{ border: 0, borderTop: `1px solid ${C.line}`,
        margin: "30px 0 26px" }} />);
      i++; continue;
    }

    /* Überschriften */
    const ueber = /^(#{1,4})\s+(.*)$/.exec(roh);
    if (ueber) {
      alleSchliessen();
      const stufe = ueber[1].length;
      const groesse = [23, 19, 16.5, 15][stufe - 1];
      const El = `h${Math.min(stufe + 1, 6)}`;
      aus.push(React.createElement(El, {
        key: `h${aus.length}`,
        style: { fontSize: groesse, fontWeight: stufe === 1 ? 660 : 640,
          margin: aus.length ? `${stufe === 1 ? 34 : 26}px 0 12px` : "0 0 12px",
          color: C.text, lineHeight: 1.35 },
      }, inline(ueber[2], `h${aus.length}`)));
      i++; continue;
    }

    /* Tabelle: Kopfzeile, Trennzeile, dann Inhalt. */
    if (roh.startsWith("|") && /^\|[\s:|-]+\|$/.test((zeilen[i + 1] || "").trim())) {
      alleSchliessen();
      const kopf = zellen(roh);
      const zeilenInhalt = [];
      i += 2;
      while (i < zeilen.length && zeilen[i].trim().startsWith("|")) {
        zeilenInhalt.push(zellen(zeilen[i].trim()));
        i++;
      }
      /* Eine Spalte ohne Beschriftung dient als Merkmalsname — dann ist es
         keine Tabelle mit Kopf, sondern eine Aufstellung. */
      const ohneKopf = kopf.every((k) => !k);
      aus.push(
        <div key={`t${aus.length}`} role="region" aria-label="Tabelle, seitlich blätterbar" tabIndex={0} style={{ overflowX: "auto", margin: "0 0 20px",
          border: `1px solid ${C.lineSoft}`, borderRadius: "var(--v4-r-mittel)" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13.5 }}>
            {!ohneKopf && (
              <thead>
                <tr>{kopf.map((k, n) => (
                  <th scope="col" key={n} style={{ textAlign: "left", padding: "10px 14px", fontWeight: 620,
                    background: C.flaecheStill, borderBottom: `1px solid ${C.line}`,
                    whiteSpace: "nowrap" }}>{inline(k, `th${n}`)}</th>))}</tr>
              </thead>)}
            <tbody>
              {zeilenInhalt.map((r, n) => (
                <tr key={n}>{r.map((c, m) => (
                  <td key={m} style={{ padding: "10px 14px", verticalAlign: "top",
                    lineHeight: 1.55,
                    borderTop: n || !ohneKopf ? `1px solid ${C.lineSoft}` : "none",
                    fontWeight: ohneKopf && m === 0 ? 600 : 400,
                    color: ohneKopf && m === 0 ? C.text : C.text,
                    width: ohneKopf && m === 0 ? "32%" : undefined }}>
                    {inline(c, `td${n}-${m}`)}</td>))}</tr>))}
            </tbody>
          </table>
        </div>);
      continue;
    }

    /* Aufzählung und Nummerierung */
    const punkt = /^[-*]\s+(.*)$/.exec(roh);
    const nummer = /^\d+\.\s+(.*)$/.exec(roh);
    if (punkt || nummer) {
      absatzSchliessen();
      const geordnet = !!nummer;
      if (!liste || liste.geordnet !== geordnet) { listeSchliessen(); liste = { geordnet, eintraege: [] }; }
      liste.eintraege.push((punkt || nummer)[1]);
      i++; continue;
    }

    /* Eingerückter Block — im Impressum die Anschrift. */
    if (/^ {4}\S/.test(z)) {
      alleSchliessen();
      const block = [];
      while (i < zeilen.length && (/^ {4}/.test(zeilen[i]) || !zeilen[i].trim())) {
        if (!zeilen[i].trim() && !/^ {4}/.test(zeilen[i + 1] || "")) break;
        block.push(zeilen[i].replace(/^ {4}/, ""));
        i++;
      }
      aus.push(<pre key={`pre${aus.length}`} role="region" aria-label="Textblock, seitlich blätterbar" tabIndex={0} style={{ margin: "0 0 18px", padding: "14px 16px",
        background: C.flaecheStill, borderRadius: "var(--v4-r-mittel)", border: `1px solid ${C.lineSoft}`,
        fontSize: 13.5, lineHeight: 1.6, fontFamily: "inherit", whiteSpace: "pre-wrap",
        overflowX: "auto" }}>{block.join("\n").trimEnd()}</pre>);
      continue;
    }

    listeSchliessen();
    absatz.push(roh);
    i++;
  }
  alleSchliessen();
  return aus;
}

/* --------------------------------------------------------------------------
   Darstellung
   -------------------------------------------------------------------------- */

/** Ein einzelner Text, gesetzt für ruhiges Lesen. */
export function Rechtstext({ id }) {
  const eintrag = RECHTSTEXTE.find((t) => t.id === id) || RECHTSTEXTE[0];
  const [impressumDaten, setImpressumDaten] = useState(null);

  useEffect(() => {
    if (eintrag.id !== "impressum" || typeof fetch !== "function") {
      setImpressumDaten(null);
      return undefined;
    }
    let aktiv = true;
    fetch("/api/impressum", { credentials: "omit", cache: "no-store" })
      .then((res) => (res && res.ok ? res.json() : null))
      .then((json) => {
        if (!aktiv || !json || json.ok !== true || !json.impressum || typeof json.impressum !== "object") return;
        const proj = oeffentlichesImpressumAusBetreiberdaten({
          ustId: json.impressum.ustId,
          ustIdBestaetigt: typeof json.impressum.ustId === "string" && json.impressum.ustId !== "",
          wirtschaftsIdNr: json.impressum.wirtschaftsIdNr,
          wirtschaftsIdNrBestaetigt: typeof json.impressum.wirtschaftsIdNr === "string" && json.impressum.wirtschaftsIdNr !== "",
        });
        setImpressumDaten(proj);
      })
      .catch(() => {});
    return () => { aktiv = false; };
  }, [eintrag.id]);

  const impressumKennungen = eintrag.id === "impressum" && impressumDaten
    ? [
      impressumDaten.ustId ? `- **Umsatzsteuer-Identifikationsnummer (§ 27a UStG):** ${impressumDaten.ustId}` : "",
      impressumDaten.wirtschaftsIdNr ? `- **Wirtschafts-Identifikationsnummer (§ 139c AO):** ${impressumDaten.wirtschaftsIdNr}` : "",
    ].filter(Boolean)
    : [];

  return (
    <div style={{ maxWidth: 760 }}>
      {hatPlatzhalter(eintrag.text) && (
        <div role="note" style={{ padding: "12px 16px", borderRadius: "var(--r, 12px)", marginBottom: 24,
          background: C.warnLight, border: `1px solid ${C.lineSoft}`, borderLeft: `3px solid ${C.warn}`,
          fontSize: 13.5, lineHeight: 1.6, color: C.text }}>
          <strong style={{ fontWeight: 640 }}>Entwurf — öffentlich einsehbar, nicht rechtlich geprüft.</strong>{" "}
          Offene Betreiberangaben (Firma, Anschrift, Register, Verträge, Fristen u. a.)
          stehen als Platzhalter in eckigen Klammern. Vor einer abschließenden Fassung sind
          sie zu ersetzen, der Text ist auf den tatsächlichen Produktivstand abzugleichen
          und rechtlich zu prüfen. Er ist keine Rechtsberatung.
        </div>)}
      {ausgabe.stand === RECHTSTEXT_STAND && ausgabe.dateien[eintrag.id]
        ? <><p>Fassung {ausgabe.stand} · <a download={eintrag.id + "-" + ausgabe.stand + ".md"}
            href={"data:text/plain;charset=utf-8," + encodeURIComponent(eintrag.text)}>Text herunterladen</a></p>
          {markdown(eintrag.text)}</>
        : markdown(oeffentlicherRechtstext(eintrag.text, eintrag.id))}
      {impressumKennungen.length > 0 && markdown(`## Steuerliche Kennungen\n\n${impressumKennungen.join("\n")}`)}
    </div>);
}

/**
 * Die Rechtstexte als eigener Bereich — mit Auswahl links und Text rechts.
 * Wird sowohl in der angemeldeten Anwendung als auch im Vorschaltfenster
 * verwendet, damit es nur eine Darstellung gibt.
 */
export function Rechtliches({ start = "impressum", eingebettet = false, flaeche = false }) {
  const [offen, setOffen] = useState(() => (RECHTSTEXTE.find((t) => t.id === start) || RECHTSTEXTE[0]).id);
  const inhalt = useRef(null);

  /* Beim Wechsel nach oben — sonst steht man mitten im neuen Text. */
  useEffect(() => { if (inhalt.current) inhalt.current.scrollTop = 0; }, [offen]);

  /* In der Anwendung (flaeche) die Texte als Karten mit Symbol und Pfeil (Designreferenz 42); das Rechtsfenster der
     Anmeldung behält die schlichte Liste. „Als PDF“ und „Bearbeiten“ der Referenz fehlen: Beides gibt es für die
     Rechtstexte nicht (sie kommen zur Bauzeit aus rechtliches/*.md). */
  const karten = flaeche && !eingebettet;
  if (karten) return (
    <div className="rechtsraster rechtsraster-karten">
      <nav aria-label="Rechtstexte" className="rechtskarten">
        {RECHTSTEXTE.map((t) => (
          <button key={t.id} type="button" onClick={() => setOffen(t.id)}
            aria-current={offen === t.id ? "page" : undefined}
            className={offen === t.id ? "rechtskarte an" : "rechtskarte"}>
            <span className="rechtskarte-kopf" aria-hidden="true">
              <span className="symbolfeld klein">§</span>
              <span className="rechtskarte-pfeil"><Icon n="pfeil-rechts" size={14} strokeWidth={2} /></span>
            </span>
            <b>{t.titel}</b>
            <small>{t.kurz}</small>
          </button>))}
        <ZurueckgehaltenHinweis />
      </nav>
      <div ref={inhalt} className="karte rechtsinhalt">
        <Rechtstext id={offen} />
      </div>
    </div>);

  return (
    <div style={{ display: "grid", gridTemplateColumns: eingebettet ? "1fr" : "minmax(0, 230px) minmax(0, 1fr)",
      gap: eingebettet ? 18 : 30, alignItems: "start" }}
      className={eingebettet ? undefined : "rechtsraster"}>
      <nav aria-label="Rechtstexte" style={{ display: "flex",
        flexDirection: eingebettet ? "row" : "column", flexWrap: "wrap", gap: 4,
        position: eingebettet ? undefined : "sticky", top: eingebettet ? undefined : (flaeche ? 128 : 12) }}>
        {RECHTSTEXTE.map((t) => (
          <button key={t.id} type="button" onClick={() => setOffen(t.id)}
            aria-current={offen === t.id ? "page" : undefined}
            style={{ textAlign: "left", padding: eingebettet ? "7px 12px" : "10px 14px",
              borderRadius: "var(--r, 12px)", border: `1px solid ${offen === t.id ? C.accent : "transparent"}`,
              background: offen === t.id ? C.accentLight : "transparent",
              color: offen === t.id ? C.accentDeep : C.dim, cursor: "pointer",
              fontSize: 13.5, fontWeight: offen === t.id ? 620 : 500, fontFamily: "inherit",
              lineHeight: 1.4 }}>
            {t.titel}
            {!eingebettet && (
              <span style={{ display: "block", fontSize: 11.5, color: offen === t.id ? C.accentDeep : C.dimmer,
                fontWeight: 400, marginTop: 2 }}>{t.kurz}</span>)}
          </button>))}
        <ZurueckgehaltenHinweis />
      </nav>
      <div ref={inhalt}
        className={flaeche ? "karte" : undefined}
        style={{ minWidth: 0, ...(flaeche ? { padding: "var(--pad-y, 24px) var(--pad-x, 24px)" } : {}) }}>
        <Rechtstext id={offen} />
      </div>
    </div>);
}

/**
 * Vorschaltfenster für die Anmeldeseite. Wer noch keinen Zugang hat, muss
 * an Impressum und Datenschutzerklärung herankommen — ohne sich anzumelden.
 */
export function RechtFenster({ start, onClose }) {
  const rahmen = useRef(null);
  useDialogFokus(rahmen, true, onClose, true);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="rechtfenster-titel"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 400, background: "var(--c-ueberlagerung, var(--v4-ueberlagerung))",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "4vh 16px", overflowY: "auto" }}>
      <div ref={rahmen} tabIndex={-1} className="karte"
        style={{ background: C.flaeche, borderRadius: "var(--r-gross, 18px)", maxWidth: 880, width: "100%",
          padding: "24px var(--pad-x, 26px) 32px", boxShadow: "var(--schatten-blatt, var(--v4-schatten-blatt))",
          outline: "none" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
          marginBottom: 20, gap: 16, flexWrap: "wrap" }}>
          <h2 id="rechtfenster-titel" style={{ fontSize: 18, fontWeight: 650, margin: 0 }}>Rechtliche Angaben</h2>
          <button type="button" onClick={onClose} aria-label="Schließen"
            style={{ border: `1px solid ${C.line}`, background: "transparent", cursor: "pointer",
              borderRadius: "var(--v4-r-klein)", padding: "4px 14px",
              minHeight: "max(44px, var(--v4-ziel, 44px))", minWidth: "max(44px, var(--v4-ziel, 44px))", fontSize: 13.5,
              color: C.dim, fontFamily: "inherit" }}>Schließen</button>
        </div>
        <Rechtliches start={start} />
      </div>
    </div>);
}

/**
 * Die Zeile unter der Anmeldung. Klein, aber ständig verfügbar — genau das
 * verlangt § 5 DDG.
 */
export function RechtLeiste({ onOeffnen, style }) {
  return (
    <nav aria-label="Rechtliche Hinweise" style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", justifyContent: "center",
      fontSize: 12.5, color: C.dimmer, ...style }}>
      {RECHTSTEXTE.map((t, i) => (
        <React.Fragment key={t.id}>
          {i > 0 && <span aria-hidden="true" style={{ opacity: .5 }}>·</span>}
          <button type="button" onClick={() => onOeffnen(t.id)}
            /* minHeight: Touch-Zielgröße >= 44px auch in .dicht (--v4-ziel ist dort 36px), WCAG 2.5.8 / Crystal 1.5 Mobile & Tablet. */
            style={{ background: "none", border: 0, padding: "4px 8px",
              minHeight: "max(44px, var(--v4-ziel, 44px))", minWidth: "max(44px, var(--v4-ziel, 44px))", cursor: "pointer",
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              color: C.dim, fontSize: 12.5, fontFamily: "inherit", textDecoration: "underline",
              textUnderlineOffset: 3 }}>{t.titel}</button>
        </React.Fragment>))}
    </nav>);
}

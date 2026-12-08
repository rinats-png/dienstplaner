/* ==========================================================================
   RECHTSTEXTE

   Impressum, Datenschutzerklärung, AGB, Auftragsverarbeitung und
   Verarbeitungsverzeichnis lagen als Markdown-Dateien im Ordner
   `rechtliches/` — richtig abgelegt, aber für niemanden erreichbar, der die
   Anwendung benutzt. Ein Impressum, das nur im Quelltext steht, erfüllt § 5
   DDG nicht: Es muss „leicht erkennbar, unmittelbar erreichbar und ständig
   verfügbar" sein.

   Bis RECHT-1a holte diese Datei die Entwürfe zur Bauzeit in das Bündel
   (`?raw`). Seitdem verweist sie auf die veröffentlichte Fassung der
   Website (siehe RECHTSTEXTE unten) — eine Quelle für beide Flächen.

   Warum kein Markdown-Paket? Weil hier fünf Textsorten vorkommen —
   Überschrift, Absatz, Liste, Tabelle, Trennlinie — und ein Paket dafür
   mehr Gewicht mitbringt als der ganze Rest dieser Datei. Der Zeichensatz
   ist bekannt, die Dateien liegen im selben Baum, und was nicht erkannt
   wird, erscheint als gewöhnlicher Absatz statt zu verschwinden.
   ========================================================================== */

import React, { useState, useEffect, useRef } from "react";
import { C } from "./farben.js";
import { Icon } from "./gestalt/icons.jsx";

import { WEBSITE_URL } from "./kontakt.js";

/* RECHT-1a (R-05, 2026-12-08): Die Anwendung zeigte die Arbeitsentwürfe aus rechtliches/ ohne Anmeldung — mit
   Platzhaltern statt Anbieter und in Teilen im Widerspruch zur veröffentlichten Fassung der Website. Seitdem verweist
   sie auf die eine veröffentlichte Fassung (Website), unmittelbar per Verweis. Die Entwürfe in rechtliches/ bleiben
   Arbeitsunterlagen und werden nicht mehr in das Bündel geholt. Das Verzeichnis der Verarbeitungstätigkeiten steht
   nicht mehr in der Liste: Die Website veröffentlicht es nicht, und wie es zu erhalten ist, ist nicht belegt (offene
   Frage im Prüfpaket RECHT-1a). */

/** Die Texte in der Reihenfolge, in der sie jemand vermutlich sucht. `adresse` ist die veröffentlichte Fassung. */
export const RECHTSTEXTE = [
  { id: "impressum", titel: "Impressum",
    kurz: "Anbieterkennzeichnung nach § 5 DDG", adresse: `${WEBSITE_URL}/impressum.html`,
    verweis: "Impressum öffnen",
    text: "# Impressum\n\nDie Anbieterkennzeichnung nach § 5 DDG gilt auch für diese Anwendung. "
      + "Sie steht auf unserer Website." },
  { id: "datenschutz", titel: "Datenschutzerklärung",
    kurz: "Information nach Artikel 13 DSGVO", adresse: `${WEBSITE_URL}/datenschutz.html`,
    verweis: "Datenschutzerklärung öffnen",
    text: "# Datenschutzerklärung\n\nDie Datenschutzerklärung für die Website und die Anwendung CENTRIC "
      + "steht auf unserer Website." },
  { id: "agb", titel: "Allgemeine Geschäftsbedingungen",
    kurz: "Vertragsbedingungen für die Nutzung", adresse: `${WEBSITE_URL}/agb.html`,
    verweis: "Geschäftsbedingungen öffnen",
    text: "# Allgemeine Geschäftsbedingungen\n\nDie Allgemeinen Geschäftsbedingungen stehen auf unserer "
      + "Website." },
  { id: "avv", titel: "Auftragsverarbeitung",
    kurz: "Vertrag nach Artikel 28 DSGVO mit Anlagen", adresse: `${WEBSITE_URL}/kontakt.html#av`,
    verweis: "AV-Unterlagen anfordern",
    text: "# Auftragsverarbeitung\n\nDen Vertrag zur Auftragsverarbeitung nach Artikel 28 DSGVO, das "
      + "Verzeichnis der technischen und organisatorischen Maßnahmen und die Liste der "
      + "Unterauftragsverarbeiter (derzeit Entwürfe) erhalten Betriebe auf Anforderung über die Kontaktseite "
      + "unserer Website. Echte Beschäftigtendaten gehören erst nach Abschluss der erforderlichen Vereinbarungen "
      + "in die Anwendung; bis dahin nutzen Sie einen Testbetrieb bitte nur mit erfundenen Daten." },
];

/** In der Zeile unter der Anmeldung direkte Verweise statt Rechtsfenster (RECHT-1a). */
export const DIREKT = ["impressum", "datenschutz"];

/** Enthält ein Text noch Beispieldaten? Dann muss das oben stehen. */
export const hatPlatzhalter = (t) => /\[BEISPIEL-|\[ZU_KLAEREN|Status:\s*ENTWURF/i.test(String(t || ""));
/* Legal-Revision 2026-11-07: offene Betreiberangaben ([ZU_KLAEREN …]) und der Entwurfsstatus zählen mit, sonst erschiene ein Entwurf ohne Warnhinweis. */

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
        background: C.flaecheStill, padding: "1px 5px", borderRadius: 4 }}>{treffer[2]}</code>);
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
        <div key={`t${aus.length}`} style={{ overflowX: "auto", margin: "0 0 20px",
          border: `1px solid ${C.lineSoft}`, borderRadius: "var(--v4-r-mittel)" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13.5 }}>
            {!ohneKopf && (
              <thead>
                <tr>{kopf.map((k, n) => (
                  <th key={n} style={{ textAlign: "left", padding: "10px 14px", fontWeight: 620,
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
      aus.push(<pre key={`pre${aus.length}`} style={{ margin: "0 0 18px", padding: "14px 16px",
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
  return (
    <div style={{ maxWidth: 760 }}>
      {hatPlatzhalter(eintrag.text) && (
        <div role="note" style={{ padding: "12px 16px", borderRadius: "var(--r, 12px)", marginBottom: 24,
          background: C.warnLight, border: `1px solid ${C.warn}44`, borderLeft: `3px solid ${C.warn}`,
          fontSize: 13.5, lineHeight: 1.6, color: C.text }}>
          <strong style={{ fontWeight: 640 }}>Entwurf — nicht veröffentlicht, nicht rechtlich geprüft.</strong>{" "}
          Offene Betreiberangaben (Firma, Anschrift, Register, Verträge, Fristen u. a.)
          stehen als Platzhalter in eckigen Klammern. Vor der Veröffentlichung sind
          sie zu ersetzen, der Text ist auf den tatsächlichen Produktivstand abzugleichen
          und rechtlich zu prüfen. Er ist keine Rechtsberatung.
        </div>)}
      {markdown(eintrag.text)}
      {eintrag.adresse && (
        <p><a href={eintrag.adresse} target="_blank" rel="noopener noreferrer">{eintrag.verweis}</a></p>)}
    </div>);
}

/**
 * Die Rechtstexte als eigener Bereich — mit Auswahl links und Text rechts.
 * Wird sowohl in der angemeldeten Anwendung als auch im Vorschaltfenster
 * verwendet, damit es nur eine Darstellung gibt.
 */
export function Rechtliches({ start = "impressum", eingebettet = false, flaeche = false }) {
  const [offen, setOffen] = useState(start);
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
      </nav>
      <div ref={inhalt} className="karte rechtsinhalt">
        <Rechtstext id={offen} />
      </div>
    </div>);

  return (
    <div style={{ display: "grid", gridTemplateColumns: eingebettet ? "1fr" : "230px 1fr",
      gap: eingebettet ? 18 : 30, alignItems: "start" }}
      className={eingebettet ? undefined : "rechtsraster"}>
      <nav aria-label="Rechtstexte" style={{ display: "flex",
        flexDirection: eingebettet ? "row" : "column", flexWrap: "wrap", gap: 4,
        position: eingebettet ? undefined : "sticky", top: eingebettet ? undefined : (flaeche ? 128 : 12) }}>
        {RECHTSTEXTE.map((t) => (
          <button key={t.id} type="button" onClick={() => setOffen(t.id)}
            aria-current={offen === t.id ? "page" : undefined}
            style={{ textAlign: "left", padding: eingebettet ? "7px 12px" : "10px 14px",
              borderRadius: "var(--r, 12px)", border: `1px solid ${offen === t.id ? C.accent + "55" : "transparent"}`,
              background: offen === t.id ? C.accentLight : "transparent",
              color: offen === t.id ? C.accentDeep : C.dim, cursor: "pointer",
              fontSize: 13.5, fontWeight: offen === t.id ? 620 : 500, fontFamily: "inherit",
              lineHeight: 1.4 }}>
            {t.titel}
            {!eingebettet && (
              <span style={{ display: "block", fontSize: 11.5, color: C.dimmer,
                fontWeight: 400, marginTop: 2 }}>{t.kurz}</span>)}
          </button>))}
      </nav>
      <div ref={inhalt}
        style={{ minWidth: 0, ...(flaeche ? { padding: "28px 32px 34px", background: C.flaeche,
          border: `1px solid ${C.line}`, borderRadius: "var(--r-gross, 18px)" } : {}) }}>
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

  useEffect(() => {
    const f = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", f);
    const vorher = document.activeElement;
    if (rahmen.current) rahmen.current.focus();
    return () => { window.removeEventListener("keydown", f); if (vorher) vorher.focus?.(); };
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Rechtliche Angaben"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 400, background: "var(--c-ueberlagerung, var(--v4-ueberlagerung))",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "4vh 16px", overflowY: "auto" }}>
      <div ref={rahmen} tabIndex={-1}
        style={{ background: C.flaeche, borderRadius: "var(--r-gross, 18px)", maxWidth: 880, width: "100%",
          padding: "26px 30px 34px", boxShadow: "var(--schatten-blatt, var(--v4-schatten-blatt))",
          border: `1px solid ${C.line}`,
          outline: "none" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
          marginBottom: 20, gap: 16 }}>
          <div style={{ fontSize: 18, fontWeight: 650 }}>Rechtliche Angaben</div>
          <button type="button" onClick={onClose} aria-label="Schließen"
            style={{ border: `1px solid ${C.line}`, background: "transparent", cursor: "pointer",
              borderRadius: "var(--v4-r-klein)", padding: "6px 12px", fontSize: 13.5, color: C.dim,
              fontFamily: "inherit" }}>Schließen</button>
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
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "center",
      fontSize: 12.5, color: C.dimmer, ...style }}>
      {RECHTSTEXTE.map((t, i) => {
        /* RECHT-1a (Betreiber 08.12.): Impressum und Datenschutzerklärung führen ohne Zwischenschritt direkt auf die
           veröffentlichte Fassung (§ 5 DDG: unmittelbar erreichbar); die übrigen Einträge öffnen weiter das Rechtsfenster. */
        const direkt = DIREKT.includes(t.id);
        const Ziel = direkt ? "a" : "button";
        const ziel = direkt ? { href: t.adresse, target: "_blank", rel: "noopener noreferrer" }
          : { type: "button", onClick: () => onOeffnen(t.id) };
        return (
        <React.Fragment key={t.id}>
          {i > 0 && <span aria-hidden="true" style={{ opacity: .5 }}>·</span>}
          <Ziel {...ziel}
            /* minHeight: WCAG 2.5.8 (24 px); beim Umbruch der Zeile (430 px) lagen die Ziele sonst zu dicht (axe, WP-33 Teil 3).
               inline-block, damit die Mindesthöhe auch für den Verweis gilt. */
            style={{ background: "none", border: 0, padding: "2px 4px", minHeight: 24, cursor: "pointer",
              display: "inline-block", color: C.dim, fontSize: 12.5, fontFamily: "inherit", textDecoration: "underline",
              textUnderlineOffset: 3 }}>{t.titel}</Ziel>
        </React.Fragment>); })}
    </div>);
}

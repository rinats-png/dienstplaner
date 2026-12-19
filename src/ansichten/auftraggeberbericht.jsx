/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { addDays } from "../regelwerk.js";
import { C } from "../farben.js";
import { Card, CardHead, Lab, Btn, Inp, Sel, Field, H1, Leer } from "../ui/bausteine.jsx";
import { heute, fLang, fKurz } from "../lib/datum.js";
import { zahl } from "../lib/format.js";
import { Erklaerkasten } from "../gestalt/bausteine.jsx";
import { Kennzahlen, Leitraster } from "../gestalt/ansichten.jsx";
import { UebersichtStil } from "../komponenten/uebersichten.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { darf } from "../lib/berechtigung.js";
import { uebergabenVon, darfEinheit } from "../lib/fachlogik.js";
import { anzahlWort } from "../lib/rollen.js";
import { auftraggeberBericht } from "../lib/auftraggeber.js";


/* ==========================================================================
   BERICHT AN DEN AUFTRAGGEBER
   Was nach außen darf, in einer Fassung zum Weitergeben.
   ========================================================================== */
export function Auftraggeberbericht({ sitz, akt }) {
  const m = sitz.mandant;
  const alleEinheiten = darf(sitz, "plan.edit.all");
  const einheiten = useMemo(
    () => (alleEinheiten ? m.einheiten : m.einheiten.filter((x) => x && x.id && darfEinheit(sitz, x.id))),
    [alleEinheiten, m.einheiten, sitz]
  );
  const [von, setVon] = useState(addDays(heute(), -30));
  const [bis, setBis] = useState(heute());
  const [einheit, setEinheit] = useState(() => (einheiten[0] ? einheiten[0].id : ""));
  const [anmerkung, setAnmerkung] = useState("");
  const aktiveEinheit = einheiten.some((x) => x.id === einheit) ? einheit : (einheiten[0] ? einheiten[0].id : "");
  const b = useMemo(() => (aktiveEinheit ? auftraggeberBericht(m, von, bis, aktiveEinheit) : null),
    [m, von, bis, aktiveEinheit]);
  const e = einheiten.find((x) => x.id === aktiveEinheit);
  /* Wie viele Übergaben es im Zeitraum überhaupt gibt — die Antwort auf
     „warum steht hier nichts". */
  const uebergabenImZeitraum = uebergabenVon(m)
    .filter((u) => u && u.datum >= von && u.datum <= bis).length;

  const alsText = () => {
    if (!b) return "";
    const anm = anmerkung.trim();
    return [
      `Leistungsnachweis ${m.name}`,
      e ? `${m.einheitLabel || "Einheit"}: ${e.name}` : "",
      `Zeitraum: ${fLang(b.von)} bis ${fLang(b.bis)}`,
      "",
      `Besetzung vollständig an ${b.vollstaendig} von ${b.tage} Tagen` +
        (b.quote !== null ? ` (${b.quote} %)` : "") +
        (b.ohneGrundlage ? ` · ${b.ohneGrundlage} ${b.ohneGrundlage === 1 ? "Tag" : "Tage"} ohne festgelegten Bedarf (nicht bewertet)` : "") +
        (b.betriebsweit ? " — Betrieb gesamt; die Mindestbesetzung ist je Dienstart hinterlegt, nicht je Einheit" : ""),
      `Dienste aus ${e ? e.name : "der Einheit"}: ${b.diensteEinheit}` +
        (b.tageOhneEinheit ? ` · ${b.tageOhneEinheit} Tage ohne Dienst aus dieser Einheit` : ""),
      "",
      ...(b.eintraege.length ? ["Besondere Vorkommnisse:", ""] : ["Keine besonderen Vorkommnisse."]),
      ...b.eintraege.map((z) => `${fKurz(z.datum)}${z.dienst ? `  ${z.dienst}` : ""}  ${z.vorkommnis}`),
      /* Die Anmerkung steht unter eigener Überschrift, nicht zwischen den
         Vorkommnissen. Ein Nachweis verliert seinen Wert, sobald sich
         Erfasstes und nachträglich Geschriebenes nicht mehr unterscheiden
         lassen. */
      ...(anm ? ["", "Anmerkung des Betriebs (nachträglich erfasst):", "", anm] : []),
      "",
      "———",
      "Erstellt mit CENTRIC. Personenbezogene Angaben sind nicht enthalten.",
      "Vorkommnisse stammen aus den Schichtübergaben des Zeitraums.",
    ].filter((x) => x !== null).join("\n");
  };

  const kopieren = async () => {
    try { await navigator.clipboard.writeText(alsText()); akt.melden("Bericht kopiert."); }
    catch { akt.melden("Kopieren nicht möglich. Bitte „Herunterladen“ verwenden."); }
  };
  const herunterladen = () => {
    const blob = new Blob([alsText()], { type: "text/plain;charset=utf-8" });
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = u; a.download = `leistungsnachweis-${von}-${bis}.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
  const blatt = b ? alsText().split("\n") : [];

  /* Designreferenz 35 (W4-Abgleich): Kopieren und Herunterladen im Seitenkopf (Herunterladen als dunkle Kopfpille mit
     Symbol), Vorschau als Blatt mit Titelzeile. Der Text ist derselbe wie beim Kopieren und Herunterladen (alsText). */
  return (
    <div>
      {/* W155/W156 (Design 35): Zeitraum und Einheit stehen wie in der Referenz im Seitenkopf vor Kopieren und
          Herunterladen — dieselben Felder mit sichtbarer Beschriftung (Pillen mit Auswahl gäbe es nur mit neuem Zustand). */}
      <H1 rubrik="Auswertung"
        right={<div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <Field label="Von" style={{ width: 150 }}><Inp type="date" value={von}
            onChange={(ev) => setVon(ev.target.value)} /></Field>
          <Field label="Bis" style={{ width: 150 }}><Inp type="date" value={bis}
            onChange={(ev) => setBis(ev.target.value)} /></Field>
          <Field label={m.einheitLabel || "Einheit"} style={{ width: 170 }}>
            <Sel value={aktiveEinheit} onChange={(ev) => setEinheit(ev.target.value)}>
              {einheiten.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>))}</Sel></Field>
          {b && <>
            <Btn onClick={kopieren}>Kopieren</Btn>
            <Btn kind="primary" onClick={herunterladen}><Icon n="export" size={16} />Herunterladen</Btn></>}</div>}
        sub="Ein Blatt zum Weitergeben an den Auftraggeber: Wie zuverlässig war die Besetzung im Zeitraum, und was ist vorgefallen? Ohne Namen, ohne interne Aufgaben, ohne Krankmeldungen — ein Auftraggeber bekommt Nachweis, keine Personalakte.">
        Leistungsnachweis</H1>

      {!b && (
        <Card><Leer titel="Keine Einheit verfügbar"
          text="Für diesen Zugang ist keine Einheit freigegeben oder angelegt — deshalb lässt sich kein Leistungsnachweis erstellen." /></Card>)}

      {b && (<>
        <Kennzahlen min={180} kacheln={[
          { label: "Zeitraum", wert: zahl(b.tage), einheit: "Tage", sub: `${fKurz(b.von)} bis ${fKurz(b.bis)}` },
          { label: "Vollständig besetzt", wert: `${zahl(b.vollstaendig)}`, einheit: `/ ${zahl(b.tage)}`, ton: "ok",
            sub: `Tage${b.ohneGrundlage ? ` · ${zahl(b.ohneGrundlage)} ohne festgelegten Bedarf (nicht bewertet)` : ""}${b.betriebsweit ? " · Betrieb gesamt" : ""}` },
          { label: "Deckungsquote", wert: b.quote === null ? "—" : `${b.quote} %`,
            ton: b.quote === null ? undefined : b.quote >= 95 ? "ok" : "warn",
            sub: (b.quote === null ? "Bedarf nicht festgelegt" : b.quote >= 98 ? "sehr gut" : b.quote >= 95 ? "gut" : "mit Lücken")
              + (b.betriebsweit ? " · Mindestbesetzung gilt je Dienstart, nicht je Einheit" : "") },
          { label: `Dienste aus ${e ? e.name : "der Einheit"}`, wert: zahl(b.diensteEinheit),
            sub: b.tageOhneEinheit ? `${zahl(b.tageOhneEinheit)} Tage ohne Dienst aus dieser Einheit` : "an jedem Tag im Dienst" },
          { label: "Vorkommnisse", wert: zahl(b.eintraege.length), ton: b.eintraege.length ? "warn" : "ok",
            sub: "aus den Übergaben" }]} />

        {/* W156: Vorschau so hoch wie die Seitenspalte (Referenz: Blatt bis zum unteren Rand). */}
        <Leitraster seiteBreite={370} style={{ alignItems: "stretch" }}
          haupt={<>
        <Card style={{ flex: 1, display: "grid", gridTemplateRows: "auto 1fr" }}>
          <CardHead right={<span className="zuschlag-pille">Textblatt</span>}>Vorschau</CardHead>
          <div className="nachweis-blatt">
            <h2>{blatt[0]}</h2>
            <pre style={{ margin: 0, fontSize: 13, lineHeight: 1.65, whiteSpace: "pre-wrap", fontFamily: "inherit",
              color: C.text }}>{blatt.slice(1).join("\n").replace(/^\n+/, "")}</pre>
          </div>
        </Card>

          </>}
          seite={<>
        {/* Woher die Vorkommnisse kommen — und was zu tun ist, wenn keine
            da sind. Ohne diesen Hinweis wirkt ein leerer Nachweis wie ein
            Fehler der Anwendung. */}
        {/* Referenz 35: als dunkle Karte (Bausteine aus komponenten/uebersichten.jsx); Wortlaut unverändert. */}
        <UebersichtStil />
        <section className="uv-k dunkel" aria-label="Abgeleitet, nicht geschrieben" style={{ marginBottom: 16, fontSize: 13.5, lineHeight: 1.55 }}>
          <div className="uv-kopf">
            <span className="uv-chip" aria-hidden="true"><Icon n="schild" size={18} /></span>
            <div><h2>Abgeleitet, nicht geschrieben</h2></div>
          </div>
          <div>
            <b>Der Nachweis wird nicht geschrieben, sondern abgeleitet.</b>{" "}
            Die Besetzungszahlen kommen aus dem Plan, die Vorkommnisse ausschließlich aus dem
            Feld „Vorkommnis" der abgeschlossenen Schichtübergaben. Das ist Absicht: Was einem
            Auftraggeber als Nachweis vorgelegt wird, soll niemand nachträglich hineinschreiben
            können.
            <div style={{ marginTop: 10 }}>
              {uebergabenImZeitraum === 0
                ? <>Im gewählten Zeitraum ist <b>keine einzige Übergabe</b> erfasst —
                    deshalb steht hier nichts. Erfasst werden sie unter <b>Übergabe</b>.</>
                : <>Im Zeitraum sind {anzahlWort(uebergabenImZeitraum, "Übergabe")} erfasst,
                    davon {zahl(b.eintraege.length)} mit einem Vorkommnis.</>}
            </div>
          </div>
        </section>

        {/* Freie Anmerkung — bewusst getrennt, bewusst nicht gespeichert. */}
        <Card>
          <CardHead right={<Lab>freiwillig</Lab>}>Eigene Anmerkung</CardHead>
          <div style={{ padding: "16px var(--pad-x) 20px" }}>
            <textarea className="inp" rows={3} value={anmerkung} aria-label="Eigene Anmerkung zum Nachweis"
              placeholder="Zum Beispiel: Hinweis auf eine Absprache, eine geplante Maßnahme, eine Einordnung."
              onChange={(ev) => setAnmerkung(ev.target.value)} />
            <div style={{ fontSize: 12.5, color: C.dim, marginTop: 10, lineHeight: 1.55 }}>
              Erscheint im Nachweis unter eigener Überschrift und ausdrücklich als nachträglich
              erfasst — getrennt von den Vorkommnissen aus den Übergaben. Sie wird nicht
              gespeichert, sondern gilt nur für dieses eine Blatt.
            </div>
          </div>
        </Card>

        <Erklaerkasten>
          Nicht enthalten sind Namen, Stundenkonten, Krankmeldungen und die internen
          Felder der Übergabe. Wer einem Auftraggeber mehr geben will, sollte es
          bewusst tun — nicht, weil eine Ausgabe es versehentlich mitliefert.
          <div style={{ marginTop: 10 }}>
            Zur Einordnung der Zahlen: Besetzung und Deckungsquote gelten für den
            gesamten Betrieb, nicht für die oben gewählte {m.einheitLabel || "Einheit"} —
            die Mindestbesetzung ist je Dienstart hinterlegt, nicht je{" "}
            {m.einheitLabel || "Einheit"}. Die Auswahl oben grenzt die Vorkommnisse ein,
            nicht die Besetzungszahlen.
          </div>
        </Erklaerkasten>
          </>} />
      </>)}
    </div>);
}

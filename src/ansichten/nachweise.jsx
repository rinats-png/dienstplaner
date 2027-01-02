/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo, useState } from "react";
import { nachweisLage, nachweisStand } from "../lib/fachlogik.js";
import { imDienst, NACHWEIS_VORLAUF } from "../../server/lib/fachpruefung.mjs";
import { heute, fDatum } from "../lib/datum.js";
import { H1, Seg, Card, Leer, Pill, Btn, Avatar } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { Kennzahlen } from "../gestalt/ansichten.jsx";
import { C } from "../farben.js";
import { darf } from "../lib/berechtigung.js";
import { letzteNachweisErinnerung, ERINNERUNG_SPERRE_TAGE } from "../lib/nachweiserinnerung.js";
import { s34aAktiv, s34aBranche } from "../../server/lib/s34a.mjs";
import { Bewachung34a } from "./s34a.jsx";

/* =============================== NACHWEISE ============================== */
export function Nachweise({ sitz, akt }) {
  const m = sitz.mandant;
  const nl = useMemo(() => nachweisLage(m), [m]);
  const [f, setF] = useState("alle");
  const alleZeilen = useMemo(() => m.personen.filter((p) => imDienst(p, heute()))
    .flatMap((p) => (p.qualifikationen || []).map((q) => ({ person: p, ...nachweisStand(m, p, q) })))
    .filter((x) => x.qual), [m]);
  const gezeigt = useMemo(() => alleZeilen.filter((x) => f === "alle" ? true
    : f === "kritisch" ? (x.stand === "abgelaufen" || x.stand === "fehlt")
    : f === "bald" ? x.stand === "laeuft_ab" : x.stand === "gueltig")
    .sort((a, b) => (a.tage === undefined ? 9e9 : a.tage) - (b.tage === undefined ? 9e9 : b.tage)), [alleZeilen, f]);
  const gueltigAnzahl = useMemo(() => alleZeilen.filter((x) => x.stand === "gueltig").length, [alleZeilen]);

  return (
    <div className="plan-kompakt nw-kompakt">
      <H1 rubrik="Personal"
        sub="Sachkunde, Erste Hilfe, Führungszeugnis und Fahrerlaubnis laufen ab. Ein abgelaufener Nachweis zählt für die Besetzung nicht mehr mit — die Prüfung schlägt an, bevor jemand ohne gültige Qualifikation im Dienst steht.">
        Nachweise</H1>

      <Kennzahlen min={190} kacheln={[
        { label: "Abgelaufen", wert: nl.abgelaufen.length, ton: nl.abgelaufen.length ? "danger" : "ok",
          hervor: nl.abgelaufen.length ? "danger" : undefined, sub: "zählen nicht mehr für die Besetzung" },
        { label: "Laufen bald ab", wert: nl.bald.length, ton: nl.bald.length ? "warn" : "ok",
          sub: `in den nächsten ${NACHWEIS_VORLAUF} Tagen` },
        { label: "Fehlen", wert: nl.fehlt.length, ton: nl.fehlt.length ? "warn" : "ok", sub: "pflichtig, aber nicht hinterlegt" },
        { label: "Gültig", wert: gueltigAnzahl, ton: "ok" }]} />

      {(s34aAktiv(m) || s34aBranche(m.branche)) && <Bewachung34a sitz={sitz} akt={akt} />}

      {/* W155 (Design 24): Filter in der Listenkarte, darunter die Liste als Tabelle Person / Nachweis / Stand wie die
          Referenz — dieselben Zeilen, Texte und Knöpfe wie vorher; bis 480 px stapelt raster-stapel jede Zeile (WP-35). */}
      <Card>
        <div style={{ padding: "18px 22px 10px" }}>
          <Seg value={f} onChange={setF} options={[{ id: "alle", label: "Alle" },
            { id: "kritisch", label: `Kritisch · ${nl.abgelaufen.length + nl.fehlt.length}` },
            { id: "bald", label: `Bald · ${nl.bald.length}` }, { id: "gueltig", label: "Gültig" }]} />
        </div>
        {gezeigt.length === 0
          ? <Leer titel="Nichts in dieser Kategorie" text="Wechsle den Filter, um andere Nachweise zu sehen." />
          : (
          <Scrollbereich label="Nachweise, Tabelle mit Person, Nachweis und Stand" style={{ padding: "0 12px 12px" }}>
          <table className="raster raster-stapel" style={{ minWidth: 640 }}>
            <thead><tr>{["Person", "Nachweis", "Stand", ""].map((h, i) => (
              <th key={i} style={{ background: "transparent", textAlign: i === 3 ? "right" : "left" }}>{h || <span className="nurLeser">Aktionen</span>}</th>))}</tr></thead>
            <tbody>{gezeigt.slice(0, 60).map((x, i) => {
              const tone = x.stand === "abgelaufen" ? "danger" : x.stand === "laeuft_ab" ? "warn"
                : x.stand === "fehlt" ? "warn" : "ok";
              const letzte = darf(sitz, "staff.edit") && x.stand !== "gueltig"
                ? letzteNachweisErinnerung(m, x.person.id, x.qual.id) : null;
              return (
                <tr key={i} className="row">
                  <td>
                    <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <span style={{ width: 4, height: 26, borderRadius: "var(--v4-r-pille)", flexShrink: 0,
                        background: tone === "danger" ? C.danger : tone === "warn" ? C.warn : "transparent" }} />
                      <Avatar person={x.person} size="sm" style={{ width: 26, height: 26, fontSize: 10 }} />
                      <span style={{ fontSize: 14, fontWeight: 550 }}>{x.person.nachname}, {x.person.vorname}</span>
                    </span></td>
                  <td data-label="Nachweis" style={{ fontSize: 13.5, color: C.dim }}>{x.qual.name}</td>
                  <td data-label="Stand">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <Pill size="sm" tone={tone}>
                        {x.stand === "abgelaufen" ? `abgelaufen ${fDatum(x.ablauf)}`
                          : x.stand === "laeuft_ab" ? `noch ${x.tage} Tage`
                          : x.stand === "fehlt" ? (x.nurStatus ? "nicht bestätigt" : "nicht hinterlegt")
                          : x.nurStatus ? "liegt vor"
                          : x.unbefristet ? "unbefristet" : `bis ${fDatum(x.ablauf)}`}</Pill>
                      {x.datei && <Pill size="sm">Datei hinterlegt</Pill>}
                      {x.nurStatus && <Pill size="sm">nur Status</Pill>}
                      {letzte && <Pill size="sm">erinnert {fDatum(letzte.datum)}</Pill>}
                    </span></td>
                  <td style={{ textAlign: "right" }}>
                    {/* Warnweg zur Person: Mitteilung im Postfach (src/lib/nachweiserinnerung.js), höchstens einmal je Woche. */}
                    {darf(sitz, "staff.edit") && x.stand !== "gueltig" && !(sitz.person && x.person.id === sitz.person.id) && (
                      <Btn size="sm" kind="quiet" style={{ marginRight: 6 }}
                        disabled={!!(letzte && letzte.gesperrt)}
                        title={letzte && letzte.gesperrt ? `Erinnerung am ${fDatum(letzte.datum)} gesendet — nächste nach ${ERINNERUNG_SPERRE_TAGE} Tagen` : undefined}
                        aria-label={`${x.person.vorname} ${x.person.nachname} an ${x.qual.name} erinnern`}
                        onClick={() => akt.erinnereNachweis(x.person.id, x.qual.id)}>Erinnern</Btn>)}
                    {darf(sitz, "staff.edit") && (!x.qual.s34a || !s34aAktiv(m) || darf(sitz, "org.edit")) && (
                      <Btn size="sm" onClick={() => akt.oeffneNachweis(x.person.id, x.qual.id)}>
                        {x.nurStatus ? (x.stand === "gueltig" ? "Ändern" : "Bestätigen")
                          : x.stand === "gueltig" && x.unbefristet ? "Ansehen" : "Erneuern"}</Btn>)}</td>
                </tr>);
            })}</tbody>
          </table>
          </Scrollbereich>)}
        {gezeigt.length > 60 && <div style={{ padding: "0 22px 16px", fontSize: 12.5, color: C.dim }}>
          60 von {gezeigt.length} Nachweisen angezeigt — die dringendsten zuerst.</div>}
      </Card>
    </div>);
}

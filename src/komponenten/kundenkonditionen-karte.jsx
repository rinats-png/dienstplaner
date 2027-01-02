/* Crystal 1.5 Lesekarte: Aktive Konditionen & Ablaufhinweise für die Leitung / Vertragsinhaber (W62-RABATTE-AKTIONEN).
   Strikte Mandantentrennung serverseitig; versteckt bei keinen Konditionen bzw. 404/403 gracefully.
   Keine Inline-Stile, keine Farb-Literale. */
import { useState, useEffect } from "react";
import * as SP from "../speicher.js";
import { Card, CardHead, Pill } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { PAKETE } from "../stufen.js";
import { kanonischesPaket } from "../../server/lib/paketstand.mjs";
import "../crystal15/rabatte.css";

const ART_LABEL = {
  prozentnachlass: "Rabatt",
  freimonate: "Freimonate",
  aktionspaket: "Aktionspaket",
  kiGuthaben: "KI-Guthaben",
  erweiterung: "Erweiterung",
};

const BEREICH_LABEL = {
  grundtarif: "Grundtarif",
  gesamt: "Gesamt",
  paket: "Branchenpakete",
};

export function paketAnzeigename(paketId) {
  const kanonisch = kanonischesPaket(paketId);
  const treffer = PAKETE.find((p) => p.id === kanonisch);
  if (treffer) return treffer.name;
  return typeof paketId === "string" && paketId
    ? paketId.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    : String(paketId || "");
}

const STUFE_TON = (stufe) => (stufe <= 0 ? "danger" : stufe <= 1 ? "danger" : stufe <= 7 ? "warn" : "accent");

export function konditionText(k) {
  if (k.art === "prozentnachlass") {
    return `${k.prozent} % Nachlass auf ${BEREICH_LABEL[k.anwendungsbereich] || k.anwendungsbereich}`;
  }
  if (k.art === "freimonate") {
    return `${k.anzahlMonate} Freimonat${k.anzahlMonate === 1 ? "" : "e"} ab ${k.startMonat} (${k.verbleibend ?? k.anzahlMonate} offen)`;
  }
  if (k.art === "aktionspaket") {
    return `${paketAnzeigename(k.paketId)} kostenlos (Inklusivplatz bleibt unberührt)`;
  }
  if (k.art === "kiGuthaben") {
    const rest = k.verbleibend ?? Math.max(0, (k.kontingent || 0) - (k.verbraucht || 0));
    return `${rest} von ${k.kontingent} Einheiten verfügbar`;
  }
  if (k.art === "erweiterung") {
    const teile = [];
    if (k.zusatzPlaner > 0) teile.push(`+${k.zusatzPlaner} Planer`);
    if (k.zusatzStandorte > 0) teile.push(`+${k.zusatzStandorte} Standort${k.zusatzStandorte === 1 ? "" : "e"}`);
    return teile.join(", ") || "Zusatzkontingent";
  }
  return k.art;
}

export function KundenKonditionenKarte({ sitz, demo = false }) {
  const istDemo = demo === true || !!(sitz && sitz.demo === true)
    || (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()?.demo === true);
  const berechtigt = !istDemo && !!sitz && sitz.rolle !== "betreiber" && !!sitz.mandant
    && (darf(sitz, "org.edit") || ["leitung", "kunde"].includes(sitz.zugangRolle));

  const [daten, setDaten] = useState(null);

  useEffect(() => {
    if (!berechtigt || !SP.angemeldet()) return;
    let aktiv = true;
    SP.kundenKonditionenLesen()
      .then((res) => { if (aktiv && res) setDaten(res); })
      .catch(() => { /* graceful: bei Fehler oder 404 versteckt bleiben */ });
    return () => { aktiv = false; };
  }, [berechtigt]);

  const konditionen = (daten && Array.isArray(daten.konditionen)) ? daten.konditionen : [];
  const hinweise = (daten && Array.isArray(daten.benachrichtigungen)) ? daten.benachrichtigungen : [];

  if (!berechtigt || (konditionen.length === 0 && hinweise.length === 0)) return null;

  const hinweisZuKondition = (id) => hinweise
    .filter((h) => h.konditionId === id)
    .sort((a, b) => a.stufe - b.stufe)[0] || null;

  return (
    <Card className="c15-glas c15-rab-card-kunde" data-c15-reflex="6">
      <CardHead>Aktive Konditionen &amp; Aktionen</CardHead>
      <div className="c15-rab-liste">
        {konditionen.map((k) => {
          const h = hinweisZuKondition(k.id);
          return (
            <div key={k.id} className="c15-rab-zeile">
              <div className="c15-rab-zeile-info">
                <div className="c15-rab-zeile-kopf">
                  <Pill size="sm" tone="ok">{ART_LABEL[k.art] || k.art}</Pill>
                  {h && (
                    <Pill size="sm" tone={STUFE_TON(h.stufe)}>
                      {h.stufe <= 0 ? "abgelaufen" : `läuft in ${h.tageVerbleibend} Tag${h.tageVerbleibend === 1 ? "" : "en"} ab`}
                    </Pill>
                  )}
                </div>
                <span className="c15-rab-titel">{konditionText(k)}</span>
                <span className="c15-rab-meta">
                  Gültig {k.gueltigAb}{k.gueltigBis ? ` bis ${k.gueltigBis}` : " (unbefristet)"}
                </span>
              </div>
            </div>
          );
        })}
        {hinweise.filter((h) => !konditionen.some((k) => k.id === h.konditionId)).map((h) => (
          <div key={h.id} className="c15-rab-zeile">
            <div className="c15-rab-zeile-info">
              <div className="c15-rab-zeile-kopf">
                <Pill size="sm" tone={STUFE_TON(h.stufe)}>
                  {h.stufe <= 0 ? "abgelaufen" : `noch ${h.tageVerbleibend} Tag${h.tageVerbleibend === 1 ? "" : "e"}`}
                </Pill>
                <span className="c15-rab-titel">{h.titel}</span>
              </div>
              <span className="c15-rab-meta">{h.text}</span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

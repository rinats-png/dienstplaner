/* ==========================================================================
   BETREIBERKONSOLE: ZUGÄNGE EINES DATENRAUMS (17.12.2026)

   Lücke: Der Server liefert dem Betreiber die Zugänge jedes Datenraums (GET /api/zugaenge-uebersicht?bestand=…, nur
   Betreibersitzung, ohne Codes und Prüfsummen) und sperrt sie über die gekürzte Kennung (POST /api/zugang-sperren, nur mit
   frischer Anmeldung). Die Konsole zeigte das nur für den Raum der Sitzung (Demozugänge). Bei einem Selbststart oder einem über
   „Neuer Mandant“ angelegten Betrieb stand nur die Zahl der Zugänge da — ein verlorener oder überzähliger Code ließ sich
   nicht finden und nicht sperren.

   Diese Karte hängt unter jedem solchen Eintrag: „Zugänge anzeigen“ lädt erst auf Knopfdruck (jeder Abruf zählt gegen die
   Bremse des Servers). Datensparsam: Rolle, Betrieb, gekürzte Kennung, Anlage- und Ablauftag, Zustand — keine Namen der
   Personen. Der Zugang der eigenen Sitzung ist markiert und nicht sperrbar (der Server weist ihn zusätzlich ab). Sperren
   fragt zuvor nach; die Antwort des Servers (auch „frisch anmelden“) steht im Wortlaut an der Karte.
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { ROLLEN } from "../lib/rollen.js";
import { Btn, Pill, Laden } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fKurz } from "../lib/datum.js";

const rolleText = (id) => (ROLLEN.find((r) => r.id === id) || {}).label || String(id || "ohne Rolle");
const tag = (iso) => (typeof iso === "string" && iso.length >= 10 ? fKurz(iso.slice(0, 10)) : "");

/** Satz zum Sperren: nennt Rolle und Kennung, nie einen Namen. */
export const sperrFrage = (z) => `Diesen Zugang sperren?\n\n${rolleText(z.rolle)} · Betrieb ${z.betrieb ?? 0}\nKennung ${z.kennung}\n\n`
  + "Der Code führt danach ins Leere, laufende Sitzungen enden. Der Eintrag bleibt gesperrt stehen.";

/**
 * Zeilen der Karte aus der Antwort des Servers: gesperrte zuletzt, sonst nach Anlage; ohne Namen.
 * @param {{ zugaenge?: any[] }|null} daten
 */
export function zugangsZeilen(daten) {
  const liste = Array.isArray(daten && daten.zugaenge) ? daten.zugaenge : [];
  return liste.map((z) => ({ kennung: String(z.kennung), rolle: z.rolle || null, betrieb: z.betrieb ?? 0, demo: !!z.demo,
    gesperrt: !!z.gesperrt, eigen: !!z.eigen, angelegt: z.angelegt || null, laeuftAb: z.laeuftAb || null }))
    .sort((a, b) => Number(a.gesperrt) - Number(b.gesperrt));
}

/**
 * Sperren einer Kennung: Rückfrage, Aufruf, Ergebnis als Satz. Wirft nie; ein Fehler des Servers steht im Wortlaut im Ergebnis.
 * @returns {Promise<{ abgebrochen: true }|{ hinweis?: string, fehler?: string }>}
 */
export async function sperrAblauf(api, z, frage) {
  if (!frage(sperrFrage(z))) return { abgebrochen: true };
  try {
    const r = await api.zugangSperren({ kennung: z.kennung });
    if (!r || !r.gesperrt) return { fehler: "Kein Zugang gesperrt — vielleicht war er schon gesperrt." };
    return { hinweis: `Zugang ${z.kennung} (${rolleText(z.rolle)}) gesperrt · ${r.sitzungenBeendet || 0} Sitzungen beendet.` };
  } catch (e) { return { fehler: String((e && e.message) || "Der Zugang konnte nicht gesperrt werden.") }; }
}

/**
 * @param {{ raum: string, api?: { zugaengeUebersicht: (raum: string) => Promise<any>, zugangSperren: (a: any) => Promise<any>, zugangsdaten?: () => any },
 *           frage?: (text: string) => boolean, demo?: boolean }} props
 */
export function RaumZugaenge({ raum, api = SP, frage = (t) => window.confirm(t), demo = false }) {
  const istDemo = demo === true
    || (!!api && typeof api.zugangsdaten === "function" && api.zugangsdaten()?.demo === true)
    || (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()?.demo === true);
  const [offen, setOffen] = useState(false);
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [hinweis, setHinweis] = useState(null);
  const [laeuft, setLaeuft] = useState(null);

  const laden = async () => {
    if (istDemo) return;
    setFehler(null);
    try { setDaten(await api.zugaengeUebersicht(raum)); }
    catch (e) { setFehler(String((e && e.message) || "Die Übersicht konnte nicht geladen werden.")); setDaten((d) => d || { zugaenge: [] }); }
  };
  if (istDemo) return null;
  const umschalten = async () => {
    if (offen) { setOffen(false); return; }
    setOffen(true); setHinweis(null);
    await laden();
  };
  const sperren = async (z) => {
    setLaeuft(z.kennung); setFehler(null); setHinweis(null);
    try {
      const r = await sperrAblauf(api, z, frage);
      if (r.abgebrochen) return;
      await laden();   // die Liste zeigt, was wirklich gilt; erst danach steht der Satz zum Ergebnis
      setFehler((f) => r.fehler || f); setHinweis(r.hinweis || null);
    } finally { setLaeuft(null); }
  };

  const zeilen = zugangsZeilen(daten);
  return (
    <div data-raum-zugaenge={raum} style={{ marginTop: 12 }}>
      <Btn size="sm" kind="quiet" onClick={umschalten} aria-expanded={offen}>{offen ? "Zugänge ausblenden" : "Zugänge anzeigen"}</Btn>
      {offen && (
        <div style={{ marginTop: 10, border: `1px solid ${C.lineSoft}`, borderRadius: "var(--v4-r-klein)" }}>
          {fehler && <div role="alert" style={{ padding: "10px 14px", fontSize: 13, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
          {hinweis && <div role="status" style={{ padding: "10px 14px", fontSize: 13, color: C.text, lineHeight: 1.5 }}>{hinweis}</div>}
          {daten === null ? <Laden zeilen={2} text="Zugänge werden geladen …" />
            : zeilen.length === 0 ? (!fehler && <div style={{ padding: "12px 14px", fontSize: 13, color: C.dim }}>In diesem Datenraum gibt es keine Zugänge.</div>)
              : zeilen.map((z, i) => (
                <div key={z.kennung} style={{ padding: "10px 14px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap",
                  borderTop: i || fehler || hinweis ? `1px solid ${C.lineSoft}` : "none", opacity: z.gesperrt ? 0.55 : 1 }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 14, fontWeight: 600 }}>
                      {rolleText(z.rolle)}
                      {z.demo && <Pill size="sm">Demo</Pill>}
                      {z.eigen && <Pill size="sm" tone="ok">diese Sitzung</Pill>}
                      {z.gesperrt && <Pill size="sm">gesperrt</Pill>}
                    </div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4, overflowWrap: "anywhere" }}>
                      Kennung <code style={{ ...NUM }}>{z.kennung}</code> · Betrieb {z.betrieb}
                      {z.angelegt ? ` · angelegt ${tag(z.angelegt)}` : ""}{z.laeuftAb ? ` · läuft ab ${tag(z.laeuftAb)}` : ""}
                    </div>
                  </div>
                  <Btn size="sm" kind="danger" disabled={laeuft !== null || z.gesperrt || z.eigen}
                    title={z.eigen ? "Der eigene Zugang lässt sich nicht sperren." : undefined} onClick={() => sperren(z)}>
                    {laeuft === z.kennung ? "Wird gesperrt …" : z.gesperrt ? "Gesperrt" : "Sperren"}</Btn>
                </div>))}
        </div>)}
    </div>);
}

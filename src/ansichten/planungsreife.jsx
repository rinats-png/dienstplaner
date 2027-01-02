/* WP-I6: Anzeige der Planungsreife (Pruefliste vor dem Planen).
   Der Rechenkern (server/lib/engine/planungsreife.mjs) liefert nur Kennungen;
   Namen werden erst hier aus dem Bestand aufgeloest. */
import { planungsreife } from "../engine/planungsreife.js";
import { C } from "../farben.js";
import { Icon } from "../gestalt/icons.jsx";
import { Btn } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { reifePunkteFuerAnzeige, reifeUrteilMitKonfig, sprungAusfuehren } from "../lib/planungsreife-konfig.js";
import "../crystal15/automatisierung-ui.css";

const tageImMonat = (j, mon) => new Date(Date.UTC(j, mon, 0)).getUTCDate();

/** Rechnet die Planungsreife fuer den angezeigten Monat (ym = "JJJJ-MM"). */
export function reifeFuerMonat(m, ym, heute) {
  const j = Number(String(ym).slice(0, 4)), mon = Number(String(ym).slice(5, 7));
  const gueltig = Number.isInteger(j) && mon >= 1 && mon <= 12;
  const zeitraum = gueltig ? { von: `${ym}-01`, bis: `${ym}-${String(tageImMonat(j, mon)).padStart(2, "0")}` } : { von: "", bis: "" };
  return { zeitraum, reife: planungsreife(m, { ...zeitraum, heute }) };
}

const URTEIL = {
  nicht_bereit: { text: "nicht bereit", icon: "warnung", farbe: () => C.danger },
  bereit_mit_hinweisen: { text: "bereit, mit Hinweisen", icon: "info", farbe: () => C.warn },
  bereit: { text: "bereit", icon: "kreis-haken", farbe: () => C.ok },
};

const MAX_NAMEN = 8;

export function Planungsreife({ m, ym, heute, gehZu, sitz }) {
  const { reife } = reifeFuerMonat(m, ym, heute);
  const anzeige = reifePunkteFuerAnzeige(reife, m);
  const urteilKey = reifeUrteilMitKonfig(reife, m);
  const u = URTEIL[urteilKey] || URTEIL.nicht_bereit;
  const personen = new Map((m && Array.isArray(m.personen) ? m.personen : []).map((p) => [p.id, `${p.vorname || ""} ${p.nachname || ""}`.trim()]));
  const namen = (ids) => {
    const n = (ids || []).map((id) => personen.get(id)).filter(Boolean);
    if (!n.length) return "";
    return n.slice(0, MAX_NAMEN).join(", ") + (n.length > MAX_NAMEN ? ` und ${n.length - MAX_NAMEN} weitere` : "");
  };
  return (
    <div role="region" aria-label="Planungsreife" style={{ border: `1px solid ${C.lineSoft}`, borderRadius: "var(--v4-r-mittel)", padding: "12px 14px", display: "grid", gap: 8 }}>
      <div style={{ fontSize: 14 }}>
        <b>Planungsreife</b>{": "}<span style={{ color: u.farbe(), fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 4 }}><Icon n={u.icon} size={15} />{u.text}</span>
      </div>
      {anzeige.eintraege.length > 0 && (
        <ul className="p0-reife-liste" aria-label="Offene Punkte der Planungsreife">
          {anzeige.eintraege.map((l) => {
            const n = namen(l.ids);
            const erlaubt = !sitz || darf(sitz, l.sprung.recht);
            return (
              <li key={l.id} className="p0-reife-zeile" data-prio={l.prioritaet}>
                <div className="p0-reife-text">
                  <span className="p0-feldtag">Feld: {l.sprung.feldLabel}</span>
                  <b>{l.text}{n ? <span style={{ color: C.dimmer }}>{" "}({n})</span> : null}</b>
                  {l.detail && <small>{l.detail}</small>}
                </div>
                {gehZu && erlaubt && (
                  <Btn
                    size="sm"
                    kind={l.prioritaet === "kritisch" ? "primary" : "quiet"}
                    aria-label={`${l.sprung.label}: ${l.sprung.feldLabel}`}
                    onClick={() => sprungAusfuehren(gehZu, l.sprung)}
                  >
                    {l.sprung.label}
                  </Btn>
                )}
                {!erlaubt && (
                  <span className="p0-zeile-rechtehinweis">Änderung durch die Leitung</span>
                )}
              </li>);
          })}
        </ul>)}
    </div>);
}

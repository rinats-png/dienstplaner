/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { freigabeStand, planungssicherheit, offeneAbweichungen, personTag, abwesenheitAm } from "../lib/fachlogik.js";
import { ruhezeitUnterschreitungen } from "../../server/lib/ruhezeit-freigabe.mjs";
import { abs2Teile } from "../../server/lib/ruhezeit-ausnahme.mjs";
import { darf } from "../lib/berechtigung.js";
import { pad, dim_ } from "../regelwerk.js";
import { Card, Pill, Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";

const offeneImMonat = (m, ym) => {
  const [y, mo] = ym.split("-").map(Number);
  return [...offeneAbweichungen(m, `${ym}-01`, `${ym}-${pad(dim_(y, mo - 1))}`).values()];
};

/** Bekannte Ruhezeitunterschreitungen des Monats (Betreiberentscheidung 12.12.2026, Abschnitt 3) mit dem Plan der
 *  Oberfläche; dieselbe Rechnung zählt der Server an der Freigabe (ruhezeit-freigabe.mjs). */
export const ruheImMonat = (m, ym) => ruhezeitUnterschreitungen(m, ym,
  { dienstAm: (p, d) => (abwesenheitAm(m, p.id, d) ? null : personTag(m, p, d).dienstId || null) });

export { abs2Teile };
/** Ist im ganzen Monat niemand für einen Dienst eingeteilt? */
export const ohneBesetzung = (m, ym) => {
  const [y, mo] = ym.split("-").map(Number);
  const tage = Array.from({ length: dim_(y, mo - 1) }, (_, i) => `${ym}-${pad(i + 1)}`);
  return !m.personen.some((p) => tage.some((d) => personTag(m, p, d).dienstId));
};

/** Text der Rückfrage vor der Freigabe; null, wenn nichts zu nennen ist. Eine Bestätigung hier ist keine rechtliche Ausnahme. */
export function freigabeRueckfrage(offen, offenRecht, ruhe, leer = false) {
  const teile = [];
  if (leer) teile.push("In diesem Monat ist noch niemand für einen Dienst eingeteilt. Mit der Freigabe wird der leere Plan "
    + "verbindlich, und alle werden benachrichtigt.");
  if (ruhe.unterschreitungen) teile.push(`Im Plan stehen ${ruhe.unterschreitungen} Ruhezeit${ruhe.unterschreitungen === 1 ? "" : "en"} unter 11 Stunden (§ 5 ArbZG, `
    + "beim geteilten Dienst ab Ende des letzten Abschnitts). Sie werden an der Freigabe vermerkt und gelten nicht als regelkonform. "
    + "Eine Bestätigung hier ist keine rechtliche Ausnahme; eine Verkürzung nach § 5 Abs. 2 ArbZG zählt nur mit hinterlegten Voraussetzungen und erfülltem oder eingeplantem Ausgleich."
    + abs2Teile(ruhe, ["offen", "versaeumt"]));
  if (ruhe.ausnahmenAbs2) teile.push(`${ruhe.ausnahmenAbs2} Verkürzung${ruhe.ausnahmenAbs2 === 1 ? "" : "en"} nach § 5 Abs. 2 ArbZG${abs2Teile(ruhe, ["erfuellt", "geplant"])}.`);
  if (offen) teile.push(`Im Plan stehen ${offen} bewusst bestätigte Abweichungen${offenRecht ? `, davon ${offenRecht} gegen gesetzliche Vorgaben` : ""}. `
    + "Sie sind in der Prüfung einzeln aufgeführt.");
  return teile.length ? `${teile.join("\n\n")}\n\nPlan trotzdem freigeben?` : null;
}

/** Die Schaltfläche „Plan freigeben“ / „Erneut freigeben“ — nur mit plan.publish. Seit der Designreferenz (Ansicht 08)
 *  steht sie im Monatsplan rechts in der Aktionsleiste (FreigabeKnopf), die Leiste darunter zeigt nur noch den Stand. */
export function FreigabeKnopf({ sitz, ym, akt }) {
  const m = sitz.mandant;
  if (!darf(sitz, "plan.publish")) return null;
  const f = freigabeStand(m, ym);
  const offen = offeneImMonat(m, ym);
  const offenRecht = offen.filter((b) => b.stufe === "recht").length;
  return (
    <Btn kind={f ? "plain" : "primary"} style={{ whiteSpace: "nowrap", flexShrink: 0 }} onClick={(ev) => {
      /* Der zweite Klick eines Doppelklicks trifft „Erneut freigeben“: sonst Stand 2 und jede Mitteilung doppelt. */
      if (ev && ev.detail > 1) return;
      const frage = freigabeRueckfrage(offen.length, offenRecht, ruheImMonat(m, ym), ohneBesetzung(m, ym));
      if (frage && typeof window !== "undefined" && !window.confirm(frage)) return;
      akt.freigeben(ym); }}>
      {f ? "Erneut freigeben" : "Plan freigeben"}</Btn>);
}

/* =========================== FREIGABE DES PLANS ========================== */
/** Zeit der Freigabe: Die Serverwege des Entwurfsmodells schreiben ISO-Zeit, der klassische Weg Ortszeit-Text (bleibt wörtlich). */
const freigabeZeit = (z) => (typeof z === "string" && /^\d{4}-\d{2}-\d{2}T/.test(z) && !Number.isNaN(Date.parse(z))
  ? new Date(z).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) : (typeof z === "string" && z ? z : "—"));
export function Freigabeleiste({ sitz, ym, akt, ohneKnopf }) {
  const m = sitz.mandant;
  const f = freigabeStand(m, ym);
  const sicher = planungssicherheit(m, ym);
  const offen = offeneImMonat(m, ym);
  const offenRecht = offen.filter((b) => b.stufe === "recht").length;
  return (
    <Card style={{ padding: "14px 20px", marginBottom: 18, display: "flex", alignItems: "center",
      gap: 16, flexWrap: "wrap" }}>
      <Pill tone={f ? "ok" : "warn"}>{f ? `Freigegeben · Stand ${f.stand}` : "Entwurf"}</Pill>
      <div style={{ flex: 1, minWidth: 200, fontSize: 13, color: C.dim }}>
        {f
          ? `Veröffentlicht ${freigabeZeit(f.zeit)} durch ${typeof f.durch === "string" && f.durch ? f.durch : "—"}. Änderungen danach lösen eine Mitteilung an die Betroffenen aus.`
          : "Der Plan ist noch nicht verbindlich. Beschäftigte sehen ihn als Entwurf."}
      </div>
      {sicher.gesamt > 0 && (
        <Pill tone={sicher.anteil > 30 ? "danger" : sicher.anteil > 15 ? "warn" : "ok"}>
          {sicher.kurzfristig} von {sicher.gesamt} Änderungen kurzfristig
        </Pill>)}
      {offen.length > 0 && (
        /* Die Freigabe bleibt immer möglich (E-19). Sie zeigt nur, was bewusst abweicht. */
        <Pill tone={offenRecht ? "danger" : "warn"}>
          {offen.length} bestätigte Abweichung{offen.length === 1 ? "" : "en"}{offenRecht ? `, davon ${offenRecht} ${offenRecht === 1 ? "Rechtsverstoß" : "Rechtsverstöße"}` : ""}
        </Pill>)}
      {f && f.ruhezeit && typeof f.ruhezeit === "object" && (f.ruhezeit.unterschreitungen > 0 || f.ruhezeit.ausnahmenAbs2 > 0) && (
        /* Vom Server an der Freigabe vermerkt (ruhezeit-freigabe.mjs): nicht still als regelkonform. */
        <Pill tone={f.ruhezeit.unterschreitungen > 0 ? "danger" : "warn"}>
          {f.ruhezeit.unterschreitungen > 0
            ? `Freigegeben mit ${f.ruhezeit.unterschreitungen} Ruhezeit${f.ruhezeit.unterschreitungen === 1 ? "" : "en"} unter 11 h`
            : ""}{f.ruhezeit.unterschreitungen > 0 && f.ruhezeit.ausnahmenAbs2 > 0 ? " · " : ""}
          {f.ruhezeit.ausnahmenAbs2 > 0 ? `${f.ruhezeit.ausnahmenAbs2} nach § 5 Abs. 2 ArbZG verkürzt${abs2Teile(f.ruhezeit, ["erfuellt", "geplant"])}` : ""}
        </Pill>)}
      {!ohneKnopf && <FreigabeKnopf sitz={sitz} ym={ym} akt={akt} />}
    </Card>);
}

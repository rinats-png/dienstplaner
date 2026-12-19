/* ==========================================================================
   WACHBUCH — Tagesansicht mit Verfasser, Zeit, Bezug und Einheit (E-1/E-4, 2026-12-03)

   Kein JSX (createElement, wie wachbuch-eintrag.js): wachbuch.jsx (V4-Pin) bleibt byte-gleich
   und wird weiter geprüft; diese Ansicht ersetzt sie in src/module/index.js. Form nur über das
   Token var(--v4-r-klein); keine Farb- oder Formliteralwerte. Keine feste Breite (360 px).

   Je Objekt die Einträge, die die Zugriffsstufe sehen darf (wachbuchAusgabe, wie am Server):
     - je Eintrag Uhrzeit, Art, Text, Verfasser, Erfassungszeit (Serverzeit, UTC) und Einheit;
       ein Eintrag ohne Einheit (Alteintrag oder Objekt ohne Zuordnung) zeigt „ohne Einheit“ —
       er wird nie nachträglich zugeordnet (E-1, W2 a);
     - Nachträge (E-4) darunter mit Verfasser, Zeit und Bezug („Nachtrag zu 08:15 (Vorkommnis)“).
       Das Original bleibt, wie es ist; ein Nachtrag ändert und entfernt nichts.
   Namen nur, soweit der Betrieb sie in der Sicht der Rolle enthält; sonst „unbekannt“.
   ========================================================================== */
import { createElement as h } from "react";
import { wachbuchAusgabe, kontrollgangLuecken } from "../../server/lib/modul-wachbuch.mjs";
import { modulAktiv, modulParameter } from "../../server/lib/branchenmodule.mjs";

const ART = { vorkommnis: "Vorkommnis", kontrollgang: "Kontrollgang", uebergabe: "Übergabe", hinweis: "Hinweis" };
const KARTE = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" };
const KLEIN = { fontSize: 13 };
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

const zeit = (iso) => (typeof iso === "string" ? iso.slice(0, 16).replace("T", " ") : "?");
const artText = (a) => ART[a] || String(a || "");

/** Name einer Person aus dem Betrieb der Sicht, sonst „unbekannt“. @param {any} m @param {any} id */
function nameVon(m, id) {
  if (id === undefined || id === null || id === "") return "unbekannt";
  const p = (Array.isArray(m && m.personen) ? m.personen : []).find((x) => istObjekt(x) && x.id !== undefined && x.id !== null && String(x.id) === String(id));
  const n = p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "";
  return n || "unbekannt";
}

/** Name einer Einheit oder „ohne Einheit“. @param {any} m @param {any} id */
function einheitText(m, id) {
  if (id === undefined || id === null || id === "") return "ohne Einheit";
  const e = (Array.isArray(m && m.einheiten) ? m.einheiten : []).find((x) => istObjekt(x) && x.id !== undefined && x.id !== null && String(x.id) === String(id));
  return `Einheit: ${(e && (e.name || e.id)) || "unbekannte Einheit"}`;
}

/**
 * Ursprungseinträge, auf die sich ein Nachtrag beziehen darf: sichtbar für die Rolle (dieselbe Regel wie am Server),
 * dasselbe Objekt und derselbe Tag, selbst kein Nachtrag. Sortiert nach Uhrzeit.
 * @param {any} m
 * @param {{ objektId: string, datum: string, zugriff?: string, person?: string | null, eigeneEinheit?: string | null }} o
 * @returns {any[]}
 */
export function nachtragZiele(m, { objektId, datum, zugriff = "keiner", person = null, eigeneEinheit = null }) {
  const a = wachbuchAusgabe(m && m.wachbuch, { objektId, von: datum, bis: datum, zugriff, person, eigeneEinheit });
  return "eintraege" in a ? a.eintraege.map(({ nachtraege: _n, ...x }) => x) : [];
}

/**
 * Kontrollgang-Lücken eines Objekts an einem Tag (W5-b, W56): nur bei wirkendem Modul (mit bestätigter Mitbestimmung,
 * G6), gesetztem Intervall (Vorgabe 0 = aus) und Zugriff „voll“ (Planung, Leitung) — wer nur einen Ausschnitt der
 * Einträge sieht, bekäme falsche Lücken. Gerechnet von kontrollgangLuecken (modul-wachbuch.mjs), ohne Personenbezug.
 * @param {any} m
 * @param {{ objektId: string, datum: string, zugriff?: string }} o
 * @returns {{ von: string, bis: string, minuten: number }[]}
 */
export function kontrollgangHinweise(m, { objektId, datum, zugriff = "keiner" }) {
  if (zugriff !== "voll" || !modulAktiv(m, "wachbuch")) return [];
  const intervallMinuten = modulParameter(m, "wachbuch").kontrollIntervallMinuten;
  return kontrollgangLuecken(m && m.wachbuch, { objektId, datum, intervallMinuten });
}

/** Beschriftung eines Ziels in der Auswahl. @param {any} e */
export const nachtragZielText = (e) => `Nachtrag zu ${e.uhrzeit} · ${artText(e.art)}: ${String(e.text || "").slice(0, 40)}`;

/**
 * @param {{ m: any, datum: string, zugriff?: string, person?: string | null, eigeneEinheit?: string | null }} props
 */
export function WachbuchTagesVoll({ m, datum, zugriff = "keiner", person = null, eigeneEinheit = null }) {
  const objekte = Array.isArray(m && m.objekte) ? m.objekte.filter(istObjekt) : [];
  if (!objekte.length) return h("p", null, modulAktiv(m, "posten") ? "Noch keine Objekte erfasst. Angelegt werden sie unter „Objekte und Posten pflegen“ (Leitung und Planung)."
    : "Noch keine Objekte erfasst. Angelegt werden sie im Modul „Objektbezogene Posten“; dafür muss die Leitung das Modul einschalten.");
  return h("section", { "aria-label": `Wachbuch am ${datum}`, style: { display: "grid", gap: 10, maxWidth: "100%" } },
    objekte.map((o) => {
      const ausgabe = wachbuchAusgabe(m.wachbuch, { objektId: o.id, von: datum, bis: datum, zugriff, person, eigeneEinheit });
      const eintraege = "eintraege" in ausgabe ? ausgabe.eintraege : [];
      const luecken = kontrollgangHinweise(m, { objektId: o.id, datum, zugriff });
      const intervall = luecken.length ? modulParameter(m, "wachbuch").kontrollIntervallMinuten : 0;
      return h("article", { key: o.id, style: KARTE },
        h("h3", { style: { margin: 0, fontSize: 15 } }, o.name || o.id),
        /* W5-b: Hinweis, keine Sperre (Kontrollintervall ist eine Vorgabe des Betriebs, keine Rechtsvorschrift). */
        luecken.map((l) => h("p", { key: `l-${l.von}`, role: "note", style: { ...KLEIN, margin: "4px 0 0" } },
          `Kontrollgang-Lücke ${l.von}–${l.bis} (${l.minuten} min; eingestellt höchstens ${intervall} min)`)),
        "grund" in ausgabe ? h("p", null, ausgabe.grund)
          : !eintraege.length ? h("p", null, "Keine sichtbaren Einträge an diesem Tag.")
            : h("ol", { style: { margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 6 } },
              eintraege.map((e) => h("li", { key: e.id },
                h("div", null, h("strong", null, e.uhrzeit), ` · ${artText(e.art)}: ${e.text}`),
                h("div", { style: KLEIN }, `von ${nameVon(m, e.vonId)}, erfasst ${zeit(e.erfasst)} (UTC) · ${einheitText(m, e.einheitId)}`),
                (e.nachtraege || []).map((n) => h("div", { key: n.id, style: { ...KLEIN, marginLeft: 12 }, role: "note" },
                  h("div", null, h("strong", null, `Nachtrag zu ${e.uhrzeit} (${artText(e.art)})`), `: ${n.text}`),
                  h("div", null, `von ${nameVon(m, n.vonId)}, erfasst ${zeit(n.erfasst)} (UTC)`),
                  /* Nachtrag nach Ablauf der Frist (Leitung): die Begründung steht dabei (Betreiberentscheidung 2026-12-03 §2). */
                  typeof n.begruendung === "string" && n.begruendung ? h("div", null, `Begründung (nach Ablauf der Frist): ${n.begruendung}`) : null))))));
    }));
}

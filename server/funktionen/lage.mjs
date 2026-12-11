import { getStore } from "../lib/ablage.mjs";
import { spurLesen, spurFuerBetreiber, GRENZEN } from "../lib/schutz.mjs";
import { spurGelegentlichAufraeumen } from "../lib/spurfrist.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { registrierungLage } from "../lib/registrierung-lage.mjs";
import { alleKontenStreng } from "../lib/konten.mjs";
import { zugangsInventur } from "../lib/zugangsinventur.mjs";
import { verwalterListe, verwalterAblaufLage } from "../lib/verwalter.mjs";
import { inventurMitUebergang } from "../lib/b3-uebergang.mjs";
import { betreibercodesLage } from "../lib/betreibercodes-lage.mjs";

/* ==========================================================================
   BETRIEBSLAGE
   Was ist auf dem Server passiert? Nur für den Betreiber, nur ohne
   personenbezogene Daten — Kennungen sind gekürzte Prüfsummen, keine
   Adressen und keine Namen.
   ========================================================================== */

const antwort = (d, status = 200) => new Response(JSON.stringify(d),
  { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default async (req) => {
  /* Die Sitzung kommt aus dem einen Prüfpunkt (lib/arbeitssitzung.mjs): Merkmal,
     Frist, Untätigkeit und — bei einer Sitzung aus einem Konto — der Anker. */
  const s = (await arbeitssitzungLesen(req,
    { store: getStore({ name: "centric", consistency: "strong" }) })).sitzung;
  if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
  if (s.rolle !== "betreiber") return antwort({ fehler: "Nur für den Betreiber." }, 403);

  const tage = Math.min(30, Number(new URL(req.url).searchParams.get("tage") || 7));
  const spur = await spurLesen(tage);

  /* Gelegentlich aufräumen (10 % je Aufruf), wie bisher. RECHT-1 R-06 (Betreiber 08.12.): Dieser Weg bleibt
     unverändert, bis die Löschregel AUFB-SPUR-01 bestätigt ist — sonst entfiele die heutige Bereinigung ersatzlos.
     Der tägliche Lauf (lib/spurfrist.mjs) zählt bis dahin nur. */
  spurGelegentlichAufraeumen();

  /* Wer hat sich selbst angelegt? Die Liste, die man abends durchgeht. */
  const selbst = (await getStore({ name: "centric", consistency: "strong" })
    .get("selbststarts", { type: "json" })) || [];

  const zaehl = {};
  for (const z of spur) {
    const k = `${z.art}:${z.ausgang}`;
    zaehl[k] = (zaehl[k] || 0) + 1;
  }
  const abgewiesen = spur.filter((z) => z.ausgang === "abgewiesen" || z.ausgang === "gebremst");
  const fehler = spur.filter((z) => z.art === "fehler");

  /* W6f: Öffentliche Registrierung, nur Zahlen je Tag (heute, gestern) mit Warnungen (lib/registrierung-lage.mjs). */
  const registrierung = [];
  for (const d of [0, 1]) {
    const tag = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    registrierung.push(await registrierungLage(getStore({ name: "centric", consistency: "strong" }), null, { tag })
      .catch(() => ({ tag, fehler: "nicht lesbar" })));
  }

  /* B3-1 (P18-SCHNITT, B-3): Zugänge ohne Person je Betrieb und Rolle — nur Zahlen, keine Codes, Prüfsummen oder
     Namen (lib/zugangsinventur.mjs). Streng gelesen: Eine unlesbare Ablage ist „nicht lesbar", nie „keine Zugänge". */
  const zugangsinventur = await alleKontenStreng(getStore({ name: "centric", consistency: "strong" }))
    .then((k) => zugangsInventur(k), () => ({ fehler: "nicht lesbar" }))
    /* B-3 (b): Tag der Übergangsfrist und Fälligkeit je Betrieb mit gemeinsamen Codes (lib/b3-uebergang.mjs). */
    .then((inv) => inventurMitUebergang(getStore({ name: "centric", consistency: "strong" }), inv, Date.now()).catch(() => inv));

  return antwort({
    tage, gesamt: spur.length, registrierung, zaehl, grenzen: GRENZEN,
    abgewiesen: abgewiesen.length, fehler: fehler.length,
    /* Auffällige Kennungen: wer wurde mehrfach abgewiesen? */
    auffaellig: Object.entries(abgewiesen.reduce((a, z) => {
      a[z.kennung] = (a[z.kennung] || 0) + 1; return a; }, {}))
      .filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 20)
      .map(([kennung, n]) => ({ kennung, versuche: n })),
    /* Ohne Personenbezug (WP-14b, M1): keine Personenkennung, keine Ist-Zeiten, keine Schutzkennungen. */
    letzte: spur.slice(0, 100).map(spurFuerBetreiber),
    /* W52-Review (d): Betreiberhinweis — Vergabe und Entzug des Einzelrechts zur Lohnfreigabe (Spur der Art „lohnfreigabe“). */
    lohnfreigabe: spur.filter((z) => z && z.art === "lohnfreigabe").slice(0, 50).map(spurFuerBetreiber),
    selbststarts: selbst.slice(0, 60),
    zugangsinventur,
    /* W55: Ablauf des Verwalterzugangs für die Betreiberkonsole — Datum, Resttage, gekürzte Kennungen, keine Namen. */
    verwalterablauf: await verwalterListe(getStore({ name: "centric", consistency: "strong" }))
      .then((l) => verwalterAblaufLage(l), () => ({ fehler: "nicht lesbar" })),
    /* W71 Z11 (E-8): Zahl der aktiven Betreibercodes, Warnung bei mehr als einem — nur hier, nie in /gesund. */
    betreibercodes: await alleKontenStreng(getStore({ name: "centric", consistency: "strong" }))
      .then((k) => betreibercodesLage(k, Date.now()), () => ({ fehler: "nicht lesbar" })),
  });
};

export const config = { path: "/lage" };

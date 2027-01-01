/* ==========================================================================
   DEMO-LÖSCHUNG — fail-closed Bereinigung individueller 14-Tage-Demoräume (S-9 § 7, § 9.2)

   Dieses Modul behandelt ausschließlich individuell erzeugte Demo-Räume (`t-*`,
   `demo === true`, ohne Vertrag, alle Betriebe `status === "test" && selbstAngelegt === true`).
   Geteilte/öffentliche Demoräume (`demo-*`) sind bedingungslos ausgeschlossen.

   Wirkungssperre: Solange `modus !== "an"`, `datenschutzModus() !== "an"` oder
   `demoLoeschungFreigegeben() !== true` ist, erfolgt keinerlei Lese-Seiteneffekt
   und keinerlei Löschung — Rückgabe `{ ausgefuehrt: false, grund: "wirkungGesperrt" }`.
   Die eigentliche Löschung delegiert an ein explizit übergebenes `loeschenFn`.
   ========================================================================== */
import { kontoIdSchluessel, raummitgliedSchluessel } from "./accounts.mjs";
import { datenschutzModus } from "./aufbewahrung.mjs";
import { bestandKernLesenStreng } from "./bestand.mjs";
import { demoFriststatus } from "./demo-friststatus.mjs";
import {
  demoLoeschungFreigegeben,
  istGeteilterDemoraum,
  istIndividuelleDemoRegistrierung,
} from "./demo-registrierung.mjs";
import { istDemoStand } from "./einwilligung.mjs";
import { LOESCHREGELN } from "./loeschregeln.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";

const gueltigerRaumname = (raum) =>
  typeof raum === "string"
  && raum.startsWith("t-")
  && !istGeteilterDemoraum(raum)
  && !/[:/\\\s]/.test(raum)
  && !/^\.+$/.test(raum);

/**
 * Prüft die Mitgliedschaften eines Raums fail-closed gegen den Konto-Einwilligungsstand.
 * @param {any} store
 * @param {string} raum
 * @returns {Promise<"demo"|"keine"|"nichtDemo"|"unlesbar">}
 */
async function mitgliederStatusLaden(store, raum) {
  /** @type {Set<string>} */
  const accountIds = new Set();
  try {
    const { blobs } = await store.list({ prefix: raummitgliedSchluessel(raum, "") });
    for (const b of blobs || []) {
      const teile = String(b && b.key).split(":");
      if (teile.length === 3 && teile[1] === raum && teile[2]) accountIds.add(teile[2]);
    }
  } catch { return "unlesbar"; }
  try {
    const { blobs } = await store.list({ prefix: "mitglied:" });
    for (const b of blobs || []) {
      const teile = String(b && b.key).split(":");
      if (teile.length === 3 && teile[0] === "mitglied" && teile[1] && teile[2] === raum) {
        accountIds.add(teile[1]);
      }
    }
  } catch { return "unlesbar"; }
  if (!accountIds.size) return "keine";
  for (const accountId of accountIds) {
    let zeiger;
    try { zeiger = await store.get(kontoIdSchluessel(accountId), { type: "json" }); }
    catch { return "unlesbar"; }
    if (zeiger === null || zeiger === undefined) return "nichtDemo";
    if (typeof zeiger !== "object" || Array.isArray(zeiger) || typeof zeiger.schluessel !== "string" || !zeiger.schluessel) {
      return "unlesbar";
    }
    let konto;
    try { konto = await store.get(zeiger.schluessel, { type: "json" }); }
    catch { return "unlesbar"; }
    if (!konto || typeof konto !== "object" || Array.isArray(konto) || konto.id !== accountId) return "nichtDemo";
    if (!konto.einwilligung || typeof konto.einwilligung !== "object" || !istDemoStand(konto.einwilligung.stand)) {
      return "nichtDemo";
    }
  }
  return "demo";
}

/**
 * Bereinigt genau einen individuell erzeugten 14-Tage-Demoraum (strict fail-closed).
 * Löscht niemals ohne bestätigte `individuelleDemo`-Regel (`AUFB-DEMO-INDIVIDUELL-01`),
 * niemals bei aktiver Wirkungssperre und niemals geteilte `demo-*`-Räume oder Räume mit Vertrag.
 *
 * @param {any} store  Ablage „centric“
 * @param {{
 *   raum: string,
 *   jetztMs?: number,
 *   modus?: string,
 *   loeschenFn?: ((raum: string, kontext: { store: any, jetztMs: number, abbruch: () => boolean }) => Promise<any>) | null,
 *   abbruch?: () => boolean,
 *   eintraege?: any[] | null,
 *   betriebe?: any[] | null,
 *   mitgliederStatus?: "demo"|"keine"|"nichtDemo"|"unlesbar" | null,
 *   regeln?: Record<string, any>,
 * }} o
 */
export async function bereinigeIndividuelleDemo(store, {
  raum,
  jetztMs = Date.now(),
  modus = "vorschau",
  loeschenFn = null,
  abbruch = () => false,
  eintraege = null,
  betriebe = null,
  mitgliederStatus = null,
  regeln = LOESCHREGELN,
} = /** @type {any} */ ({})) {
  const safeRaum = typeof raum === "string" ? raum : null;
  const pruefAbbruch = typeof abbruch === "function" ? abbruch : () => false;
  if (pruefAbbruch()) {
    return { ausgefuehrt: false, grund: "abgebrochen", raum: safeRaum, geloescht: 0 };
  }
  // Harte Wirkungssperre zuerst — vor jedem weiteren Zugriff auf die Ablage.
  if (modus !== "an" || datenschutzModus() !== "an" || !demoLoeschungFreigegeben()) {
    return { ausgefuehrt: false, grund: "wirkungGesperrt", raum: safeRaum, geloescht: 0 };
  }
  // Doppelprüfung Raumpräfix und Schutz geteilter Demoräume.
  if (!gueltigerRaumname(raum)) {
    return { ausgefuehrt: false, grund: "zuordnungOffen", raum: safeRaum, geloescht: 0 };
  }
  const ms = Number(jetztMs);
  if (!Number.isFinite(ms)) {
    return { ausgefuehrt: false, grund: "zeitpunktOffen", raum, geloescht: 0 };
  }

  return unterRaumsperre(raum, async () => {
    if (pruefAbbruch()) {
      return { ausgefuehrt: false, grund: "abgebrochen", raum, geloescht: 0 };
    }

    // 1. Nachfassliste `selbststarts` laden bzw. doppelt prüfen.
    /** @type {any[]} */
    let raumEintraege;
    if (eintraege === null || eintraege === undefined) {
      let liste;
      try { liste = await store.get("selbststarts", { type: "json" }); }
      catch { return { ausgefuehrt: false, grund: "pruefungOffen", raum, geloescht: 0 }; }
      if (!Array.isArray(liste)) {
        return { ausgefuehrt: false, grund: "pruefungOffen", raum, geloescht: 0 };
      }
      raumEintraege = liste.filter((e) => e && typeof e === "object" && !Array.isArray(e) && e.raum === raum);
    } else if (Array.isArray(eintraege)) {
      raumEintraege = eintraege;
    } else {
      return { ausgefuehrt: false, grund: "zuordnungOffen", raum, geloescht: 0 };
    }
    if (
      raumEintraege.length !== 1
      || raumEintraege[0]?.demo !== true
      || raumEintraege[0]?.raum !== raum
      || !istIndividuelleDemoRegistrierung(raumEintraege[0])
    ) {
      return { ausgefuehrt: false, grund: "zuordnungOffen", raum, geloescht: 0 };
    }

    // 2. Betriebe im Kern laden und doppelt prüfen (alle status === "test" && selbstAngelegt === true).
    /** @type {any[]} */
    let raumBetriebe;
    if (betriebe === null || betriebe === undefined) {
      let gelesen;
      try { gelesen = await bestandKernLesenStreng(store, raum); }
      catch { return { ausgefuehrt: false, grund: "pruefungOffen", raum, geloescht: 0 }; }
      const kern = gelesen && gelesen.bestand;
      raumBetriebe = kern && Array.isArray(kern.mandanten) ? kern.mandanten : [];
    } else if (Array.isArray(betriebe)) {
      raumBetriebe = betriebe;
    } else {
      return { ausgefuehrt: false, grund: "zuordnungOffen", raum, geloescht: 0 };
    }
    if (
      raumBetriebe.length === 0
      || !raumBetriebe.every((m) => m && typeof m === "object" && !Array.isArray(m) && m.status === "test" && m.selbstAngelegt === true)
    ) {
      return { ausgefuehrt: false, grund: "zuordnungOffen", raum, geloescht: 0 };
    }

    // 3. Explizite Doppelprüfung: null Verträge unter `vertrag:<raum>:`.
    try {
      const { blobs } = await store.list({ prefix: `vertrag:${raum}:` });
      if (Array.isArray(blobs) && blobs.length > 0) {
        return { ausgefuehrt: false, grund: "zuordnungOffen", raum, geloescht: 0 };
      }
    } catch {
      return { ausgefuehrt: false, grund: "pruefungOffen", raum, geloescht: 0 };
    }

    // 4. Mitgliedschaftsstatus bestimmen bzw. prüfen.
    const statusMitglieder = mitgliederStatus === null || mitgliederStatus === undefined
      ? await mitgliederStatusLaden(store, raum)
      : mitgliederStatus;
    if (statusMitglieder === "unlesbar") {
      return { ausgefuehrt: false, grund: "pruefungOffen", raum, geloescht: 0 };
    }
    if (statusMitglieder !== "demo") {
      return { ausgefuehrt: false, grund: "zuordnungOffen", raum, geloescht: 0 };
    }

    // 5. Maßgebliche Freigabe- und Fristprüfung über `demoFriststatus` (inkl. AUFB-DEMO-INDIVIDUELL-01).
    const status = await demoFriststatus(store, {
      raum,
      eintraege: raumEintraege,
      betriebe: raumBetriebe,
      mitgliederStatus: statusMitglieder,
      jetztMs: ms,
      modus,
      regeln,
    });
    if (status !== "bereitZurLoeschung") {
      return { ausgefuehrt: false, grund: status, raum, geloescht: 0 };
    }
    if (pruefAbbruch()) {
      return { ausgefuehrt: false, grund: "abgebrochen", raum, geloescht: 0 };
    }
    if (typeof loeschenFn !== "function") {
      return { ausgefuehrt: false, grund: "loeschwegFehlt", raum, geloescht: 0 };
    }

    const ergebnis = await loeschenFn(raum, { store, jetztMs: ms, abbruch: pruefAbbruch });
    const geloescht = ergebnis && Number.isFinite(ergebnis.geloescht) ? ergebnis.geloescht : 0;
    const vollstaendig = !!(ergebnis && ergebnis.vollstaendig !== false && (!Array.isArray(ergebnis.fehler) || ergebnis.fehler.length === 0));
    return {
      ausgefuehrt: true,
      grund: vollstaendig ? "geloescht" : "unvollstaendig",
      raum,
      geloescht,
      ergebnis,
    };
  });
}

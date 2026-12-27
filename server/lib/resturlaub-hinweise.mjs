/* ==========================================================================
   RESTURLAUB-HINWEISE — Betriebsmodi und Versandschutz (E-14, Betreiberentscheidung 03.12.2026)

   Der Hinweis auf verfallenden Urlaub ist eine Pflicht des Arbeitgebers
   (EuGH C-684/16, BAG 9 AZR 541/15; Regel in regelwerk.mjs). Bisher löste ihn
   das Öffnen durch Leitung oder Planung still aus. Jetzt wählt der Betrieb
   (einstellungen.resturlaubHinweise, nur org.edit):
   - "bestaetigung" (Vorgabe, auch ohne oder bei ungültiger Angabe): ein Band
     „N Hinweise fällig – Jetzt verschicken“, verschickt erst auf Klick;
   - "automatisch": wie bisher beim Öffnen;
   - "aus": nichts wird verschickt; die Oberfläche weist auf die eigene Pflicht hin.
   Der Server sichert, was der Client nicht umgehen darf:
   - bei "aus" keine neue Mitteilung `urlaubVerfaellt`;
   - kein Mehrfachversand: höchstens einer je Person und Jahr (gespeicherte
     Marke `urlaubshinweis` der Person) und je Speichern;
   - aus Demo- und Prüfbetrieben geht ein Resturlaub-Hinweis nie hinaus
     (weder Mail noch Push, auch nicht mit Testraum-Mailfreigabe; versand.mjs).
   Rein: keine Ablage, kein Versand.
   ========================================================================== */
import { istTestOderDemoraum } from "./testraum.mjs";
import { betriebstag, kalendertagEcht } from "./betriebszeit.mjs";
import { istTiefGefroren } from "./nachgeben.mjs";

const PERSONEN_EINDEUTIG = new WeakMap();
function personenEindeutig(liste) {
  if (!Array.isArray(liste) || !istTiefGefroren(liste)) return false;
  const cached = PERSONEN_EINDEUTIG.get(liste);
  if (cached !== undefined) return cached;
  let eindeutig = true;
  const ids = new Set();
  for (let i = 0; i < liste.length; i++) {
    const p = liste[i];
    if (!istObjekt(p)) { eindeutig = false; break; }
    const id = String(p.id);
    if (ids.has(id)) { eindeutig = false; break; }
    ids.add(id);
  }
  PERSONEN_EINDEUTIG.set(liste, eindeutig);
  return eindeutig;
}

export const RESTURLAUB_MODI = Object.freeze(["bestaetigung", "automatisch", "aus"]);
const FELDER = ["resturlaubHinweise", "resturlaubHinweiseAm", "resturlaubHinweiseVon"];
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const jahr = (d) => (typeof d === "string" && /^\d{4}-/.test(d) ? d.slice(0, 4) : null);

/** Der wirksame Modus eines Betriebs. */
export function resturlaubModus(m) {
  const w = m && istObjekt(m.einstellungen) ? m.einstellungen.resturlaubHinweise : undefined;
  return RESTURLAUB_MODI.includes(w) ? w : "bestaetigung";
}

/** Einstellung zusammenführen: nur mit org.edit (`darfSchalten`), nur gültige Werte; Wann und Wer setzt der Server. */
export function resturlaubEinstellungZusammen(altM, neuM, sitzung, darfSchalten, jetzt = new Date()) {
  if (!istObjekt(neuM) || !istObjekt(neuM.einstellungen)) return neuM;
  const altE = istObjekt(altM) && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  for (const f of FELDER) { if (f in altE) e[f] = altE[f]; else delete e[f]; }
  const wunsch = neuM.einstellungen.resturlaubHinweise;
  if (darfSchalten && RESTURLAUB_MODI.includes(wunsch) && wunsch !== altE.resturlaubHinweise) {
    e.resturlaubHinweise = wunsch;
    e.resturlaubHinweiseAm = jetzt.toISOString();
    e.resturlaubHinweiseVon = sitzung && sitzung.person !== undefined ? sitzung.person : null;
  }
  return { ...neuM, einstellungen: e };
}

/**
 * `urlaubVerfaellt`-Mitteilungen schützen (nach dem Vorfiltern der Mitteilungen; Review W13 M-1, L-1, L-2):
 * - neu nur mit vollem Schreibumfang (`voll`: Leitung, Planung, Kundenrolle), sonst verworfen (L-2);
 * - Modus "aus" (gespeicherter Stand): alle neuen verworfen;
 * - höchstens einer je Person und Jahr: schon hingewiesen ist, wer die gespeicherte Marke `urlaubshinweis` im Jahr trägt
 *   oder eine gespeicherte `urlaubVerfaellt` des Jahres hat (M-1 a): maßgeblich ist das Server-Feld `hinweisJahr` (Berliner
 *   Jahr beim Annehmen), nur bei Altbeständen ohne dieses Feld das Berliner Jahr von `erstellt`; je Person höchstens eine
 *   je Speichern;
 * - `urlaubshinweis` ist ein Server-Feld: der Wert aus dem Client zählt nie; der Server setzt den Betriebstag, wenn er
 *   einen Hinweis annimmt (M-1 b, c);
 * - die Art einer gespeicherten Mitteilung wechselt nicht von oder zu `urlaubVerfaellt` (L-1, Umwidmung).
 * Angenommene Hinweise bekommen `hinweisJahr` vom Server; `erstellt` aus dem Client nur, wenn sein Berliner Jahr das
 * laufende ist und es höchstens 24 h von der Serverzeit abweicht (sonst Serverzeit; Review W13, vordatiert am 31.12.).
 * `hinweisJahr` gespeicherter Mitteilungen bleibt beim gespeicherten Wert; in neuen anderer Art wird es entfernt.
 */
export function urlaubshinweiseSchuetzen(altM, neuM, heute, { voll = false, jetzt = new Date(), sichtQuelle = null } = {}) {
  if (!istObjekt(neuM)) return neuM;
  const altListe = (Array.isArray(altM && altM.nachrichten) ? altM.nachrichten : []).filter(istObjekt);
  const alt = new Map(altListe.map((n) => [String(n.id), n]));
  let altPersonen = null;
  const getAltPersonen = () => {
    if (!altPersonen) {
      altPersonen = new Map((Array.isArray(altM && altM.personen) ? altM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
    }
    return altPersonen;
  };
  const aus = resturlaubModus(altM) === "aus";
  const heuteEff = kalendertagEcht(heute) ? heute : betriebstag(jetzt);
  const j = jahr(heuteEff);
  const berlinJahr = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? jahr(betriebstag(new Date(t))) : null; };
  const hinweisJahrVon = (n) => (typeof n.hinweisJahr === "string" && /^\d{4}$/.test(n.hinweisJahr) ? n.hinweisJahr : berlinJahr(n.erstellt));
  const schonGeschickt = new Set(altListe.filter((n) => n.art === "urlaubVerfaellt" && j && hinweisJahrVon(n) === j).map((n) => String(n.personId)));
  /* hinweisJahr ist ein Server-Feld: gespeicherter Wert oder keiner. */
  const mitJahr = (n, vorher) => {
    const r = { ...n };
    if (vorher && "hinweisJahr" in vorher) r.hinweisJahr = vorher.hinweisJahr; else delete r.hinweisJahr;
    return r;
  };
  const angenommen = new Set();
  let nachrichten = neuM.nachrichten;
  if (Array.isArray(nachrichten)) {
    let nGeaendert = false;
    const neuNachrichten = nachrichten.flatMap((n) => {
      if (!istObjekt(n)) return [n];
      const vorher = alt.get(String(n.id));
      if (vorher) {
        /* L-1: keine Umwidmung von oder zu urlaubVerfaellt; bei bestehenden Hinweisen bleibt auch personId fest. */
        if ((n.art === "urlaubVerfaellt" || vorher.art === "urlaubVerfaellt") && n.art !== vorher.art) {
          nGeaendert = true;
          const r = { ...mitJahr(n, vorher), art: vorher.art };
          if (vorher.art === "urlaubVerfaellt" && "personId" in vorher) r.personId = vorher.personId;
          return [r];
        }
        if (vorher.art === "urlaubVerfaellt" && "personId" in vorher && String(n.personId) !== String(vorher.personId)) {
          nGeaendert = true;
          return [{ ...mitJahr(n, vorher), personId: vorher.personId }];
        }
        if ("hinweisJahr" in n || "hinweisJahr" in vorher) {
          nGeaendert = true;
          return [mitJahr(n, vorher)];
        }
        return [n];
      }
      if (n.art !== "urlaubVerfaellt") {
        if ("hinweisJahr" in n) { nGeaendert = true; return [mitJahr(n, null)]; }
        return [n];
      }
      if (n.personId === undefined || n.personId === null || n.personId === "") { nGeaendert = true; return []; }
      const pid = String(n.personId);
      const v = getAltPersonen().get(pid);
      const schon = (v && j && jahr(v.urlaubshinweis) === j) || schonGeschickt.has(pid);
      if (!voll || aus || schon || angenommen.has(pid)) { nGeaendert = true; return []; }
      angenommen.add(pid);
      nGeaendert = true;
      /* erstellt: der Wert des Clients nur, wenn er höchstens einen Tag von der Serverzeit abweicht (sonst Serverzeit) —
         so bleibt der Stand des schreibenden Clients gleich dem gespeicherten, ohne dass ein Altdatum (a) aushebelt. */
      const t = Date.parse(n.erstellt || "");
      const ok = Number.isFinite(t) && Math.abs(t - jetzt.getTime()) <= 24 * 3600 * 1000 && berlinJahr(n.erstellt) === j;
      return [{ ...n, erstellt: ok ? new Date(t).toISOString() : jetzt.toISOString(), hinweisJahr: j }];
    });
    if (nGeaendert) nachrichten = neuNachrichten;
  }
  /* Server-Feld: gespeicherter Wert, für angenommene Hinweise der Betriebstag. */
  let personen = neuM.personen;
  if (Array.isArray(personen)) {
    /* Defense-in-Depth: `urlaubshinweis` steht unverändert in VOLL_PERSON und PERSONENFELDER (unabhängig von rolleTag/ichTag);
       `sichtQuelle` (sichtPersonenQuelle, injiziert zur Vermeidung eines Importzyklus) prüft zudem `lohnTag`, Objekt-Elemente und eindeutige IDs. */
    const unveraendert = angenommen.size === 0 && istObjekt(altM) && Array.isArray(altM.personen)
      && ((altM.personen === personen && personenEindeutig(altM.personen))
        || (typeof sichtQuelle === "function" && sichtQuelle(personen)?.quelle === altM.personen));
    if (!unveraendert) {
      let pGeaendert = angenommen.size > 0;
      if (!pGeaendert) {
        const altP = getAltPersonen();
        for (let i = 0; i < personen.length; i++) {
          const p = personen[i];
          if (!istObjekt(p)) continue;
          const v = altP.get(String(p.id));
          const hatV = !!(v && "urlaubshinweis" in v);
          if (hatV ? (!("urlaubshinweis" in p) || p.urlaubshinweis !== v.urlaubshinweis) : ("urlaubshinweis" in p)) {
            pGeaendert = true;
            break;
          }
        }
      }
      if (pGeaendert) {
        const altP = getAltPersonen();
        personen = personen.map((p) => {
          if (!istObjekt(p)) return p;
          const r = { ...p };
          const v = altP.get(String(p.id));
          /* Angenommen: der Stichtag des Clients nur, wenn er im laufenden Jahr und nicht nach heute liegt, sonst der Betriebstag. */
          if (angenommen.has(String(p.id))) {
            const c = typeof p.urlaubshinweis === "string" && kalendertagEcht(p.urlaubshinweis) ? p.urlaubshinweis : "";
            r.urlaubshinweis = c && jahr(c) === j && c <= heuteEff ? c : heuteEff;
          }
          else if (v && "urlaubshinweis" in v) r.urlaubshinweis = v.urlaubshinweis;
          else delete r.urlaubshinweis;
          return r;
        });
      }
    }
  }
  return nachrichten === neuM.nachrichten && personen === neuM.personen ? neuM : { ...neuM, nachrichten, personen };
}

/** Geht dieser Resturlaub-Hinweis nie hinaus? Aus Test- und Demobetrieben nie (Mail und Push), unabhängig von
    CENTRIC_TESTRAUM_MAIL: keine Nachricht aus Demo- oder Prüfbetrieben an echte Personen (E-14). */
export function resturlaubHinweisNieHinaus(raum, m, n) {
  return istObjekt(n)
    && (n.art === "urlaubVerfaellt" || (istObjekt(n.quelle) && n.quelle.art === "urlaubshinweis"))
    && istTestOderDemoraum(raum, m);
}

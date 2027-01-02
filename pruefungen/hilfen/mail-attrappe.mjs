/* ==========================================================================
   MAIL-ATTRAPPE FÜR DIE ONBOARDING-STRECKE (P1-D1) — nur lokal, kein Netz

   Ersetzt in einer Prüfung den EINEN Versandpunkt der Anwendung (`sendeMail`
   in server/lib/post.mjs) durch ein Postfach im Arbeitsspeicher. Es gibt
   keinen Socket, keinen Anbieter, keine Adresse außerhalb des Prozesses:
   die Attrappe schreibt nur in ein Feld, das die Prüfung selbst hält.

   Benutzung in der Prüfdatei (vi.mock wird dort hochgezogen, deshalb dort):

     const post = vi.hoisted(() => ({ mails: [], sperre: null }));
     vi.mock("../server/lib/post.mjs", async (original) => {
       const { attrappeSendeMail } = await import("./hilfen/mail-attrappe.mjs");
       return { ...(await original()), sendeMail: attrappeSendeMail(post) };
     });

   Empfänger sind nur Adressen der reservierten Beispieldomains (example.org,
   example.com, example.net, *.invalid, *.test): Alles andere lehnt die
   Attrappe ab, damit eine Prüfung nie mit einer echten Adresse arbeitet.
   Die Mails tragen Text und Betreff genau so, wie der Versand sie bekäme;
   daraus liest die Prüfung Link und Token wie ein Mensch aus dem Postfach.
   ========================================================================== */

const ERLAUBT = /@(?:[a-z0-9-]+\.)*(?:example\.(?:org|com|net)|[a-z0-9-]+\.invalid|[a-z0-9-]+\.test)$/i;

/**
 * Baut die Ersatzfunktion für `sendeMail`.
 * @param {{mails: {an: string, betreff: string, text: string, opt: object}[], sperre?: null | ((an: string) => object | null)}} post
 *   `sperre`: Prüfung kann einen Versandfehler vorgeben (Antwort statt Zustellung), z. B. { ok: false, klasse: "temporaer" }.
 */
export function attrappeSendeMail(post) {
  return async (an, betreff, text, opt = {}) => {
    if (typeof an !== "string" || !ERLAUBT.test(an))
      throw new Error("Mail-Attrappe: nur Adressen reservierter Beispieldomains sind erlaubt");
    const vorgabe = typeof post.sperre === "function" ? post.sperre(an) : null;
    if (vorgabe) return vorgabe;
    post.mails.push({ an: an.toLowerCase(), betreff, text, opt });
    return { ok: true, trocken: true, an, betreff };
  };
}

/** Alle Mails an eine Adresse, in der Reihenfolge des Eingangs. */
export const mailsAn = (post, adresse) => post.mails.filter((m) => m.an === String(adresse).toLowerCase());

/** Das Token aus dem Link `…<pfad>#token=<token>` einer Mail (null, wenn die Mail keinen solchen Link trägt). */
export function tokenAusMail(mail, pfad) {
  if (!mail) return null;
  const m = new RegExp(`${pfad.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}#token=([A-Za-z0-9_-]+)`).exec(mail.text);
  return m ? m[1] : null;
}

/** Die n-te Mail (1-basiert) an `adresse`, die einen Link `pfad` trägt, als Token. */
export function tokenAn(post, adresse, pfad, n = 1) {
  const mit = mailsAn(post, adresse).filter((m) => tokenAusMail(m, pfad) !== null);
  return mit[n - 1] ? tokenAusMail(mit[n - 1], pfad) : null;
}

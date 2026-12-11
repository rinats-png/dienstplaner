/* ==========================================================================
   HAT DER AUFRUFER AUFGELEGT?

   server.mjs beantwortet eine Ausnahme eines Handlers mit 500 (oder 503) und
   einer Protokollzeile — außer der Aufrufer ist nicht mehr da. Woran man das
   erkennt, ist nicht `req.destroyed`: Node beendet den Lesestrom der Anfrage
   (autoDestroy), sobald ihr Rumpf vollständig gelesen ist. Nach jedem POST,
   PUT oder DELETE mit Rumpf ist `req.destroyed` deshalb wahr, auch wenn die
   Verbindung noch steht. Ein Handlerfehler bliebe dann ohne Antwort, ohne
   Protokoll und ohne Zählung („5xx"), und die Verbindung hinge bis zum
   Auflegen des Aufrufers.

   Maßgeblich ist die Verbindung selbst: Antwort oder Socket zerstört.
   ========================================================================== */

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @returns {boolean} wahr, wenn niemand mehr auf eine Antwort wartet
 */
export function aufruferAufgelegt(req, res) {
  if (res.destroyed) return true;
  const sock = req.socket;
  return !sock || sock.destroyed === true;
}

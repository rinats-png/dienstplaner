/* Antwort auf Fehler an der Verbindung selbst (Ereignis "clientError" des HTTP-Servers).
   Eine Zeitüberschreitung (ERR_HTTP_REQUEST_TIMEOUT) kann Node auch melden, wenn die Anfrage schon vollständig
   angekommen ist und nur die Ereignisschleife belegt war. Wird die Verbindung dann nur halb geschlossen, liest der
   Parser die Anfrage trotzdem, der Handler speichert, und der Aufrufer hat bereits eine endgültige Absage (400).
   Deshalb: 408 (für den Offline-Puffer "vorübergehend") und die Verbindung ganz abbauen. */
export function verbindungsfehlerBeantworten(fehler, socket) {
  if (fehler?.code === "ECONNRESET" || !socket.writable) { socket.destroy(); return; }
  if (fehler?.code === "ERR_HTTP_REQUEST_TIMEOUT") {
    socket.write("HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
}

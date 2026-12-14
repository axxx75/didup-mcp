/**
 * Lock su file per non sovrapporre due esecuzioni dello snapshot.
 *
 * Il file contiene il PID di chi lo tiene. Un lock e' considerato ORFANO (e viene
 * rimosso) se il processo non esiste piu' oppure se e' piu' vecchio di `staleMs`:
 * cosi' un kill -9, un crash o uno spegnimento non bloccano gli aggiornamenti per
 * sempre. Il limite di eta' copre anche il riuso del PID da parte di un altro processo.
 */
import { open, readFile, stat, unlink } from "node:fs/promises";

export const STALE_MS = 10 * 60_000;

/** true se esiste un processo con questo PID (EPERM = esiste ma e' di un altro utente). */
export function processoVivo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

async function crea(path) {
  const fh = await open(path, "wx", 0o600);
  try {
    await fh.writeFile(String(process.pid));
  } finally {
    await fh.close();
  }
}

/**
 * Prova a prendere il lock. Restituisce:
 *   { preso: true }                          lock nostro
 *   { preso: true, orfano: { pid, motivo } } lock orfano rimosso e ripreso
 *   { preso: false, pid }                    un'altra esecuzione e' in corso
 */
export async function prendiLock(path, { staleMs = STALE_MS, vivo = processoVivo } = {}) {
  try {
    await crea(path);
    return { preso: true };
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }

  let pid = null;
  let eta = 0;
  try {
    pid = Number.parseInt((await readFile(path, "utf8")).trim(), 10);
    eta = Date.now() - (await stat(path)).mtimeMs;
  } catch (e) {
    // sparito nel frattempo: l'altra esecuzione ha appena finito
    if (e.code !== "ENOENT") throw e;
  }

  const motivo = !Number.isInteger(pid)
    ? "PID illeggibile"
    : !vivo(pid)
      ? "processo terminato"
      : eta > staleMs
        ? `più vecchio di ${Math.round(staleMs / 60_000)} minuti`
        : null;
  if (!motivo) return { preso: false, pid };

  await unlink(path).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  try {
    await crea(path);
  } catch (e) {
    // un altro processo ha ripulito e preso il lock un istante prima di noi
    if (e.code === "EEXIST") return { preso: false, pid: null };
    throw e;
  }
  return { preso: true, orfano: { pid: Number.isInteger(pid) ? pid : null, motivo } };
}

/** Rilascia il lock solo se e' ancora nostro. */
export async function lasciaLock(path) {
  try {
    const pid = Number.parseInt((await readFile(path, "utf8")).trim(), 10);
    if (pid === process.pid) await unlink(path);
  } catch {
    // gia' rimosso: niente da fare
  }
}

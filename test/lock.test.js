import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { prendiLock, lasciaLock, processoVivo } from "../src/lock.js";

const nuovoPath = () => join(mkdtempSync(join(tmpdir(), "didup-lock-")), "argo.json.lock");
/** PID che sicuramente non esiste (oltre il massimo di Linux e macOS). */
const PID_MORTO = 2 ** 22 + 12345;

test("processoVivo: il nostro PID sì, uno inesistente no", () => {
  assert.equal(processoVivo(process.pid), true);
  assert.equal(processoVivo(PID_MORTO), false);
  assert.equal(processoVivo(NaN), false);
});

test("lock libero: preso, rilasciato, ripreso", async () => {
  const path = nuovoPath();
  assert.deepEqual(await prendiLock(path), { preso: true });
  assert.equal(readFileSync(path, "utf8"), String(process.pid));
  await lasciaLock(path);
  assert.equal(existsSync(path), false);
  assert.deepEqual(await prendiLock(path), { preso: true });
});

test("lock di un processo vivo e recente: non si tocca", async () => {
  const path = nuovoPath();
  writeFileSync(path, "4242");
  const r = await prendiLock(path, { vivo: () => true });
  assert.deepEqual(r, { preso: false, pid: 4242 });
  assert.equal(readFileSync(path, "utf8"), "4242");
});

test("lock orfano (processo terminato, es. dopo kill -9): rimosso e ripreso", async () => {
  const path = nuovoPath();
  writeFileSync(path, String(PID_MORTO));
  const r = await prendiLock(path);
  assert.equal(r.preso, true);
  assert.deepEqual(r.orfano, { pid: PID_MORTO, motivo: "processo terminato" });
  assert.equal(readFileSync(path, "utf8"), String(process.pid));
});

test("lock troppo vecchio (PID riusato da un altro processo): rimosso", async () => {
  const path = nuovoPath();
  writeFileSync(path, "4242");
  const unOraFa = new Date(Date.now() - 3_600_000);
  utimesSync(path, unOraFa, unOraFa);
  const r = await prendiLock(path, { vivo: () => true });
  assert.equal(r.preso, true);
  assert.match(r.orfano.motivo, /più vecchio di 10 minuti/);
});

test("lock con contenuto illeggibile: rimosso", async () => {
  const path = nuovoPath();
  writeFileSync(path, "");
  const r = await prendiLock(path);
  assert.equal(r.preso, true);
  assert.equal(r.orfano.motivo, "PID illeggibile");
});

test("lasciaLock non cancella il lock di un altro processo", async () => {
  const path = nuovoPath();
  writeFileSync(path, "4242");
  await lasciaLock(path);
  assert.equal(readFileSync(path, "utf8"), "4242");
});

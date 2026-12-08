import type { Server } from 'node:http';
import type { FocusSim } from './sim.mjs';
import type { SefazSim } from './sefaz.mjs';

/** Servidor HTTP da Focus simulada e da SEFAZ simulada (ver server.mjs). */
export function createSimServer(
  sim: FocusSim,
  opts?: { dataFile?: string; sefaz?: SefazSim; hangMs?: number },
): Server;

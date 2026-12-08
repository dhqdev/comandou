import type { Server } from 'node:http';
import type { FocusSim } from './sim.mjs';

/** Servidor HTTP da Focus simulada (ver server.mjs). */
export function createSimServer(sim: FocusSim, opts?: { dataFile?: string }): Server;

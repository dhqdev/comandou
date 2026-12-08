#!/usr/bin/env node
/**
 * Focus NFe simulada (só para desenvolvimento). Sem dependências: `node tools/focus-simulada/server.mjs`.
 *
 * Variáveis:
 *   FOCUS_SIM_PORT        porta (padrão 4010)
 *   FOCUS_SIM_HOST        endereço que escuta (padrão 127.0.0.1; no Docker, 0.0.0.0)
 *   FOCUS_SIM_PUBLIC_URL  endereço que o navegador usa para abrir o DANFE e a consulta do QR Code
 *                         (padrão http://localhost:<porta>)
 *   FOCUS_SIM_UF          estado da chave de acesso (padrão SP)
 *   FOCUS_SIM_DELAY_MS    quanto o modo "demorar" espera para autorizar (padrão 6000)
 *   FOCUS_SIM_DATA        arquivo .json para guardar as notas entre reinícios (padrão: só na memória)
 *
 * No Comandou: FOCUS_NFE_URL_HOMOLOGACAO=http://localhost:4010 (e, para o modo revenda,
 * FOCUS_NFE_URL_PRODUCAO também). Guia: tools/focus-simulada/README.md.
 *
 * O mesmo servidor é a SEFAZ simulada do emissor próprio (rotas /sefaz/<serviço>, SOAP 1.2):
 * no Comandou, SEFAZ_SIMULADA_URL=http://localhost:4010 (nunca em produção).
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FocusSim, noteXml } from './sim.mjs';
import { SefazSim, operationOf } from './sefaz.mjs';
import { consultPage, danfePage, panelPage, sefazConsultPage } from './pages.mjs';

const MAX_BODY = 8 * 1024 * 1024; // certificado em base64 cabe folgado

/**
 * Monta o servidor HTTP em volta de uma FocusSim (e da SefazSim do emissor próprio). Exportado
 * para os testes. `hangMs`: quanto a SEFAZ "que não responde" segura a conexão antes de cortar.
 */
export function createSimServer(sim, { dataFile, sefaz = new SefazSim(), hangMs = 30_000 } = {}) {
  const save = () => {
    if (!dataFile) return;
    try {
      writeFileSync(`${dataFile}.tmp`, JSON.stringify(sim.snapshot()));
      renameSync(`${dataFile}.tmp`, dataFile);
    } catch (err) {
      console.error(`[focus-simulada] não deu para gravar ${dataFile}: ${err.message}`);
    }
  };
  return createServer((req, res) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        res.writeHead(413).end();
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      const url = new URL(req.url, 'http://sim');
      const html = (code, page) => {
        res.writeHead(code, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(page);
      };
      const back = () => {
        save();
        res.writeHead(303, { Location: '/' }).end();
      };

      // ------------------------------------------------ SEFAZ simulada (emissor próprio)
      if (req.method === 'POST' && /^\/sefaz(\/|$)/.test(url.pathname)) {
        const operation = operationOf(url.pathname, String(req.headers['content-type'] ?? ''));
        const out = sefaz.handle({ operation, body: raw });
        if (out.hang) {
          // A SEFAZ recebeu e não responde: o emissor desiste antes e consulta pela chave.
          setTimeout(() => res.destroy(), hangMs).unref();
          return;
        }
        res.writeHead(out.status, {
          'Content-Type': 'application/soap+xml; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        return res.end(out.body);
      }
      if (req.method === 'GET' && url.pathname === '/sefaz/consulta') {
        const p = url.searchParams.get('p') ?? url.searchParams.get('chNFe') ?? '';
        const key = p.split('|')[0].replace(/\D/g, '').slice(0, 44);
        return html(200, sefazConsultPage(sefaz.notes.get(key), key));
      }
      if (url.pathname === '/_sim/sefaz/estado' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(
          JSON.stringify({
            mode: sefaz.mode,
            held: sefaz.held,
            cancelRefuse: sefaz.cancelRefuse,
            notes: [...sefaz.notes.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
            voided: sefaz.voided,
            log: sefaz.log,
          }),
        );
      }
      if (req.method === 'POST' && url.pathname === '/_sim/sefaz/modo') {
        sefaz.setMode(new URLSearchParams(raw).get('mode') ?? '');
        return back();
      }
      if (req.method === 'POST' && url.pathname === '/_sim/sefaz/voltou') {
        sefaz.settle();
        return back();
      }
      if (req.method === 'POST' && url.pathname === '/_sim/sefaz/cancelamento') {
        sefaz.cancelRefuse = !sefaz.cancelRefuse;
        return back();
      }
      if (req.method === 'POST' && url.pathname === '/_sim/sefaz/limpar') {
        sefaz.reset();
        return back();
      }

      // ------------------------------------------------ painel da simulação (navegador)
      if (url.pathname === '/' && req.method === 'GET') return html(200, panelPage(sim, sefaz));
      if (url.pathname === '/_sim/estado' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        const notes = [...sim.notes.values()]
          .map((n) => {
            sim.view(n); // "demorar": autoriza quando dá o tempo, mesmo sem o Comandou consultar
            const { payload: _p, ...rest } = n;
            return rest;
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return res.end(
          JSON.stringify({ mode: sim.mode, cancelRefuse: sim.cancelRefuse, notes, log: sim.log }),
        );
      }
      if (req.method === 'POST' && url.pathname === '/_sim/modo') {
        sim.setMode(new URLSearchParams(raw).get('mode') ?? '');
        return back();
      }
      if (req.method === 'POST' && url.pathname === '/_sim/sefaz-voltou') {
        sim.settleContingency();
        return back();
      }
      if (req.method === 'POST' && url.pathname === '/_sim/cancelamento') {
        sim.cancelRefuse = !sim.cancelRefuse;
        return back();
      }
      if (req.method === 'POST' && url.pathname === '/_sim/limpar') {
        sim.reset();
        return back();
      }
      const xml = /^\/_sim\/xml\/(.+)$/.exec(url.pathname);
      if (xml && req.method === 'GET') {
        const note = sim.notes.get(decodeURIComponent(xml[1]));
        if (!note) return html(404, 'Nota não encontrada');
        res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
        return res.end(noteXml(note));
      }

      // ------------------------------------------------ API da Focus
      let body;
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(
            JSON.stringify({ codigo: 'requisicao_invalida', mensagem: 'JSON inválido' }),
          );
        }
      }
      const out = sim.handle({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        body,
      });
      if (req.method !== 'GET') save();
      if (out.type === 'html') {
        const b = out.body;
        return html(
          out.status,
          b.page === 'danfe' ? danfePage(b.note) : consultPage(b.note, b.key),
        );
      }
      if (out.type === 'xml' || out.type === 'pdf') {
        res.writeHead(out.status, {
          'Content-Type': out.type === 'xml' ? 'application/xml; charset=utf-8' : 'application/pdf',
        });
        return res.end(out.body);
      }
      res.writeHead(out.status, { 'Content-Type': 'application/json', ...(out.headers ?? {}) });
      res.end(JSON.stringify(out.body ?? {}));
    });
  });
}

function main() {
  const port = Number(process.env.FOCUS_SIM_PORT ?? 4010);
  const host = process.env.FOCUS_SIM_HOST ?? '127.0.0.1';
  const dataFile = process.env.FOCUS_SIM_DATA || undefined;
  const sim = new FocusSim({
    publicUrl: process.env.FOCUS_SIM_PUBLIC_URL || `http://localhost:${port}`,
    uf: process.env.FOCUS_SIM_UF || 'SP',
    delayMs: Number(process.env.FOCUS_SIM_DELAY_MS ?? 6000),
  });
  if (dataFile) {
    try {
      sim.restore(JSON.parse(readFileSync(dataFile, 'utf8')));
    } catch {
      /* arquivo novo */
    }
  }
  createSimServer(sim, { dataFile }).listen(port, host, () => {
    console.log(`Focus NFe simulada em http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(`No Comandou: FOCUS_NFE_URL_HOMOLOGACAO=http://localhost:${port}`);
    console.log(`Emissor próprio: SEFAZ_SIMULADA_URL=http://localhost:${port}`);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();

// Programa falso do tratamento da nota de voz (assets/audio/voice_enhance.py) para os testes da
// API: responde como o de verdade (OGG no stdout, `@@stats {...}` no stderr), sem Python. O que
// tiver no áudio escolhe o caso: FALHA, DEMORA, NAOOGG ou AMBIENTE (devolve as variáveis que
// recebeu, para conferir que nenhum segredo da API vai junto).
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  const input = Buffer.concat(chunks).toString('latin1');
  const format = process.argv[process.argv.indexOf('--format') + 1];
  const stats = (o) => process.stderr.write(`@@stats ${JSON.stringify(o)}\n`);
  if (input.includes('FALHA')) {
    stats({ ok: false, error: 'falhou de propósito' });
    process.exit(1);
  }
  if (input.includes('DEMORA')) return void setTimeout(() => undefined, 60_000);
  if (input.includes('NAOOGG')) {
    process.stdout.write('isto não é OGG'.padEnd(100, '.'));
    return stats({ ok: true, seconds: 3 });
  }
  const extra = input.includes('AMBIENTE') ? JSON.stringify(Object.keys(process.env)) : '';
  process.stdout.write(
    Buffer.concat([
      Buffer.from('OggS'),
      Buffer.alloc(80),
      Buffer.from(`TRATADO:${format}${extra}`),
    ]),
  );
  stats({ ok: true, seconds: 7.4, format, noiseDb: -50 });
});

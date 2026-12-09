/** Pedaço no formato do JSON do Siscomex, mais itens de enchimento até passar de mil. */
export function tabelaDeTeste(extra = 1000) {
  const vigente = { Data_Inicio: '01/04/2022', Data_Fim: '31/12/9999' };
  const n = (Codigo: string, Descricao: string, fim?: string) => ({
    Codigo,
    Descricao,
    ...vigente,
    ...(fim ? { Data_Fim: fim } : {}),
  });
  const enchimento = Array.from({ length: extra }, (_, i) => {
    const c = String(90000000 + i);
    return n(`${c.slice(0, 4)}.${c.slice(4, 6)}.${c.slice(6)}`, `-- Item de enchimento ${i}`);
  });
  return {
    Data_Ultima_Atualizacao_NCM: 'Vigente a partir de 01/04/2025',
    Ato: 'Resolução Gecex nº 812/2025',
    Nomenclaturas: [
      n('22', 'Bebidas, líquidos alcoólicos e vinagres.'),
      n(
        '22.02',
        'Águas, incluindo as águas minerais e as águas gaseificadas, adicionadas de açúcar.',
      ),
      n(
        '2202.10.00',
        '- Águas, incluindo as águas minerais e as águas gaseificadas, adicionadas de açúcar',
      ),
      n('2202.9', '- Outras:'),
      n('2202.99.00', '-- Outras'),
      n('2202.99.10', '-- Item que saiu da tabela', '31/03/2024'),
      n('2106.90', '- Outras:'),
      n('2106', 'Preparações alimentícias não especificadas nem compreendidas noutras posições.'),
      n('2106.90.90', '-- Outras'),
      ...enchimento,
    ],
  };
}

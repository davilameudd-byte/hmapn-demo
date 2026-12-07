const operacoes = new Map([
  ['perfil', ['gestor', 'colaborador']],
  ['catalogo', ['gestor', 'colaborador']],
  ['pedido', ['gestor', 'colaborador']],
  ['base', ['gestor']],
  ['grade', ['gestor']],
  ['contagem', ['gestor', 'colaborador']],
  ['inventario', ['gestor']],
  ['ajuste', ['gestor']],
]);

export function podeExecutar(perfil, acao) {
  return operacoes.get(acao)?.includes(perfil) ?? false;
}

export function catalogoOperacional(produtos, setores, operadores = []) {
  return {
    produtos: produtos.map(({ codigo, descricao, categoria, unidade, saldo }) => ({
      codigo, descricao, categoria, unidade, saldo,
    })),
    setores: setores.map(({ codigo, nome }) => ({ codigo, nome })),
    operadores,
  };
}

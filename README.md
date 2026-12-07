# HMAPN · Controle logístico

Programa do almoxarifado: entradas e saídas, estoque, consumo por setor, valores, etiquetas com QR e cadastro em lote.
Endereço oficial: https://davilameudd-byte.github.io/hmapn-demo/

## Como funciona

- **Tela:** GitHub Pages (este repositório). Sem login, abre uma demonstração com dados fictícios.
- **Login e gravação:** Supabase (plano gratuito). A função `supabase/functions/adao` confere quem entrou e é o **único caminho que grava** na Planilha Adão.
- **Dados:** Planilha Adão no Google Sheets, privada. Abas: `Produtos`, `Setores`, `Pedidos`, `Movimentos`, `Referência de consumo` e `Operadores`.

## Perfis

| Perfil | O que vê |
| --- | --- |
| `gestor` | Tudo: gestão, consumo, estoque, etiquetas, lançamentos e cadastro em lote |
| `colaborador` | Só **Entradas e saídas** |

Para dar acesso, inclua o e-mail na tabela `adao.acessos` do Supabase (SQL Editor):

```sql
insert into adao.acessos (email, perfil) values ('pessoa@exemplo.com', 'colaborador');
```

## Quem lançou

Com nomes na aba `Operadores` (coluna A, a partir da linha 2), cada pedido exige escolher quem está lançando.
O nome vai para a coluna I de `Pedidos` e a coluna P de `Movimentos`; a conta que enviou vai para a coluna J de `Pedidos`.
Com a aba vazia ou ausente, o lançamento funciona sem nome.

## Regras de cálculo

- **CMD:** valor da aba `Referência de consumo` quando houver; senão, saídas dos últimos 30 dias ÷ dias observados.
- **CMM:** sempre estimado, CMD × 30.
- **Cobertura:** saldo ÷ CMD. Crítico até 7 dias; sobra acima de 90 dias.
- Um pedido sem resposta fica guardado no navegador e pode ser reenviado com o mesmo código, sem duplicar.

## Alterar o código

Edite os módulos (`unificado.js`, `logistica.js`, `graficos.js`, `acesso-web.js`) e gere o pacote:

```bash
python ferramentas/gerar_painel.py
node --test tests/*.test.mjs
python tests/check_publication.py
```

A função do Supabase é publicada com `supabase functions deploy adao`.

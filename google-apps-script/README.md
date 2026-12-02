# HMAPN · Controle de materiais

Piloto em Google Sheets e Apps Script com oito produtos fictícios, cinco setores e quantidades em unidades inteiras da embalagem cadastrada.

## HMAPN no GitHub Pages

O site unificado usa uma janela de conexão do Google para operar a planilha privada. No projeto, instale também `Conexao.gs` e `AutorizarGitHub.html` antes de implantar. Mantenha **Somente eu** enquanto a operação for de uma única conta. A origem do site fica em `AutorizarGitHub.html` e deve ser a origem HTTPS do seu GitHub Pages.

No site, clique em **Conectar ao Google**, use a URL `/exec` da implantação e entre com a conta autorizada. A janela deve ficar aberta durante a consulta e o lançamento. O código público contém exemplos fictícios e o endereço da planilha fica no projeto privado.

## Como usar

- **Entrada:** abra Entrada, busque o produto, informe a quantidade e clique em Adicionar. Confira o carrinho e confirme a entrada.
- **Saída:** selecione um setor, adicione os itens e confirme a saída. O mesmo setor vale para todo o pedido. Se algum produto estiver sem saldo suficiente, o pedido inteiro é recusado e o carrinho fica disponível para correção.
- **Confirmação pendente:** use **Reenviar o mesmo pedido** na mesma aba. O painel reutiliza o identificador para recuperar o resultado de um pedido que já foi gravado.

## Instalar uma cópia nova

1. No [Apps Script](https://script.google.com/home), clique em **Novo projeto**. O Apps Script executa o painel e as regras de estoque.
2. Cole `Code.gs` em `Código.gs` e adicione um arquivo de script `Relatorio` com o conteúdo de `Relatorio.gs`. Em **Adicionar um arquivo → HTML**, crie `Painel` e `Indicadores` e cole os HTML correspondentes.
3. Em **Configurações do projeto**, marque a opção de mostrar o manifesto. No editor, substitua `appsscript.json` pelo arquivo deste pacote. O manifesto ativa o serviço do Sheets e limita o acesso aos arquivos usados pelo app. Salve.
4. Selecione `configurarHmapn` e clique em **Executar**. Autorize a conta proprietária do piloto. O registro de execução mostra o link da nova planilha. Executar novamente usa a mesma base.
5. Em **Implantar → Nova implantação → App da Web**, selecione **Executar como eu** e **Apenas eu**. Copie o endereço terminado em `/exec`. [Guia do Google Apps Script](https://developers.google.com/apps-script/guides/web)

## Dados para o dashboard

| Aba | Uma linha por | Junção e uso |
| --- | --- | --- |
| Produtos | Material | `codigo` liga a `Movimentos.codigo_produto`. Use `saldo_atual` para posição de estoque e `saldo_inicial` como abertura. |
| Setores | Setor | `codigo_setor` liga a `Pedidos.codigo_setor` e `Movimentos.codigo_setor`. |
| Pedidos | Pedido confirmado | `pedido_id` liga a Movimentos. Conte pedidos nesta aba. A coluna `assinatura` é operacional. |
| Movimentos | Produto distinto do pedido | Use `movimento_id` como chave. A linha registra categoria, unidade, quantidade, saldo anterior e posterior. `variacao_saldo` tem sinal negativo na saída. |

Entradas são recebimentos no almoxarifado e ficam sem setor de destino. Use `data_hora` para horário local e `data_hora_utc` para integrações. Agrupe as quantidades por unidade ao consolidar volumes.

## Indicadores logísticos

Use o link **Indicadores logísticos** no topo do painel para abrir a **Central de Inteligência Logística**. O período inicial traz os últimos 30 dias no horário de Brasília. O filtro de setor recorta os pedidos de saída. A Central mostra pedidos, linhas e volumes por unidade para cada setor no período e no dia indicado pela data final. A posição de estoque mostra o saldo atual geral. O painel consulta a planilha automaticamente a cada 15 segundos enquanto a aba estiver visível e também aceita atualização manual.

O painel só acrescenta registros ao histórico. As abas têm proteção de edição, mas o proprietário da planilha pode alterá-las. O piloto usa acesso privado e ainda exige validação de permissões e carga antes do uso por uma equipe.

## Conferência rápida

Na base nova, registre a entrada de 5 caixas de `MAT-001`. A posição vai de 40 para 45. Depois registre uma saída para a UTI com 2 caixas de `MAT-001` e 3 de `MAT-002`. Os saldos devem ficar em 43 e 27. Os itens dessa saída aparecem em duas linhas com o mesmo ID do pedido. Tente uma saída com 1 de `MAT-001` e 28 de `MAT-002` e confira que o pedido é bloqueado com os saldos em 43 e 27.

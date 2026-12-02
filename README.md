# HMAPN · Controle logístico

O HMAPN reúne gestão, consumo por setor, estoque, grade e registro de entradas e saídas no [GitHub Pages](https://davilameudd-byte.github.io/hmapn-demo/).

## Começar

1. Abra o painel e clique em **Conectar ao Google**. Use o endereço de implantação do HMAPN e a conta autorizada. A sessão com dados reais abre na mesma aba, pelo endereço do Apps Script com `?pagina=indicadores`.
2. Abra **Controle de materiais → Importar grade de novos materiais** para colar código e quantidade inicial. Descrição, unidade e categoria são opcionais. Se o código já existe, a grade preserva o saldo e o histórico.
3. Em **Entradas e saídas**, escolha o tipo. Na saída, escolha um setor e adicione todos os materiais antes de confirmar.
4. Abra **Visão de gestão** ou **Consumo por setor**. O painel consulta a planilha conectada a cada 15 segundos enquanto a aba está visível. Uma confirmação também pede nova leitura da base.

O botão **Experimentar com dados fictícios** abre uma demonstração independente.

## Indicadores

- Os pedidos de saída são contados por ID e as linhas correspondem aos materiais do pedido. Volumes mantêm a unidade cadastrada.
- O consumo por setor é calculado a partir das saídas registradas. O CMD é a quantidade de saída dividida pelos dias corridos observados. O CMM estimado é o CMD multiplicado por 30. A janela começa no primeiro dia com histórico disponível ou na data inicial do filtro, o que vier depois.
- A cobertura geral divide o saldo atual pelo CMD do material para todos os setores. Um saldo atual geral pode aparecer em análises de janelas históricas.
- Em **Controle de materiais**, selecione um código para ver saldo, CMD geral, CMM estimado e cobertura. O gráfico de cobertura usa faixas de 7 e 30 dias para facilitar a leitura.

## Código e dados

O site público contém a interface e exemplos fictícios. A planilha e o projeto Apps Script ficam no Google. Para atualizar a versão privada, execute `python google-apps-script/gerar_indicadores.py`, copie o `Indicadores.html` gerado para o projeto e publique uma nova versão da implantação existente. A instalação está documentada em [google-apps-script/README.md](google-apps-script/README.md).

O importador local anterior continua em `local/` para consulta das instalações existentes. A edição web usa a Planilha Adão como fonte.

## Verificação

```powershell
py -3 -m unittest discover -s tests
py -3 tests/check_publication.py
```

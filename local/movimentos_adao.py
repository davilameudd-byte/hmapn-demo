"""Importação dos movimentos da Planilha Adão e agregação local de saídas."""

import datetime as dt
import json
import re
from collections import defaultdict


COLUNAS = (
    "movimento_id", "pedido_id", "data_hora", "tipo", "codigo_setor", "setor",
    "codigo_produto", "descricao", "categoria", "unidade", "quantidade", "variacao_saldo",
)

ESQUEMA = """
CREATE TABLE IF NOT EXISTS movimentos_adao (
    movimento_id TEXT PRIMARY KEY, pedido_id TEXT NOT NULL, data_hora TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK(tipo IN ('ENTRADA','SAIDA')), codigo_setor TEXT NOT NULL,
    setor TEXT NOT NULL, codigo_produto TEXT NOT NULL, descricao TEXT NOT NULL,
    categoria TEXT NOT NULL, unidade TEXT NOT NULL, quantidade INTEGER NOT NULL CHECK(quantidade > 0),
    variacao_saldo INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_adao_saidas ON movimentos_adao(tipo,codigo_setor,data_hora);
CREATE INDEX IF NOT EXISTS idx_adao_pedido ON movimentos_adao(pedido_id);
"""


def inteiro_planilha(valor):
    if re.fullmatch(r"-?\d{1,3}(?:\.\d{3})+", valor):
        valor = valor.replace(".", "")
    if not re.fullmatch(r"-?\d+", valor):
        raise ValueError
    return int(valor)


def validar_movimentos(entries):
    movimentos = {}
    for indice, item in enumerate(entries, start=2):
        try:
            valores = [str(item[coluna] if item[coluna] is not None else "").strip() for coluna in COLUNAS]
            mid, pid, data, tipo, codigo_setor, setor, codigo, nome, categoria, unidade, qtd, variacao = valores
            if not all((mid, pid, codigo, nome, categoria, unidade)) or tipo not in ("ENTRADA", "SAIDA"):
                raise ValueError
            if tipo == "SAIDA" and not (codigo_setor and setor):
                raise ValueError
            if tipo == "ENTRADA" and (codigo_setor or setor):
                raise ValueError
            data = dt.datetime.strptime(data, "%d/%m/%Y %H:%M:%S").isoformat(timespec="seconds")
            qtd, variacao = inteiro_planilha(qtd), inteiro_planilha(variacao)
            if not 0 < qtd <= (1 << 53) - 1 or variacao != (qtd if tipo == "ENTRADA" else -qtd):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            raise ValueError(f"Movimento inválido na linha {indice}. Exporte a aba Movimentos inteira em CSV.") from None
        registro = (mid, pid, data, tipo, codigo_setor, setor, codigo, nome, categoria, unidade, qtd, variacao)
        if mid in movimentos and movimentos[mid] != registro:
            raise ValueError(f"O movimento {mid} aparece com valores diferentes no CSV.")
        movimentos[mid] = registro
    return sorted(movimentos.values())


def novos_movimentos(conn, movimentos):
    novos = []
    pedidos = {}
    for registro in movimentos:
        mid, pedido, data, tipo, codigo_setor, *_ = registro
        confirmado = conn.execute("SELECT * FROM movimentos_adao WHERE movimento_id=?", (mid,)).fetchone()
        if confirmado is not None:
            if tuple(confirmado) != registro:
                raise ValueError(f"O movimento {mid} diverge do histórico já importado.")
            continue
        chave = (data, tipo, codigo_setor)
        if pedido not in pedidos:
            existente = conn.execute(
                "SELECT data_hora,tipo,codigo_setor FROM movimentos_adao WHERE pedido_id=? LIMIT 1", (pedido,)
            ).fetchone()
            pedidos[pedido] = tuple(existente) if existente else chave
        if pedidos[pedido] != chave:
            raise ValueError(f"O pedido {pedido} tem datas, tipos ou setores diferentes.")
        novos.append(registro)
    return novos


def resumir_saidas(conn, parametros):
    limite = []
    termos = ["tipo='SAIDA'"]
    argumentos = []
    for chave, operador in (("de", ">="), ("ate", "<=")):
        valor = parametros.get(chave, [""])[0]
        if valor:
            try:
                data = dt.date.fromisoformat(valor)
                if data.isoformat() != valor:
                    raise ValueError
            except ValueError:
                raise ValueError("Informe datas válidas para filtrar as saídas.") from None
            limite.append(valor)
            termos.append("data_hora" + operador + "?")
            argumentos.append(valor + ("T00:00:00" if chave == "de" else "T23:59:59"))
    if len(limite) == 2 and limite[0] > limite[1]:
        raise ValueError("A data inicial deve ser igual ou anterior à data final.")
    codigo_setor = parametros.get("setor", [""])[0]
    if codigo_setor:
        termos.append("codigo_setor=?")
        argumentos.append(codigo_setor)
    onde = " AND ".join(termos)
    opcoes = conn.execute("""SELECT codigo_setor,MAX(setor) AS setor FROM movimentos_adao
                             WHERE tipo='SAIDA' GROUP BY codigo_setor ORDER BY setor COLLATE NOCASE""")
    totais = conn.execute(f"""SELECT COUNT(DISTINCT pedido_id) AS pedidos,COUNT(*) AS itens,
                               COUNT(DISTINCT codigo_setor) AS setores
                               FROM movimentos_adao WHERE {onde}""", argumentos).fetchone()
    setores = [dict(row) for row in conn.execute(f"""SELECT codigo_setor,MAX(setor) AS setor,
               COUNT(DISTINCT pedido_id) AS pedidos,COUNT(*) AS itens
               FROM movimentos_adao WHERE {onde} GROUP BY codigo_setor ORDER BY pedidos DESC,setor""", argumentos)]
    volumes = defaultdict(dict)
    for codigo, unidade, quantidade in conn.execute(f"""SELECT codigo_setor,unidade,SUM(quantidade)
                  FROM movimentos_adao WHERE {onde} GROUP BY codigo_setor,unidade ORDER BY unidade""", argumentos):
        volumes[codigo][unidade] = quantidade
    for setor in setores:
        setor["volumes"] = volumes[setor["codigo_setor"]]
    materiais = conn.execute(f"""SELECT codigo_produto,MAX(descricao) AS descricao,unidade,SUM(quantidade) AS quantidade,
                    COUNT(DISTINCT pedido_id) AS pedidos FROM movimentos_adao WHERE {onde}
                    GROUP BY codigo_produto,unidade ORDER BY pedidos DESC,descricao,unidade LIMIT 100""", argumentos)
    importacao = conn.execute("SELECT MAX(imported_at) FROM imports WHERE kind='movimentos_adao'").fetchone()[0]
    return {"totais": dict(totais), "opcoes": [dict(row) for row in opcoes], "setores": setores,
            "materiais": [dict(row) for row in materiais], "importado_em": importacao}


def links_adao(root):
    try:
        config = json.loads((root / "configuracao.json").read_text(encoding="utf-8-sig"))
        painel = config.get("planilha_adao_painel", "")
        planilha = config.get("planilha_adao_id", "")
        gid = str(config.get("planilha_adao_movimentos_gid", ""))
        relatorios = config.get("pasta_relatorios_drive_id", "")
    except (OSError, ValueError, AttributeError):
        return {}
    links = {}
    if isinstance(painel, str) and re.fullmatch(r"https://script\.google\.com/macros/s/[\w-]+/exec", painel):
        links.update(registro=painel, vivo=painel + "?pagina=indicadores")
    if isinstance(planilha, str) and re.fullmatch(r"[\w-]+", planilha) and re.fullmatch(r"\d+", gid):
        links["csv"] = f"https://docs.google.com/spreadsheets/d/{planilha}/export?format=csv&gid={gid}"
    if isinstance(relatorios, str) and re.fullmatch(r"[\w-]+", relatorios):
        links["relatorios"] = f"https://drive.google.com/drive/folders/{relatorios}"
    return links

"""Monta o painel do Apps Script a partir dos mesmos arquivos do GitHub Pages."""
import argparse
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
DESTINO = Path(__file__).with_name("Indicadores.html")
ORIGEM = "https://davilameudd-byte.github.io/hmapn-demo/"


def montar():
    pagina = (ROOT / "index.html").read_text(encoding="utf-8")
    estilo = (ROOT / "unificado.css").read_text(encoding="utf-8")
    estilo = estilo.replace("url('./assets/", f"url('{ORIGEM}assets/")
    arquivos = ("logistica.js", "graficos.js", "conexao-drive.js", "acesso-web.js", "unificado.js")
    codigo = "\n".join((ROOT / nome).read_text(encoding="utf-8-sig") for nome in arquivos)
    codigo = re.sub(r"^import [^\n]+\n|^export ", "", codigo, flags=re.MULTILINE)
    return (pagina
            .replace('<html lang="pt-BR">', '<html lang="pt-BR" data-hmapn-hospedado="sim" data-painel-url="<?= appUrl ?>">')
            .replace('name="hmapn-mode" content="demo"', 'name="hmapn-mode" content="drive"')
            .replace('<link rel="stylesheet" href="./unificado.css?v=3">', f"<style>\n{estilo}</style>")
            .replace('<script src="./etiquetas.js?v=1"></script>', "<script>\n" + (ROOT / "etiquetas.js").read_text(encoding="utf-8") + "\n</script>")
            .replace('<script type="module" src="./unificado.js?v=5"></script>', f"<script>\n(() => {{\n{codigo}\n}})();\n</script>"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    resultado = montar()
    if args.check:
        if DESTINO.read_text(encoding="utf-8") != resultado:
            raise SystemExit("Atualize Indicadores.html com gerar_indicadores.py.")
    else:
        DESTINO.write_text(resultado, encoding="utf-8")

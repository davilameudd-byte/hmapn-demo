"""Junta os módulos do painel em painel.js, o arquivo que o index.html carrega."""
import argparse
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
PAINEL_JS = ROOT / "painel.js"
MODULOS = ("logistica.js", "graficos.js", "excel.js", "acesso-web.js", "unificado.js")


def montar():
    codigo = "\n".join((ROOT / nome).read_text(encoding="utf-8-sig") for nome in MODULOS)
    codigo = re.sub(r"^import [^\n]+\n|^export ", "", codigo, flags=re.MULTILINE)
    return f"// Gerado por ferramentas/gerar_painel.py. Edite os módulos, não este arquivo.\n(() => {{\n'use strict';\n{codigo}\n}})();\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="falha se painel.js estiver desatualizado")
    args = parser.parse_args()
    resultado = montar()
    if args.check:
        if not PAINEL_JS.is_file() or PAINEL_JS.read_text(encoding="utf-8") != resultado:
            raise SystemExit("Atualize painel.js com: python ferramentas/gerar_painel.py")
    else:
        PAINEL_JS.write_text(resultado, encoding="utf-8", newline="\n")

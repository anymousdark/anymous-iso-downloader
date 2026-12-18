#!/usr/bin/env python3
"""Cria um .ico simples (256x256, PNG comprimido) a partir de um PNG."""

import struct
import sys


def main() -> int:
    if len(sys.argv) != 3:
        print("uso: png-to-ico.py entrada.png saida.ico", file=sys.stderr)
        return 2

    with open(sys.argv[1], "rb") as handle:
        png = handle.read()

    if not png.startswith(b"\x89PNG\r\n\x1a\n"):
        print("ERRO: o ficheiro de entrada não é um PNG.", file=sys.stderr)
        return 1

    # ICONDIR: reservado, tipo (1 = ícone), número de imagens.
    header = struct.pack("<HHH", 0, 1, 1)
    # ICONDIRENTRY: largura 0 = 256, altura 0 = 256, cores, reservado,
    # planos, bits por pixel, tamanho dos dados, offset dos dados.
    entry = struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(png), 22)

    with open(sys.argv[2], "wb") as handle:
        handle.write(header)
        handle.write(entry)
        handle.write(png)

    print(f"{sys.argv[2]}: {len(png) + 22} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

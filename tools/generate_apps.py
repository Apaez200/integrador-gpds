#!/usr/bin/env python3
"""Stamp out the three project folders from tools/template.

Every project shares the same hardened skeleton (Express + MySQL + JWT, vanilla PWA front,
Dockerfiles, compose, Jenkinsfile) but has its own domain: catalog, records, statuses, theme.
Run from the repo root:  python tools/generate_apps.py
"""
import json
import shutil
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = Path(__file__).resolve().parent / "template"

APPS = [
    {
        "n": 1, "dir": "app1-inventario", "name": "StockPyme", "color": "#2563eb",
        "tagline": "Inventario simple para tiendas pequeñas",
        "userRole": "Empleado",
        "labels": {
            "catalog": "Categorías", "catalogOne": "Categoría", "records": "Productos", "recordOne": "Producto",
            "title": "Nombre del producto", "detail": "Descripción", "amount": "Existencias", "date": "Fecha de caducidad",
        },
        "statuses": [("disponible", "Disponible"), ("agotado", "Agotado"), ("descontinuado", "Descontinuado")],
        "seed": [("Abarrotes", "Productos de despensa"), ("Bebidas", "Refrescos, agua y jugos"), ("Limpieza", "Artículos de limpieza")],
    },
    {
        "n": 2, "dir": "app2-citas", "name": "CitaFácil", "color": "#0d9488",
        "tagline": "Agenda de citas para consultorios y estéticas",
        "userRole": "Cliente",
        "labels": {
            "catalog": "Servicios", "catalogOne": "Servicio", "records": "Citas", "recordOne": "Cita",
            "title": "Motivo de la cita", "detail": "Notas", "amount": "Duración (min)", "date": "Fecha de la cita",
        },
        "statuses": [("pendiente", "Pendiente"), ("confirmada", "Confirmada"), ("completada", "Completada"), ("cancelada", "Cancelada")],
        "seed": [("Consulta general", "Revisión de 30 minutos"), ("Limpieza dental", "Profilaxis completa"), ("Corte y peinado", "Servicio de estética")],
    },
    {
        "n": 3, "dir": "app3-biblioteca", "name": "LibroLoop", "color": "#7c3aed",
        "tagline": "Préstamos de libros para bibliotecas escolares",
        "userRole": "Lector",
        "labels": {
            "catalog": "Géneros", "catalogOne": "Género", "records": "Préstamos", "recordOne": "Préstamo",
            "title": "Título del libro", "detail": "Observaciones", "amount": "Días de préstamo", "date": "Fecha de devolución",
        },
        "statuses": [("prestado", "Prestado"), ("devuelto", "Devuelto"), ("retrasado", "Retrasado")],
        "seed": [("Novela", "Ficción narrativa"), ("Ciencia", "Divulgación científica"), ("Historia", "Historia universal y de México")],
    },
]


def png(size, color_hex, letter_bits):
    """Tiny pure-python PNG: rounded colored square with a white block letter."""
    r, g, b = (int(color_hex[i:i + 2], 16) for i in (1, 3, 5))
    radius = size // 5
    rows = []
    scale = size // 8 // 1
    grid_w = len(letter_bits[0])
    grid_h = len(letter_bits)
    cell = max(1, size * 5 // 10 // grid_h)
    ox = (size - grid_w * cell) // 2
    oy = (size - grid_h * cell) // 2
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            dx = max(radius - x, 0, x - (size - 1 - radius))
            dy = max(radius - y, 0, y - (size - 1 - radius))
            inside = dx * dx + dy * dy <= radius * radius
            px = (r, g, b, 255) if inside else (0, 0, 0, 0)
            gx, gy = (x - ox) // cell, (y - oy) // cell
            if inside and 0 <= gx < grid_w and 0 <= gy < grid_h and x >= ox and y >= oy and letter_bits[gy][gx] == "#":
                px = (255, 255, 255, 255)
            row.extend(px)
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


LETTERS = {
    "S": ["#####", "#....", "#....", "#####", "....#", "....#", "#####"],
    "C": ["#####", "#....", "#....", "#....", "#....", "#....", "#####"],
    "L": ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
}


def render(text, subs):
    for k, v in subs.items():
        text = text.replace("{{" + k + "}}", v)
    return text


def main():
    for app in APPS:
        out = ROOT / app["dir"]
        if out.exists():
            shutil.rmtree(out)
        subs = {"N": str(app["n"]), "DIR": app["dir"], "NAME": app["name"]}
        for src in TEMPLATE.rglob("*"):
            if src.is_dir():
                continue
            dst = out / src.relative_to(TEMPLATE)
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_text(render(src.read_text(encoding="utf-8"), subs), encoding="utf-8", newline="\n")

        (out / "backend" / "app.config.json").write_text(json.dumps({
            "name": app["name"],
            "statuses": [s[0] for s in app["statuses"]],
            "seedCatalog": app["seed"],
        }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

        cfg = {
            "api": f"api-{app['n']}", "name": app["name"], "tagline": app["tagline"], "color": app["color"],
            "userRoleLabel": app["userRole"], "labels": app["labels"],
            "statuses": [{"value": v, "label": l} for v, l in app["statuses"]],
        }
        pub = out / "frontend" / "public"
        (pub / "config.js").write_text("window.APP_CONFIG = " + json.dumps(cfg, indent=2, ensure_ascii=False) + ";\n", encoding="utf-8")
        (pub / "manifest.webmanifest").write_text(json.dumps({
            "name": app["name"], "short_name": app["name"], "description": app["tagline"],
            "start_url": "./", "scope": "./", "display": "standalone", "lang": "es",
            "background_color": "#f4f6fb", "theme_color": app["color"],
            "icons": [
                {"src": "icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
                {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            ],
        }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        letter = LETTERS[app["name"][0]]
        for size in (192, 512):
            (pub / f"icon-{size}.png").write_bytes(png(size, app["color"], letter))
        print("generated", app["dir"])


if __name__ == "__main__":
    main()

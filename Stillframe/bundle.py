"""Pack the browser app into one portable HTML file with the standard library."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def inline(match):
    source = read(match.group(1))
    if "</script" in source.lower():
        raise ValueError("Unexpected script terminator in " + match.group(1))
    return "<script>" + source + "</script>"


if __name__ == "__main__":
    page = read("index.html").replace(
        '<link rel="stylesheet" href="style.css">',
        "<style>" + read("style.css") + "</style>",
    )
    page = re.sub(r'<script src="([^"]+)"></script>', inline, page)
    output = ROOT / "Stillframe-Studio.html"
    output.write_text(page, encoding="utf-8")
    print(output)

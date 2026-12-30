#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Inline web/ into one self-contained HTML file.

The single file runs from anywhere: double-clicked on a Mac (file://),
inside the Android/Fire TV WebView, or hosted as a single page.

Usage: tools/bundle.py [output]   (default: dist/stellar-swarm.html)
"""
import base64
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
MIME = {".woff2": "font/woff2", ".png": "image/png"}


def data_uri(path: Path) -> str:
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{MIME[path.suffix]};base64,{encoded}"


def inline_css(css_path: Path) -> str:
    css = css_path.read_text(encoding="utf-8")

    def replace(match: re.Match) -> str:
        return f"url('{data_uri((css_path.parent / match.group(1)).resolve())}')"

    return re.sub(r"url\('([^')]+\.woff2)'\)", replace, css)


def csp_hash(source: str) -> str:
    digest = hashlib.sha256(source.encode("utf-8")).digest()
    return "'sha256-" + base64.b64encode(digest).decode("ascii") + "'"


def single_file_csp(html: str) -> str:
    """Replaces the page's Content-Security-Policy with one for the single file.

    Everything is inline here, so scripts and styles are allowed by the SHA-256
    of their exact text rather than by 'unsafe-inline': a script added to the
    page any other way still does not run. Fonts and icons are data: URIs.
    """
    scripts = re.findall(r"<script>(.*?)</script>", html, flags=re.S)
    styles = re.findall(r"<style>(.*?)</style>", html, flags=re.S)
    policy = "; ".join([
        "default-src 'none'",
        "script-src " + " ".join(csp_hash(s) for s in scripts),
        "style-src " + " ".join(csp_hash(s) for s in styles),
        "img-src data:",
        "font-src data:",
        "base-uri 'none'",
        "form-action 'none'",
    ])
    meta = re.compile(r'<meta http-equiv="Content-Security-Policy" content="[^"]*">')
    if len(meta.findall(html)) != 1:
        raise SystemExit("bundle: expected one Content-Security-Policy meta in web/index.html")
    html = re.sub(r"<!-- Only the game's own files may load;[^>]*-->\n", "", html)
    return meta.sub(lambda _: f'<meta http-equiv="Content-Security-Policy" content="{policy}">', html)


def bundle() -> str:
    html = (WEB / "index.html").read_text(encoding="utf-8")

    def stylesheet(match: re.Match) -> str:
        return "<style>\n" + inline_css(WEB / match.group(1)) + "</style>"

    def script(match: re.Match) -> str:
        source = (WEB / match.group(1)).read_text(encoding="utf-8")
        return "<script>\n" + source.replace("</script", "<\\/script") + "</script>"

    def icon(match: re.Match) -> str:
        return f'{match.group(1)}="{data_uri(WEB / match.group(2))}"'

    html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', stylesheet, html)
    html = re.sub(r'<script src="([^"]+)"></script>', script, html)
    html = re.sub(r'(href)="(icons/[^"]+\.png)"', icon, html)
    html = html.replace(
        "<!-- Plain scripts in dependency order (ES modules do not load from file://). -->\n", ""
    )
    html = single_file_csp(html)
    leftovers = re.findall(r'(?:src|href)="(?!data:|https?:)([^"#]+)"', html)
    if leftovers:
        raise SystemExit(f"bundle: unresolved local references: {leftovers}")
    return html


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist" / "stellar-swarm.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(bundle(), encoding="utf-8")
    print(f"bundle: {out} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()

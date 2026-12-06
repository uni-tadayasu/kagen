#!/usr/bin/env python3
"""Build KAGEN's portable browser package using only Python's standard library.

The downloadable ZIP has index.html at its root. It includes published game
assets, examples, the creator guide, a portable README, and third-party notices.
It never follows symlinks or includes hidden files, source hosting metadata,
credentials, or recursively nested download archives.
"""

from __future__ import annotations

import json
import re
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
PUBLIC_URL = "https://uni-tadayasu.github.io/kagen/"
FIXED_TIMESTAMP = (1980, 1, 1, 0, 0, 0)
REQUIRED = (
    "index.html", "styles.css", "guide.html", "js/app.js", "js/engine.js",
    "js/content.js", "js/renderer.js", "js/model-renderer.js",
    "js/import-assistant.js", "vendor/THREE-LICENSE.txt",
)


class ResourceLinks(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for name, value in attrs:
            if value and name in ("src", "href"):
                self.links.append(value)


def validate_resources(archive_name: str) -> None:
    missing = [name for name in REQUIRED if not (DIST / name).is_file()]
    for document in (DIST / "index.html", DIST / "guide.html"):
        if not document.is_file():
            continue
        parser = ResourceLinks()
        parser.feed(document.read_text(encoding="utf-8"))
        for link in parser.links:
            parsed = urlsplit(link)
            if parsed.scheme or parsed.netloc or not parsed.path:
                continue
            raw = unquote(parsed.path)
            if raw in (f"downloads/{archive_name}", f"./downloads/{archive_name}"):
                continue
            if re.fullmatch(r"(?:\./)?downloads/KAGEN-v[^/]+\.zip", raw):
                raise ValueError(f"Update the game download link to downloads/{archive_name}")
            target = (document.parent / raw).resolve()
            if target != DIST and DIST not in target.parents:
                raise ValueError(f"Reference leaves the game directory: {document.name}: {link}")
            if target.is_dir():
                target = target / "index.html"
            if not target.is_file():
                missing.append(str(target.relative_to(DIST)))
    manifest = DIST / "manifest.webmanifest"
    if manifest.is_file():
        data = json.loads(manifest.read_text(encoding="utf-8"))
        for icon in data.get("icons", []):
            source = icon.get("src", "")
            if source and not urlsplit(source).scheme and not (DIST / source).is_file():
                missing.append(source)
    if missing:
        raise FileNotFoundError("Missing game resources: " + ", ".join(sorted(set(missing))))


def runtime_files() -> list[Path]:
    selected: list[Path] = []
    for path in sorted(DIST.rglob("*")):
        relative = path.relative_to(DIST)
        if "downloads" in relative.parts or any(part.startswith(".") for part in relative.parts):
            continue
        if path.is_symlink():
            raise ValueError(f"Symbolic links cannot be packaged: {relative.as_posix()}")
        if not path.is_file():
            continue
        if path.suffix.lower() in (".zip", ".tar", ".gz", ".map", ".log", ".tmp"):
            continue
        selected.append(path)
    return selected


def portable_readme(version: str) -> str:
    return f"""# KAGEN v{version}

© 2026 KASAI SOLUTIONS

## すぐに遊ぶ

ZIPをすべて展開し、このフォルダーの `index.html` をブラウザで開いてください。
フォルダー内の `js`・`assets`・`vendor` などは移動せず、そのまま保ってください。
インストールは不要です。GLB表示のためのランタイムも同梱しています。

公開版: {PUBLIC_URL}
ソース: https://github.com/uni-tadayasu/kagen

## 内容

- CPU対戦、トレーニング、同じ端末での2人対戦
- 初期ファイターREN・SHION、トレーニングステージGRID ZERO
- GLBキャラクター、PNGステージ、技のエフェクトの追加
- 名前・数字で調整する超簡単プログラミング
- GLBのサイズ調整、モーション割り当て、簡易人型の骨格・動作補助
- 追加データの保存・書き出し・読み込み

## キー操作

| 操作 | 1P | 2P |
| --- | --- | --- |
| 左右移動 | A / D | 左右カーソル |
| ジャンプ / しゃがみ | W / S | 上下カーソル |
| 弱 / 強 | J / K | テンキー1 / 2 |
| 必殺 / 超必殺 | L / I | テンキー3 / 5 |
| ガード | H または後ろ方向 | テンキー0 または後ろ方向 |
| 一時停止 / 練習リセット | Esc / R | 共通 |

タッチ操作と標準マッピングのゲームパッドにも対応します。
超必殺技はゲージが満タンのときに発動します。

## 自分のデータを追加

キャラクターはGLB、ステージはPNGを選び、名前と設定を保存します。
詳しい形式・サイズ・自動骨格の適性・エフェクト設定は `guide.html` を開いてください。
`examples` フォルダーには読み込める追加JSONのサンプルがあります。

追加データは、そのブラウザと場所ごとに保存されます。
URL・ブラウザ・ファイルの場所を変える前や、ブラウザのデータを消す前に、
ゲーム内の「追加データを書き出す」でバックアップしてください。
ブラウザがローカルファイルの保存を制限する場合は公開版を使用できます。

MUGENのDEF・SFF・CNSには直接対応していません。
ネットワーク対戦は未実装です。

## ファイルと権利表記

ゲーム本体は `index.html`、詳しい説明は `guide.html` です。
3D描画に含まれるThree.jsのライセンスは `vendor/THREE-LICENSE.txt` を参照してください。
開発・公開用の説明は `DEVELOPMENT.md` にあります。
このZIPにはログイン情報・ユーザーの追加モデル・保存データは含まれません。
"""


def add_bytes(archive: ZipFile, name: str, data: bytes) -> None:
    info = ZipInfo(name, FIXED_TIMESTAMP)
    info.compress_type = ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)


def main() -> int:
    metadata = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    version = metadata.get("version", "1.0.0")
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?", version):
        raise ValueError("package.json has an invalid version")
    archive_name = f"KAGEN-v{version}.zip"
    validate_resources(archive_name)
    files = runtime_files()
    output = DIST / "downloads" / archive_name
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(dir=output.parent, prefix=".kagen-", suffix=".tmp", delete=False) as handle:
            temporary = Path(handle.name)
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
            for source in files:
                name = source.relative_to(DIST).as_posix()
                data = source.read_bytes()
                if name == "index.html":
                    html = data.decode("utf-8")
                    # The portable package must not contain a copy of itself.
                    # Its download link points to the current hosted package.
                    html = html.replace(f'href="downloads/{archive_name}"', f'href="{PUBLIC_URL}downloads/{archive_name}"')
                    html = html.replace('href="./"', 'href="index.html"')
                    data = html.encode("utf-8")
                add_bytes(archive, name, data)
            add_bytes(archive, "README.md", portable_readme(version).encode("utf-8"))
            if (ROOT / "README.md").is_file():
                add_bytes(archive, "DEVELOPMENT.md", (ROOT / "README.md").read_bytes())
            for notice in sorted(ROOT.glob("LICENSE*")):
                if notice.is_file() and not notice.is_symlink():
                    add_bytes(archive, notice.name, notice.read_bytes())
        with ZipFile(temporary, "r") as archive:
            corrupt = archive.testzip()
            if corrupt:
                raise ValueError(f"ZIP verification failed: {corrupt}")
            names = archive.namelist()
            if "index.html" not in names or any(name.startswith(".") or "/downloads/" in name or name.endswith(".zip") for name in names):
                raise ValueError("Portable ZIP contains unexpected paths")
        temporary.replace(output)
        print(json.dumps({"archive": str(output), "files": len(names), "bytes": output.stat().st_size, "version": version}, ensure_ascii=False))
    finally:
        if temporary and temporary.exists():
            temporary.unlink()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, OSError, json.JSONDecodeError) as error:
        print(f"Packaging failed: {error}", file=sys.stderr)
        raise SystemExit(1)

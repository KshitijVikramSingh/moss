"""Generate docs/catalog.js after editing the chapter or topic list in docs/index.html."""
import json
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "docs"


class Index(HTMLParser):
    def __init__(self):
        super().__init__()
        self.sections = []
        self.pages = []
        self.capture = None
        self.text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "h2" or (tag == "a" and attrs.get("href", "").endswith(".html")):
            self.capture = (tag, attrs.get("id") or attrs.get("href"))
            self.text = []

    def handle_data(self, data):
        if self.capture:
            self.text.append(data)

    def handle_endtag(self, tag):
        if self.capture and self.capture[0] == tag:
            key = self.capture[1]
            text = "".join(self.text)
            if tag == "h2":
                self.sections.append((key, text))
            elif self.sections:
                self.pages.append((self.sections[-1][0], key, text))
            self.capture = None


index = Index()
index.feed((ROOT / "index.html").read_text())
chapters = [
    {"id": key, "title": title, "topics": [[href, label] for section, href, label in index.pages if section == key]}
    for key, title in index.sections
]
data = json.dumps(chapters, ensure_ascii=False, indent=2)
(ROOT / "catalog.js").write_text("// Generated from index.html by scripts/manual-index.py.\nconst manualCatalog = " + data + ";\n")

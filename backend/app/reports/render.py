"""Render report content to PDF (ReportLab), XLSX (openpyxl) and CSV."""

import csv
import io
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, PieChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.linecharts import HorizontalLineChart
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    KeepTogether,
    NextPageTemplate,
    PageBreak,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.doctemplate import BaseDocTemplate, PageTemplate
from reportlab.platypus.frames import Frame

FONT_DIR = Path(__file__).parent / "fonts"
NAVY = colors.HexColor("#16243C")
TEAL = colors.HexColor("#2E6E68")
SAGE = colors.HexColor("#8DA68C")
IVORY = colors.HexColor("#F7F4EC")
RULE = colors.HexColor("#DDD8CC")
MUTED = colors.HexColor("#5C6678")
CHART = [
    colors.HexColor(c) for c in ("#2E6E68", "#16243C", "#8DA68C", "#C3973F", "#6C7FA5", "#A8726E", "#4F9C93", "#9AA5B8")
]
_fonts_ready = False


def _fonts() -> None:
    global _fonts_ready
    if _fonts_ready:
        return
    for name, file in (
        ("Sans", "NotoSans-Regular.ttf"),
        ("Sans-Bold", "NotoSans-SemiBold.ttf"),
        ("Serif", "NotoSerif-Regular.ttf"),
        ("Serif-Bold", "NotoSerif-SemiBold.ttf"),
    ):
        pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / file)))
    pdfmetrics.registerFontFamily("Sans", normal="Sans", bold="Sans-Bold", italic="Sans", boldItalic="Sans-Bold")
    _fonts_ready = True


def _styles() -> dict[str, ParagraphStyle]:
    return {
        "body": ParagraphStyle("body", fontName="Sans", fontSize=9.6, leading=14.2, textColor=NAVY, spaceAfter=6),
        "small": ParagraphStyle("small", fontName="Sans", fontSize=8, leading=11, textColor=MUTED),
        "h1": ParagraphStyle(
            "h1", fontName="Serif-Bold", fontSize=17, leading=22, textColor=NAVY, spaceBefore=6, spaceAfter=4
        ),
        "h2": ParagraphStyle(
            "h2", fontName="Sans-Bold", fontSize=10.5, leading=14, textColor=TEAL, spaceBefore=8, spaceAfter=4
        ),
        "badge": ParagraphStyle("badge", fontName="Sans", fontSize=7.8, leading=10, textColor=MUTED, spaceAfter=6),
        "cell": ParagraphStyle("cell", fontName="Sans", fontSize=8, leading=10.4, textColor=NAVY, alignment=TA_LEFT),
        "cellh": ParagraphStyle("cellh", fontName="Sans-Bold", fontSize=8, leading=10.4, textColor=colors.white),
        "summary": ParagraphStyle("summary", fontName="Serif", fontSize=11, leading=17, textColor=NAVY, spaceAfter=8),
    }


def _esc(s: object) -> str:
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


class NumberedCanvas(rl_canvas.Canvas):
    """Two-pass canvas so the footer can say 'Page n of N'."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved = []

    def showPage(self):  # noqa: N802 (ReportLab API)
        self._saved.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._saved)
        for state in self._saved:
            self.__dict__.update(state)
            if self._pageNumber > 1:
                self.setFont("Sans", 7.5)
                self.setFillColor(MUTED)
                self.drawRightString(A4[0] - 18 * mm, 11 * mm, f"Page {self._pageNumber} of {total}")
            super().showPage()
        super().save()


def _chart(ch: dict, width: float) -> Drawing | None:
    labels, series = ch.get("labels") or [], ch.get("series") or []
    if not labels or not series or not any(series[0].get("values") or []):
        return None
    h = 62 * mm
    d = Drawing(width, h)
    d.add(String(0, h - 10, ch.get("title", ""), fontName="Sans-Bold", fontSize=8.5, fillColor=NAVY))
    vals = [float(v or 0) for v in series[0]["values"]]
    if ch["type"] == "pie":
        p = Pie()
        p.x, p.y, p.width, p.height = 10, 8, h - 30, h - 30
        p.data, p.labels = vals, None
        p.slices.strokeColor, p.slices.strokeWidth = colors.white, 1
        for i in range(len(vals)):
            p.slices[i].fillColor = CHART[i % len(CHART)]
        d.add(p)
        total = sum(vals) or 1
        for i, (lab, v) in enumerate(zip(labels, vals, strict=False)):
            y = h - 26 - i * 11
            d.add(String(h + 10, y, "■", fontName="Sans", fontSize=9, fillColor=CHART[i % len(CHART)]))
            d.add(
                String(
                    h + 22, y, f"{str(lab)[:34]}  {v / total * 100:.1f}%", fontName="Sans", fontSize=7.5, fillColor=NAVY
                )
            )
        return d
    c = VerticalBarChart() if ch["type"] == "bar" else HorizontalLineChart()
    c.x, c.y, c.width, c.height = 46, 26, width - 60, h - 46
    c.data = [vals]
    c.categoryAxis.categoryNames = [str(lab)[:14] for lab in labels]
    c.categoryAxis.labels.fontName = c.valueAxis.labels.fontName = "Sans"
    c.categoryAxis.labels.fontSize = c.valueAxis.labels.fontSize = 6.5
    c.categoryAxis.labels.fillColor = c.valueAxis.labels.fillColor = MUTED
    c.categoryAxis.strokeColor = c.valueAxis.strokeColor = RULE
    if len(labels) > 8:
        c.categoryAxis.labels.angle, c.categoryAxis.labels.dy, c.categoryAxis.labels.boxAnchor = 35, -2, "ne"
    lo, hi = min(0, *vals), max(0, *vals)
    c.valueAxis.valueMin, c.valueAxis.valueMax = lo * 1.1, (hi * 1.1) or 1
    c.valueAxis.labelTextFormat = lambda v: _short(v)
    c.valueAxis.gridStrokeColor, c.valueAxis.visibleGrid = colors.HexColor("#EEEBE3"), True
    if ch["type"] == "bar":
        c.bars[0].fillColor, c.bars[0].strokeColor = TEAL, None
        c.barWidth = 8
    else:
        c.lines[0].strokeColor, c.lines[0].strokeWidth = TEAL, 1.6
        if len(labels) > 12:
            c.categoryAxis.categoryNames = [
                n if i % max(1, len(labels) // 10) == 0 else "" for i, n in enumerate(c.categoryAxis.categoryNames)
            ]
    d.add(c)
    return d


def _short(v: float) -> str:
    a = abs(v)
    if a >= 1e7:
        return f"{v / 1e7:.1f} Cr"
    if a >= 1e5:
        return f"{v / 1e5:.1f} L"
    if a >= 1e3:
        return f"{v / 1e3:.0f}k"
    return f"{v:.0f}"


def _table(t: dict, st: dict, width: float) -> Table:
    cols = t["columns"]
    data = [[Paragraph(_esc(c), st["cellh"]) for c in cols]]
    for row in t["rows"]:
        data.append([Paragraph(_esc(v), st["cell"]) for v in row])
    first = 0.34 if len(cols) > 2 else 0.6
    widths = [width * first] + [width * (1 - first) / (len(cols) - 1)] * (len(cols) - 1)
    tbl = Table(data, colWidths=widths, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), NAVY),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, IVORY]),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return tbl


def to_pdf(title: str, content: dict, *, version: int = 1, author: str | None = None) -> bytes:
    _fonts()
    st = _styles()
    buf = io.BytesIO()
    W, H = A4
    margin = 18 * mm

    def cover(c: rl_canvas.Canvas, _doc):
        c.saveState()
        c.setFillColor(IVORY)
        c.rect(0, 0, W, H, stroke=0, fill=1)
        c.setFillColor(NAVY)
        c.rect(0, H * 0.42, W, H * 0.58, stroke=0, fill=1)
        c.setStrokeColor(colors.HexColor("#2B3C58"))  # quiet contour motif
        for i in range(9):
            c.setLineWidth(0.6)
            c.circle(W * 0.86, H * 0.78, 30 + i * 22, stroke=1, fill=0)
        c.setFillColor(SAGE)
        c.setFont("Sans", 9)
        c.drawString(margin, H - 30 * mm, "MarketMind Intelligence")
        c.setFillColor(colors.white)
        c.setFont("Sans", 10)
        c.drawString(margin, H * 0.42 + 64 * mm, content.get("report_type_label", "Report"))
        c.setFont("Serif-Bold", 24)
        y = H * 0.42 + 50 * mm
        words, line = title.split(), ""
        for w in words:
            if pdfmetrics.stringWidth(line + " " + w, "Serif-Bold", 24) > W - 2 * margin - 20:
                c.drawString(margin, y, line.strip())
                y -= 30
                line = w
            else:
                line += " " + w
        c.drawString(margin, y, line.strip())
        c.setFont("Sans", 11)
        c.setFillColor(colors.HexColor("#C9D3DF"))
        c.drawString(margin, H * 0.42 + 14 * mm, content.get("subtitle", "")[:90])
        c.setFillColor(NAVY)
        c.setFont("Sans", 9)
        gen = content.get("generated_at", datetime.now().isoformat())[:10]
        c.drawString(margin, 40 * mm, f"Prepared {gen}  |  Version {version}" + (f"  |  {author}" if author else ""))
        c.setFillColor(MUTED)
        c.setFont("Sans", 7.5)
        c.drawString(
            margin,
            30 * mm,
            "Every section is labelled with the kind of evidence behind it. Projections are not guarantees.",
        )
        c.restoreState()

    def page(c: rl_canvas.Canvas, _doc):
        c.saveState()
        c.setStrokeColor(RULE)
        c.setLineWidth(0.5)
        c.line(margin, H - 14 * mm, W - margin, H - 14 * mm)
        c.setFont("Sans", 7.5)
        c.setFillColor(MUTED)
        c.drawString(margin, H - 12 * mm, "MarketMind Intelligence")
        c.drawRightString(W - margin, H - 12 * mm, title[:80])
        c.line(margin, 15 * mm, W - margin, 15 * mm)
        c.drawString(margin, 11 * mm, "Confidential — prepared for internal decision-making")
        c.restoreState()

    doc = BaseDocTemplate(
        buf,
        pagesize=A4,
        title=title,
        author="MarketMind Intelligence",
        leftMargin=margin,
        rightMargin=margin,
        topMargin=22 * mm,
        bottomMargin=22 * mm,
    )
    frame = Frame(margin, 22 * mm, W - 2 * margin, H - 44 * mm, id="body")
    doc.addPageTemplates(
        [
            PageTemplate("cover", frames=[Frame(0, 0, W, H)], onPage=cover),
            PageTemplate("body", frames=[frame], onPage=page),
        ]
    )
    width = W - 2 * margin
    story: list = [NextPageTemplate("body"), PageBreak()]
    story.append(Paragraph("Executive summary", st["h1"]))
    for s in content.get("summary", []):
        story.append(Paragraph(_esc(s), st["summary"]))
    story.append(Spacer(1, 4 * mm))
    story.append(Paragraph("Contents", st["h2"]))
    for i, sec in enumerate(content.get("sections", []), start=1):
        story.append(Paragraph(f"{i}. {_esc(sec['title'])}", st["body"]))
    for i, sec in enumerate(content.get("sections", []), start=1):
        head = [
            Paragraph(f"{i}. {_esc(sec['title'])}", st["h1"]),
            Paragraph(f"Evidence: {_esc(sec.get('evidence_label', sec.get('evidence', '')))}", st["badge"]),
        ]
        story.append(
            KeepTogether(head + ([Paragraph(_esc(sec["paragraphs"][0]), st["body"])] if sec.get("paragraphs") else []))
        )
        for p in sec.get("paragraphs", [])[1:]:
            story.append(Paragraph(_esc(p), st["body"]))
        for ch in sec.get("charts", []):
            if (d := _chart(ch, width)) is not None:
                story += [Spacer(1, 2 * mm), d, Spacer(1, 3 * mm)]
        for t in sec.get("tables", []):
            if t.get("rows"):
                story += [Paragraph(_esc(t["title"]), st["h2"]), _table(t, st, width), Spacer(1, 4 * mm)]
    story.append(Paragraph("References", st["h1"]))
    refs = content.get("references", [])
    if not refs:
        story.append(Paragraph("No external sources were used for this report.", st["body"]))
    for i, r in enumerate(refs, start=1):
        bits = [f"[{i}] {_esc(r['organisation'])}. <i>{_esc(r['title'])}</i>."]
        if r.get("publication_date"):
            bits.append(f"Published {r['publication_date']}.")
        if r.get("url"):
            bits.append(_esc(r["url"]))
        if r.get("access_date"):
            bits.append(f"Accessed {r['access_date']}.")
        if r.get("license"):
            bits.append(f"Licence: {_esc(r['license'])}.")
        bits.append(f"Status: {_esc(r.get('verification_status', 'unverified'))}.")
        story.append(Paragraph(" ".join(bits), st["body"]))
    story.append(Paragraph("Limitations", st["h1"]))
    for lim in content.get("limitations", []):
        story.append(Paragraph(f"• {_esc(lim)}", st["body"]))
    doc.build(story, canvasmaker=NumberedCanvas)
    return buf.getvalue()


def to_xlsx(title: str, content: dict) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"
    head_fill = PatternFill("solid", fgColor="16243C")
    head_font = Font(color="FFFFFF", bold=True)
    thin = Border(bottom=Side(style="thin", color="DDD8CC"))
    ws["A1"] = title
    ws["A1"].font = Font(size=14, bold=True, color="16243C")
    ws["A2"] = content.get("subtitle", "")
    ws["A3"] = f"Generated {content.get('generated_at', '')[:19]}"
    r = 5
    for s in content.get("summary", []):
        ws.cell(row=r, column=1, value=s).alignment = Alignment(wrap_text=True)
        r += 1
    ws.column_dimensions["A"].width = 110
    used: set[str] = {"Summary"}
    for sec in content.get("sections", []):
        for t_i, t in enumerate(sec.get("tables", [])):
            if not t.get("rows"):
                continue
            name = (sec["title"][:24] + (f" {t_i + 1}" if t_i else "")).replace("/", "-").replace(":", "")
            while name in used:
                name = name[:26] + "_"
            used.add(name)
            sh = wb.create_sheet(name)
            sh.append([f"{sec['title']} — {t['title']}"])
            sh["A1"].font = Font(bold=True, size=12, color="16243C")
            sh.append([f"Evidence: {sec.get('evidence_label', '')}"])
            sh.append(t["columns"])
            for c in sh[3]:
                c.fill, c.font = head_fill, head_font
            for row in t["rows"]:
                sh.append([_num(v) for v in row])
            for col in range(1, len(t["columns"]) + 1):
                sh.column_dimensions[get_column_letter(col)].width = 34 if col == 1 else 18
            for row in sh.iter_rows(min_row=4):
                for c in row:
                    c.border = thin
        for ch in sec.get("charts", []):
            if not ch.get("labels"):
                continue
            name = ("Chart " + sec["title"])[:28]
            while name in used:
                name = name[:28] + "_"
            used.add(name)
            sh = wb.create_sheet(name)
            sh.append(["Label", ch["series"][0]["name"]])
            for lab, v in zip(ch["labels"], ch["series"][0]["values"], strict=False):
                sh.append([lab, v])
            n = len(ch["labels"])
            chart = {"bar": BarChart, "line": LineChart, "pie": PieChart}[ch["type"]]()
            chart.title = ch["title"]
            chart.add_data(Reference(sh, min_col=2, min_row=1, max_row=n + 1), titles_from_data=True)
            chart.set_categories(Reference(sh, min_col=1, min_row=2, max_row=n + 1))
            sh.add_chart(chart, "D2")
    refs = wb.create_sheet("References")
    refs.append(["Organisation", "Title", "URL", "Published", "Accessed", "Type", "Verification"])
    for c in refs[1]:
        c.fill, c.font = head_fill, head_font
    for x in content.get("references", []):
        refs.append(
            [
                x["organisation"],
                x["title"],
                x.get("url"),
                x.get("publication_date"),
                x.get("access_date"),
                x.get("source_type"),
                x.get("verification_status"),
            ]
        )
    lim = wb.create_sheet("Limitations")
    for x in content.get("limitations", []):
        lim.append([x])
    lim.column_dimensions["A"].width = 120
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _num(v):
    """Keep numbers numeric in Excel where the cell is a plain number."""
    if isinstance(v, int | float):
        return v
    return v


def to_csv(content: dict) -> bytes:
    out = io.StringIO()
    w = csv.writer(out)
    for sec in content.get("sections", []):
        for t in sec.get("tables", []):
            if not t.get("rows"):
                continue
            w.writerow([f"{sec['title']} — {t['title']}", f"Evidence: {sec.get('evidence_label', '')}"])
            w.writerow(t["columns"])
            w.writerows(t["rows"])
            w.writerow([])
    return ("\ufeff" + out.getvalue()).encode("utf-8")  # BOM so Excel reads ₹ correctly

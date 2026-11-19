#!/usr/bin/env python3
"""
Builds a radical, blank-page UI/UX redesign of scrAriTest ("The Archival Audit Desk")
grounded in Design Atlas, while preserving 100% of the underlying ARI SharePoint,
Power Automate, OCR, matching, GSR, Section 34, and DRMIS business logic verbatim.

Architecture:
- 68px Obsidian Left Command Rail (Ledger | Upload | Months + Role/Orig switch) + 2px Brass rule
- Warm Alabaster Editorial Masthead (Serif Title + Inline Monospace Telemetry + Unit Selector + Primary Actions)
- Mode 1 (Ledger — Default): Zero-Modal 56% / 44% Live Split-Pane Audit Desk
    * Left: Hairline-ruled financial ledger with count-bearing filter ribbon & 4-stage pipeline datum
    * Right: Persistent Live Evidence & Action Inspector (Dark-Frame Light-Table Receipt Preview +
             Inline 2-col Fix Editor / Inline Rule-vs-Human Evidence Comparison / Smart Triage Briefing)
- Mode 2 (Upload Studio): Full-canvas 50/50 side-by-side Document Intake Stations (01 Receipts | 02 Activity Sheet)
- Mode 3 (Months Dossier Archive): 3-column chronological archival folder grid with live status accents
- Elevated FMC Pack Review (Dark Light-Table PDF Workbench) & Print-Shop Signed Audit Certificate
"""

import json
import re
import subprocess
from pathlib import Path

ORIG_YAML_LOG = Path(
    "/Users/mattermost/.gemini/antigravity/brain/3264708c-a69c-4f6c-a008-89caf8771e94/.system_generated/steps/175/output.txt"
)
OUT_YAML = Path(
    "/Users/mattermost/.gemini/antigravity/brain/3264708c-a69c-4f6c-a008-89caf8771e94/scratch/scrAriTest_radical.pa.yaml"
)
OUT_JSON = Path(
    "/Users/mattermost/.gemini/antigravity/brain/3264708c-a69c-4f6c-a008-89caf8771e94/scratch/scrAriTest_radical_expected.json"
)

# Archival Audit Desk Design Tokens (Design Atlas synthesis)
C_OBSIDIAN = "#12151C"      # Left command rail & primary editorial buttons
C_OBSIDIAN_2 = "#1D222D"    # Rail hover / dark light-table bezel
C_OBSIDIAN_3 = "#2A3140"    # Rail active tile / dark hairline
C_BRASS = "#C5A059"         # Institutional brass accent & active indicator
C_BRASS_SOFT = "#FBF6EA"    # Warm brass tint
C_PAPER = "#F6F4EF"         # Warm alabaster masthead & studio ground
C_STONE = "#EFECE4"         # Sub-ribbon & recessed archival surface
C_SURFACE = "#FDFCFA"       # Crisp archival white ledger & cards
C_LIGHTTABLE = "#181C24"    # Dark-frame document inspection backdrop
C_HAIRLINE = "#DDD8CE"      # Architectural hairline border
C_BORDER = "#C8C1B4"        # Input / button border
C_INK = "#161922"           # Deep charcoal primary ink
C_MUTED = "#5C606B"         # Secondary neutral ink
C_FAINT = "#8A8E99"         # Quiet monospace meta
C_COBALT = "#1D4ED8"        # Check / verify highlight
C_COBALT_BG = "#EFF6FF"
C_PINE = "#15803D"          # Verified / matched / paid
C_PINE_BG = "#ECFDF5"
C_AMBER = "#B45309"         # Missing / needs details
C_AMBER_BG = "#FEF3C7"
C_CRIMSON = "#B91C1C"       # Unreadable / destructive
C_CRIMSON_BG = "#FEF2F2"


def load_original_screen() -> dict:
    ruby_script = r"""
require 'yaml'
require 'json'
lines = File.readlines(ARGV[0])
idx = lines.index { |l| l.start_with?("Screens:") }
raise "Screens: not found" unless idx
doc = YAML.safe_load(lines[idx..].join)
puts JSON.generate(doc["Screens"]["scrAriTest"])
"""
    res = subprocess.run(
        ["ruby", "-e", ruby_script, str(ORIG_YAML_LOG)],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(res.stdout)


def build_rename_map(node_list: list) -> dict:
    names = []

    def walk(children):
        for item in children or []:
            for name, body in item.items():
                names.append(name)
                walk(body.get("Children"))

    walk(node_list)
    mapping = {}
    for name in names:
        if name == "hxARDesign_1":
            mapping[name] = "hxAXDesign"
        elif name == "hxARLeft_4":
            mapping[name] = "hxAXLegacyLeft"
        elif name == "hxARLeft_5":
            mapping[name] = "hxAXDrawLeft"
        elif name.startswith("hxAR") and name.endswith("_2"):
            mapping[name] = "hxAX" + name[4:-2]
        else:
            raise ValueError(f"Unexpected original control name: {name}")
    assert len(set(mapping.values())) == len(mapping), "Rename collision!"
    return mapping


def rename_refs(val, mapping: dict):
    if isinstance(val, str):
        return re.sub(
            r"\bhxAR[A-Za-z0-9_]+\b",
            lambda m: mapping.get(m.group(0), m.group(0)),
            val,
        )
    return val


def index_controls(screen_obj: dict, mapping: dict) -> dict:
    by_name = {}

    def walk(children):
        for item in children or []:
            for old_name, body in item.items():
                new_name = mapping[old_name]
                props = {
                    k: rename_refs(v, mapping)
                    for k, v in (body.get("Properties") or {}).items()
                }
                entry = {"Control": body["Control"], "Properties": props}
                if "Variant" in body:
                    entry["Variant"] = body["Variant"]
                by_name[new_name] = entry
                walk(body.get("Children"))

    walk(screen_obj.get("Children"))
    return by_name


def make_ctrl(control: str, props: dict, variant: str = None, children: list = None) -> dict:
    obj = {"Control": control}
    if variant is not None:
        obj["Variant"] = variant
    obj["Properties"] = props
    if children is not None:
        obj["Children"] = children
    return obj


def wrap(name: str, ctrl: dict) -> dict:
    return {name: ctrl}


def strip_pos(props: dict) -> dict:
    p = dict(props)
    p.pop("X", None)
    p.pop("Y", None)
    return p


def style_ink_btn(props: dict, height: int = 38, radius: int = 6) -> dict:
    p = strip_pos(props)
    p.update({
        "BorderColor": f'=ColorValue("{C_OBSIDIAN}")',
        "BorderThickness": "=1",
        "Color": f'=ColorValue("{C_SURFACE}")',
        "DisabledBorderColor": f'=ColorValue("{C_HAIRLINE}")',
        "DisabledColor": f'=ColorValue("{C_FAINT}")',
        "DisabledFill": f'=ColorValue("{C_STONE}")',
        "Fill": f'=ColorValue("{C_OBSIDIAN}")',
        "FocusedBorderColor": f'=ColorValue("{C_BRASS}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": "=FontWeight.Semibold",
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_BRASS}")',
        "HoverColor": f'=ColorValue("{C_SURFACE}")',
        "HoverFill": f'=ColorValue("{C_OBSIDIAN_2}")',
        "PressedColor": f'=ColorValue("{C_SURFACE}")',
        "PressedFill": f'=ColorValue("{C_OBSIDIAN_3}")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    return p


def style_paper_btn(props: dict, height: int = 36, radius: int = 6) -> dict:
    p = strip_pos(props)
    p.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "BorderThickness": "=1",
        "Color": f'=ColorValue("{C_INK}")',
        "DisabledBorderColor": f'=ColorValue("{C_HAIRLINE}")',
        "DisabledColor": f'=ColorValue("{C_FAINT}")',
        "DisabledFill": f'=ColorValue("{C_PAPER}")',
        "Fill": f'=ColorValue("{C_SURFACE}")',
        "FocusedBorderColor": f'=ColorValue("{C_OBSIDIAN}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": "=FontWeight.Normal",
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_INK}")',
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=ColorValue("{C_STONE}")',
        "PressedColor": f'=ColorValue("{C_INK}")',
        "PressedFill": f'=ColorValue("{C_HAIRLINE}")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    return p


def style_editorial_input(props: dict, height: int = 36, radius: int = 6) -> dict:
    p = strip_pos(props)
    if p.get("BorderColor") in ('=ColorValue("#c3ccd9")', '=ColorValue("#CBD5E1")', None):
        p["BorderColor"] = f'=ColorValue("{C_BORDER}")'
    p.update({
        "BorderThickness": "=1",
        "Color": f'=ColorValue("{C_INK}")',
        "FocusedBorderColor": f'=ColorValue("{C_OBSIDIAN}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_INK}")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    if p.get("Fill") == '=ColorValue("#FFFFFF")':
        p["Fill"] = f'=ColorValue("{C_SURFACE}")'
    return p


def make_rail_btn(label: str, active_cond: str, on_select: str, tooltip: str, height: int = 50, extra: dict = None) -> dict:
    p = {
        "BorderColor": f'=If({active_cond}, ColorValue("{C_BRASS}"), RGBA(0,0,0,0))',
        "BorderThickness": "=1",
        "Color": f'=If({active_cond}, ColorValue("{C_BRASS}"), ColorValue("#A6AEBC"))',
        "DisabledBorderColor": "=RGBA(0,0,0,0)",
        "DisabledColor": '=ColorValue("#525866")',
        "DisabledFill": "=RGBA(0,0,0,0)",
        "Fill": f'=If({active_cond}, ColorValue("{C_OBSIDIAN_3}"), RGBA(0,0,0,0))',
        "FillPortions": "=0",
        "FocusedBorderColor": f'=ColorValue("{C_BRASS}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": f'=If({active_cond}, FontWeight.Bold, FontWeight.Normal)',
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
        "HoverColor": "=Color.White",
        "HoverFill": f'=ColorValue("{C_OBSIDIAN_2}")',
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "OnSelect": on_select,
        "PaddingBottom": "=2",
        "PaddingLeft": "=2",
        "PaddingRight": "=2",
        "PaddingTop": "=2",
        "PressedColor": "=Color.White",
        "PressedFill": f'=ColorValue("{C_OBSIDIAN_3}")',
        "RadiusBottomLeft": "=8",
        "RadiusBottomRight": "=8",
        "RadiusTopLeft": "=8",
        "RadiusTopRight": "=8",
        "Size": "=8.5",
        "Text": label,
        "Tooltip": tooltip,
    }
    if extra:
        p.update(extra)
    return make_ctrl("Classic/Button@2.2.0", p)


def make_filter_pill(text_formula: str, key: str, extra: dict = None) -> dict:
    p = {
        "BorderColor": f'=If(Coalesce(varAriTestFlt, "all") = "{key}", ColorValue("{C_OBSIDIAN}"), ColorValue("{C_BORDER}"))',
        "BorderThickness": "=1",
        "Color": f'=If(Coalesce(varAriTestFlt, "all") = "{key}", ColorValue("{C_SURFACE}"), ColorValue("{C_MUTED}"))',
        "Fill": f'=If(Coalesce(varAriTestFlt, "all") = "{key}", ColorValue("{C_OBSIDIAN}"), ColorValue("{C_SURFACE}"))',
        "FillPortions": "=0",
        "FocusedBorderColor": f'=ColorValue("{C_OBSIDIAN}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": f'=If(Coalesce(varAriTestFlt, "all") = "{key}", FontWeight.Semibold, FontWeight.Normal)',
        "Height": "=26",
        "HoverBorderColor": f'=ColorValue("{C_OBSIDIAN}")',
        "HoverColor": f'=If(Coalesce(varAriTestFlt, "all") = "{key}", ColorValue("{C_SURFACE}"), ColorValue("{C_INK}"))',
        "HoverFill": f'=If(Coalesce(varAriTestFlt, "all") = "{key}", ColorValue("{C_OBSIDIAN_2}"), ColorValue("{C_STONE}"))',
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "OnSelect": f'=Set(varAriTestFlt, "{key}")',
        "PaddingBottom": "=0",
        "PaddingLeft": "=8",
        "PaddingRight": "=8",
        "PaddingTop": "=0",
        "PressedColor": f'=ColorValue("{C_SURFACE}")',
        "PressedFill": f'=ColorValue("{C_OBSIDIAN}")',
        "RadiusBottomLeft": "=4",
        "RadiusBottomRight": "=4",
        "RadiusTopLeft": "=4",
        "RadiusTopRight": "=4",
        "Size": "=9",
        "Text": text_formula,
        "Width": "=Max(62, Len(Self.Text) * 6.8 + 20)",
    }
    if extra:
        p.update(extra)
    return make_ctrl("Classic/Button@2.2.0", p)


def build_radical_screen(orig: dict) -> dict:
    mapping = build_rename_map(orig["Children"])
    c = index_controls(orig, mapping)

    orig_on_visible = rename_refs(orig["Properties"]["OnVisible"], mapping)
    new_on_visible = (
        orig_on_visible.rstrip(" ;")
        + '; Set(varAriDeskMode, "ledger"); Set(varAriTestFlt, "all")'
    )

    is_fmc_locked = '((varAriView = "fmc" && fcrIsFMC) && varAriDetail && LookUp(colAriBills, ID = varAriBill).Status = "Locked")'
    is_fmc_signed = '((varAriView = "fmc" && fcrIsFMC) && varAriDetail && LookUp(colAriBills, ID = varAriBill).Status in ["Section 34 signed", "Paid"])'
    is_fmc_detail = '((varAriView = "fmc" && fcrIsFMC) && varAriDetail && LookUp(colAriBills, ID = varAriBill).Status in ["Locked", "Section 34 signed", "Paid"])'
    has_unassigned = '!IsEmpty(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"])))'
    has_ledger_content = f"(!IsBlank(varAriBill) || {has_unassigned})"
    has_filtered_rows = (
        'Switch(Coalesce(varAriTestFlt, "all"), '
        '"check", !IsBlank(varAriBill) && CountRows(Filter(colAriLines, Status = "Check")) > 0, '
        '"missing", !IsBlank(varAriBill) && CountRows(Filter(colAriLines, !(ReceiptId > 0))) > 0, '
        '"matched", !IsBlank(varAriBill) && CountRows(Filter(colAriLines, Status in ["Matched", "Declaration"])) > 0, '
        f'"waiting", {has_unassigned}, '
        f'(!IsBlank(varAriBill) && !IsEmpty(colAriLines)) || {has_unassigned})'
    )
    in_ledger = f'(Coalesce(varAriDeskMode, "ledger") = "ledger" && !{is_fmc_detail})'
    in_intake = f'(Coalesce(varAriDeskMode, "ledger") = "intake" && !{is_fmc_detail})'
    in_months = f'(Coalesce(varAriDeskMode, "ledger") = "months" && !{is_fmc_detail})'
    has_fix = '(!IsBlank(varAriFix) && !IsBlank(LookUp(colAriRec, ID = varAriFix).ID))'
    has_line = f'(!IsBlank(varAriLine) && !IsBlank(LookUp(colAriLines, ID = varAriLine).ID) && !{has_fix})'

    # =========================================================================
    # 1. SLIM 68px OBSIDIAN LEFT COMMAND RAIL (hxAXRailNav + hxAXRailAccent)
    # =========================================================================
    p_back = strip_pos(c["hxAXBack"]["Properties"])
    p_back.update({
        "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
        "BorderThickness": "=1",
        "Color": '=ColorValue("#D6DCE6")',
        "Fill": f'=ColorValue("{C_OBSIDIAN_2}")',
        "FillPortions": "=0",
        "FocusedBorderColor": f'=ColorValue("{C_BRASS}")',
        "Height": "=38",
        "HoverBorderColor": f'=ColorValue("{C_BRASS}")',
        "HoverColor": "=Color.White",
        "HoverFill": f'=ColorValue("{C_OBSIDIAN_3}")',
        "OnSelect": f'=If({is_fmc_detail}, Set(varAriDetail, false); Set(varAriLine, Blank()); Set(varAriDeskMode, "months"), Navigate(scrOverview, ScreenTransition.None))',
        "RadiusBottomLeft": "=8",
        "RadiusBottomRight": "=8",
        "RadiusTopLeft": "=8",
        "RadiusTopRight": "=8",
        "Size": "=9.5",
        "Text": f'=If({is_fmc_detail}, "← Pack", "← App")',
        "Tooltip": f'=If({is_fmc_detail}, "Return to months archive", "Return to G4xG8 Overview")',
    })
    p_back.pop("Width", None)

    monogram = make_ctrl(
        "HtmlViewer@2.1.0",
        {
            "FillPortions": "=0",
            "Height": "=48",
            "HtmlText": (
                f"=\"<div style='text-align:center;padding:6px 0;border-bottom:1px solid {C_OBSIDIAN_3}'>"
                f"<div style='font-family:Georgia,serif;font-size:16px;font-weight:700;letter-spacing:.12em;color:{C_BRASS}'>ARI</div>"
                f"<div style='font-family:Consolas,monospace;font-size:8.5px;letter-spacing:.1em;color:#7C8598;margin-top:1px'>DESK</div></div>\""
            ),
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=0",
            "PaddingLeft": "=0",
            "PaddingRight": "=0",
            "PaddingTop": "=0",
        },
    )

    nav_ledger = make_rail_btn(
        label='="01" & Char(10) & "Desk"',
        active_cond=f'(Coalesce(varAriDeskMode, "ledger") = "ledger" && !{is_fmc_detail})',
        on_select='=Set(varAriDetail, false); Set(varAriDeskMode, "ledger"); Set(varAriMenu, Blank())',
        tooltip='="Audit Desk — split-pane ledger and live receipt light-table"',
    )

    nav_upload = make_rail_btn(
        label='="02" & Char(10) & "Upload"',
        active_cond=f'(Coalesce(varAriDeskMode, "ledger") = "intake" && !{is_fmc_detail})',
        on_select='=Set(varAriDetail, false); Set(varAriDeskMode, "intake"); Set(varAriMenu, Blank())',
        tooltip='="Document Intake Studio — upload receipts, stat decs, activity sheet & invoice"',
    )

    nav_months = make_rail_btn(
        label='="03" & Char(10) & "Months" & If(CountRows(colAriBills) > 0, " (" & CountRows(colAriBills) & ")", "")',
        active_cond=f'(Coalesce(varAriDeskMode, "ledger") = "months" || {is_fmc_detail})',
        on_select='=Set(varAriDetail, false); Set(varAriDeskMode, "months"); Set(varAriMenu, Blank())',
        tooltip='="Monthly Dossier Archive — browse months, packs, and Section 34 status"',
        height=54,
    )

    rail_spacer = make_ctrl(
        "Label@2.5.1",
        {
            "FillPortions": "=1",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Text": '=""',
        },
    )

    p_view_unit = strip_pos(c["hxAXViewUnit"]["Properties"])
    p_view_unit.update({
        "BorderColor": f'=If(varAriView <> "fmc", ColorValue("{C_BRASS}"), ColorValue("{C_OBSIDIAN_3}"))',
        "Color": f'=If(varAriView <> "fmc", ColorValue("{C_BRASS}"), ColorValue("#8E96A8"))',
        "Fill": f'=If(varAriView <> "fmc", ColorValue("{C_OBSIDIAN_3}"), RGBA(0,0,0,0))',
        "FillPortions": "=0",
        "Height": "=28",
        "HoverFill": f'=ColorValue("{C_OBSIDIAN_2}")',
        "RadiusBottomLeft": "=6",
        "RadiusBottomRight": "=6",
        "RadiusTopLeft": "=6",
        "RadiusTopRight": "=6",
        "Size": "=8.5",
        "Text": '="UNIT"',
    })
    p_view_unit.pop("Width", None)

    p_view_fmc = strip_pos(c["hxAXViewFmc"]["Properties"])
    p_view_fmc.update({
        "BorderColor": f'=If(varAriView = "fmc", ColorValue("{C_BRASS}"), ColorValue("{C_OBSIDIAN_3}"))',
        "Color": f'=If(varAriView = "fmc", ColorValue("{C_BRASS}"), ColorValue("#8E96A8"))',
        "Fill": f'=If(varAriView = "fmc", ColorValue("{C_OBSIDIAN_3}"), RGBA(0,0,0,0))',
        "FillPortions": "=0",
        "Height": "=28",
        "HoverFill": f'=ColorValue("{C_OBSIDIAN_2}")',
        "RadiusBottomLeft": "=6",
        "RadiusBottomRight": "=6",
        "RadiusTopLeft": "=6",
        "RadiusTopRight": "=6",
        "Size": "=8.5",
        "Text": '="FMC"',
    })
    p_view_fmc.pop("Width", None)

    p_design = strip_pos(c["hxAXDesign"]["Properties"])
    p_design.update({
        "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
        "Color": '=ColorValue("#8E96A8")',
        "Fill": "=RGBA(0,0,0,0)",
        "FillPortions": "=0",
        "Height": "=30",
        "HoverBorderColor": f'=ColorValue("{C_BRASS}")',
        "HoverColor": "=Color.White",
        "HoverFill": f'=ColorValue("{C_OBSIDIAN_2}")',
        "OnSelect": "=Navigate(scrAri, ScreenTransition.None)",
        "RadiusBottomLeft": "=6",
        "RadiusBottomRight": "=6",
        "RadiusTopLeft": "=6",
        "RadiusTopRight": "=6",
        "Size": "=8",
        "Text": '="Classic"',
        "Tooltip": '="Switch back to original scrAri screen"',
    })
    p_design.pop("Width", None)

    rail_nav = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_OBSIDIAN}")',
            "FillPortions": "=0",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=8",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=12",
            "PaddingLeft": "=7",
            "PaddingRight": "=7",
            "PaddingTop": "=12",
            "Width": "=68",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXBack", make_ctrl("Classic/Button@2.2.0", p_back)),
            wrap("hxAXMonogram", monogram),
            wrap("hxAXNavDesk", nav_ledger),
            wrap("hxAXNavUpload", nav_upload),
            wrap("hxAXNavMonths", nav_months),
            wrap("hxAXRailGap", rail_spacer),
            wrap("hxAXViewUnit", make_ctrl("Classic/Button@2.2.0", p_view_unit)),
            wrap("hxAXViewFmc", make_ctrl("Classic/Button@2.2.0", p_view_fmc)),
            wrap("hxAXDesign", make_ctrl("Classic/Button@2.2.0", p_design)),
        ],
    )

    rail_accent = make_ctrl(
        "Rectangle@2.3.0",
        {
            "Fill": f'=ColorValue("{C_BRASS}")',
            "FillPortions": "=0",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=2",
        },
    )

    # =========================================================================
    # 2. EDITORIAL ALABASTER MASTHEAD (hxAXTop) + INLINE MONOSPACE TELEMETRY
    # =========================================================================
    masthead_html = f"""=With({{b: LookUp(colAriBills, ID = varAriBill), cov: CountRows(Filter(colAriLines, ReceiptId > 0)), n: CountRows(colAriLines), chk: CountRows(Filter(colAriLines, Status = "Check")), miss: CountRows(Filter(colAriLines, !(ReceiptId > 0))), recs: Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))}},
    With({{rq: CountRows(recs), nd: CountRows(Filter(recs, Status = "Failed" || IsBlank(RTotal) || IsBlank(RDate))), mode: Coalesce(varAriDeskMode, "ledger")}},
    "<table style='width:100%;height:54px;border-collapse:collapse;font-family:Segoe UI,sans-serif;color:{C_INK};overflow:hidden'><tr>" &
    "<td style='vertical-align:middle;white-space:nowrap;padding-right:18px'>" &
    "<div style='font-family:Georgia,serif;font-size:21px;font-weight:700;letter-spacing:-0.01em;line-height:1.1;color:{C_INK}'>" &
    If({is_fmc_locked}, "Pack Review · " & IfError(Text(DateValue(b.BillMonth & "-01"), "MMMM yyyy", "en-US"), b.BillMonth),
       {is_fmc_signed}, If(b.Status = "Paid", "Paid Dossier · ", "Signed Dossier · ") & IfError(Text(DateValue(b.BillMonth & "-01"), "MMMM yyyy", "en-US"), b.BillMonth),
       mode = "intake", "Document Intake Studio",
       mode = "months", "Monthly Dossiers",
       !IsBlank(b.ID), IfError(Text(DateValue(b.BillMonth & "-01"), "MMMM yyyy", "en-US"), b.BillMonth),
       rq > 0, "Unassigned Receipts",
       "ARI Fuel Audit Desk") & "</div>" &
    "<div style='font-family:Consolas,monospace;font-size:10.5px;color:{C_MUTED};margin-top:3px;letter-spacing:.03em'>" &
    Substitute(Substitute(fcrMeName, "&", "&amp;"), "<", "&lt;") & " · " & If(varAriView = "fmc", "FMC", "UNIT") &
    If(!IsBlank(b.ID), " · DUE " & Coalesce(b.DueDate, "—") & If(!IsBlank(b.InvoiceNo), " · INV " & b.InvoiceNo, ""), "") & "</div></td>" &
    "<td style='vertical-align:middle;text-align:right;font-family:Consolas,monospace;font-variant-numeric:tabular-nums'>" &
    If(!IsBlank(b.ID),
        "<table style='display:inline-table;border-collapse:collapse'><tr>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>COVERED</div><div style='font-size:15px;font-weight:700;color:{C_INK}'>" & cov & "<span style='color:{C_FAINT};font-weight:400'>/" & n & "</span></div></td>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>CHECK</div><div style='font-size:15px;font-weight:700;color:" & If(chk > 0, "{C_COBALT}", "{C_PINE}") & "'>" & Text(chk, "00") & "</div></td>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>MISSING</div><div style='font-size:15px;font-weight:700;color:" & If(miss > 0, "{C_AMBER}", "{C_PINE}") & "'>" & Text(miss, "00") & "</div></td>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>GROSS</div><div style='font-size:15px;font-weight:700;color:{C_INK}'>" & Text(Coalesce(b.GrossTotal, 0), "$#,##0.00", "en-US") & "</div></td>" &
        "</tr></table>",
        "<table style='display:inline-table;border-collapse:collapse'><tr>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>QUEUED</div><div style='font-size:15px;font-weight:700;color:{C_INK}'>" & Text(rq, "00") & "</div></td>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>NEED DETAILS</div><div style='font-size:15px;font-weight:700;color:" & If(nd > 0, "{C_AMBER}", "{C_PINE}") & "'>" & Text(nd, "00") & "</div></td>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>READY</div><div style='font-size:15px;font-weight:700;color:{C_PINE}'>" & Text(Max(0, rq - nd), "00") & "</div></td>" &
        "<td style='padding:0 14px;border-left:1px solid {C_HAIRLINE};text-align:left'><div style='font-size:9px;color:{C_FAINT};letter-spacing:.08em'>SHEET</div><div style='font-size:13px;font-weight:700;color:{C_AMBER}'>WAITING</div></td>" &
        "</tr></table>") &
    "</td></tr></table>"))"""

    masthead_info = make_ctrl(
        "HtmlViewer@2.1.0",
        {
            "FillPortions": "=1",
            "Height": "=62",
            "HtmlText": masthead_html,
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=0",
            "PaddingLeft": "=0",
            "PaddingRight": "=0",
            "PaddingTop": "=0",
        },
    )

    p_unit = strip_pos(c["hxAXUnit"]["Properties"])
    p_unit["OnChange"] = (
        p_unit["OnChange"].rstrip(" ;")
        + '; Set(varAriFix, Blank()); Set(varAriTestFlt, "all")'
    )
    p_unit.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "ChevronBackground": f'=ColorValue("{C_STONE}")',
        "ChevronDisabledBackground": f'=ColorValue("{C_PAPER}")',
        "ChevronDisabledFill": f'=ColorValue("{C_FAINT}")',
        "ChevronFill": f'=ColorValue("{C_INK}")',
        "ChevronHoverBackground": f'=ColorValue("{C_HAIRLINE}")',
        "ChevronHoverFill": f'=ColorValue("{C_INK}")',
        "Color": f'=ColorValue("{C_INK}")',
        "DisabledBorderColor": f'=ColorValue("{C_HAIRLINE}")',
        "DisabledColor": f'=ColorValue("{C_FAINT}")',
        "DisabledFill": f'=ColorValue("{C_PAPER}")',
        "Fill": f'=ColorValue("{C_SURFACE}")',
        "FillPortions": "=0",
        "FocusedBorderColor": f'=ColorValue("{C_OBSIDIAN}")',
        "Height": "=34",
        "HoverBorderColor": f'=ColorValue("{C_INK}")',
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=ColorValue("{C_SURFACE}")',
        "PressedColor": f'=ColorValue("{C_INK}")',
        "PressedFill": f'=ColorValue("{C_STONE}")',
        "SelectionColor": "=Color.White",
        "SelectionFill": f'=ColorValue("{C_OBSIDIAN}")',
        "Size": "=9.5",
        "Width": "=148",
    })

    quick_upload_btn = make_ctrl(
        "Classic/Button@2.2.0",
        style_ink_btn(
            {
                "FillPortions": "=0",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": '=Set(varAriDeskMode, If(Coalesce(varAriDeskMode, "ledger") = "intake", "ledger", "intake")); Set(varAriMenu, Blank())',
                "PaddingBottom": "=0",
                "PaddingLeft": "=10",
                "PaddingRight": "=10",
                "PaddingTop": "=0",
                "Size": "=9.5",
                "Text": '=If(Coalesce(varAriDeskMode, "ledger") = "intake", "← Audit Desk", "+ Upload")',
                "Tooltip": '="Toggle Document Intake Studio"',
                "Visible": f"=!{is_fmc_detail}",
                "Width": "=108",
            },
            height=34,
            radius=6,
        ),
    )

    p_lock = style_ink_btn(c["hxAXLock"]["Properties"], height=34, radius=6)
    p_lock.update({
        "Fill": f'=ColorValue("{C_COBALT}")',
        "BorderColor": f'=ColorValue("{C_COBALT}")',
        "HoverFill": '=ColorValue("#1E40AF")',
        "HoverBorderColor": '=ColorValue("#1E40AF")',
        "PressedFill": '=ColorValue("#1E3A8A")',
        "Size": "=9.5",
        "Width": "=126",
        "Visible": f'=({in_ledger}) && (varAriView = "fmc" && fcrIsFMC) && LookUp(colAriBills, ID = varAriBill).Status = "Open"',
    })

    p_go = style_ink_btn(c["hxAXGo"]["Properties"], height=34, radius=6)
    p_go.update({
        "Size": "=9.5",
        "Width": "=132",
        "Visible": f'=({in_ledger}) && (varAriView = "fmc" && fcrIsFMC) && LookUp(colAriBills, ID = varAriBill).Status in ["Locked", "Section 34 signed", "Paid"]',
    })

    p_more = style_paper_btn(c["hxAXMore"]["Properties"], height=34, radius=6)
    p_more.update({
        "Width": "=36",
        "Visible": f'=({in_ledger}) && (varAriView = "fmc" && fcrIsFMC) && LookUp(colAriBills, ID = varAriBill).Status = "Open"',
    })

    top_masthead = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=0",
            "Height": "=64",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=22",
            "PaddingRight": "=22",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXMasthead", masthead_info),
            wrap("hxAXUnit", make_ctrl("Classic/DropDown@2.3.1", p_unit)),
            wrap("hxAXQuickUpload", quick_upload_btn),
            wrap("hxAXLock", make_ctrl("Classic/Button@2.2.0", p_lock)),
            wrap("hxAXGo", make_ctrl("Classic/Button@2.2.0", p_go)),
            wrap("hxAXMore", make_ctrl("Classic/Button@2.2.0", p_more)),
        ],
    )

    top_rule = make_ctrl(
        "Rectangle@2.3.0",
        {
            "Fill": f'=ColorValue("{C_HAIRLINE}")',
            "FillPortions": "=0",
            "Height": "=1",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
        },
    )

    p_status = strip_pos(c["hxAXStatus"]["Properties"])
    p_status.update({
        "FillPortions": "=0",
        "Height": "=36",
        "HtmlText": f"=\"<div style='font-family:Consolas,monospace;font-size:12px;font-weight:700;height:36px;line-height:36px;padding:0 22px;background:{C_COBALT_BG};color:{C_COBALT};border-bottom:1px solid #BFDBFE'>⏳ \" & varAriBusy & \"</div>\"",
    })

    # =========================================================================
    # 3. LEDGER MODE SUB-RIBBON: FACET FILTERS (LEFT) + 4-STAGE DATUM (RIGHT)
    # =========================================================================
    flt_all = make_filter_pill(
        '="All [" & (CountRows(colAriLines) + CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"])))) & "]"',
        "all",
    )
    flt_check = make_filter_pill(
        '="Check [" & CountRows(Filter(colAriLines, Status = "Check")) & "]"',
        "check",
        {"Visible": "=!IsBlank(varAriBill)"},
    )
    flt_miss = make_filter_pill(
        '="Missing [" & CountRows(Filter(colAriLines, !(ReceiptId > 0))) & "]"',
        "missing",
        {"Visible": "=!IsBlank(varAriBill)"},
    )
    flt_done = make_filter_pill(
        '="Matched [" & CountRows(Filter(colAriLines, Status in ["Matched", "Declaration"])) & "]"',
        "matched",
        {"Visible": "=!IsBlank(varAriBill)"},
    )
    flt_wait = make_filter_pill(
        '="Queue [" & CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))) & "]"',
        "waiting",
        {"Visible": f"={has_unassigned}"},
    )

    datum_html = f"""=With({{b: LookUp(colAriBills, ID = varAriBill)}},
    With({{stg: If(IsBlank(b.ID) || Coalesce(b.Lines, 0) = 0, 1, b.Status = "Open", 2, b.Status = "Locked", 3, 4)}},
    "<div style='font-family:Consolas,monospace;font-size:10.5px;height:32px;line-height:32px;text-align:right;white-space:nowrap;letter-spacing:.04em;overflow:hidden'>" &
    "<span style='color:" & If(stg = 1, "{C_INK};font-weight:700;border-bottom:2px solid {C_BRASS};padding-bottom:2px", "{C_PINE};font-weight:700") & "'>" & If(stg > 1, "✓", "01") & " INTAKE</span>" &
    "<span style='color:{C_BORDER}'> ── </span>" &
    "<span style='color:" & If(stg > 2, "{C_PINE};font-weight:700", stg = 2, "{C_INK};font-weight:700;border-bottom:2px solid {C_BRASS};padding-bottom:2px", "{C_FAINT}") & "'>" & If(stg > 2, "✓", "02") & " RECONCILE</span>" &
    "<span style='color:{C_BORDER}'> ── </span>" &
    "<span style='color:" & If(stg > 3, "{C_PINE};font-weight:700", stg = 3, "{C_INK};font-weight:700;border-bottom:2px solid {C_BRASS};padding-bottom:2px", "{C_FAINT}") & "'>" & If(stg > 3, "✓", "03") & " PACK</span>" &
    "<span style='color:{C_BORDER}'> ── </span>" &
    "<span style='color:" & If(b.Status = "Paid", "{C_PINE};font-weight:700", stg = 4, "{C_INK};font-weight:700;border-bottom:2px solid {C_BRASS};padding-bottom:2px", "{C_FAINT}") & "'>" & If(b.Status = "Paid", "✓", "04") & " S34/PAID</span></div>"))"""

    sub_ribbon = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_STONE}")',
            "FillPortions": "=0",
            "Height": "=40",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=6",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=22",
            "PaddingRight": "=22",
            "Visible": f"={in_ledger}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXFltAll", flt_all),
            wrap("hxAXFltCheck", flt_check),
            wrap("hxAXFltMiss", flt_miss),
            wrap("hxAXFltDone", flt_done),
            wrap("hxAXFltWait", flt_wait),
            wrap(
                "hxAXPhaseDatum",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "FillPortions": "=1",
                        "Height": "=38",
                        "HtmlText": datum_html,
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=8",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                    },
                ),
            ),
        ],
    )

    sub_rule = make_ctrl(
        "Rectangle@2.3.0",
        {
            "Fill": f'=ColorValue("{C_HAIRLINE}")',
            "FillPortions": "=0",
            "Height": "=1",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": f"={in_ledger}",
        },
    )

    # =========================================================================
    # 4. MODE 1 — ZERO-MODAL 56% / 44% LIVE SPLIT-PANE AUDIT DESK (hxAXMid)
    # =========================================================================
    # --- 4A. LEFT PANE: RULED ARCHIVAL LEDGER (hxAXLedgerPane) ---
    p_lines_head = strip_pos(c["hxAXLinesHead"]["Properties"])
    p_lines_head.update({
        "FillPortions": "=0",
        "Height": "=32",
        "PaddingTop": "=0",
        "Visible": f"={has_filtered_rows}",
        "HtmlText": (
            f"=\"<div style='font-family:Consolas,monospace;background:{C_PAPER};border-bottom:1px solid {C_HAIRLINE};padding:0 30px 0 16px;overflow:hidden'>"
            f"<table style='width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px;font-weight:700;color:{C_MUTED};letter-spacing:.08em'>"
            f"<tr style='height:30px'><td style='width:46px'>NO.</td><td style='width:94px'>DATE</td><td>STATION / SOURCE</td>"
            f"<td style='width:86px;text-align:right;padding-right:10px'>AMOUNT</td><td style='width:124px;text-align:right'>STATUS</td></tr></table></div>\""
        ),
    })

    orig_lines_items = c["hxAXLines"]["Properties"]["Items"].lstrip("=").strip()
    filtered_lines_items = (
        f'=Filter({orig_lines_items}, Switch(Coalesce(varAriTestFlt, "all"), '
        '"check", Src = "line" && Status = "Check", '
        '"missing", Src = "line" && !(ReceiptId > 0), '
        '"matched", Src = "line" && Status in ["Matched", "Declaration"], '
        '"waiting", Src = "rec", true))'
    )

    p_lines = strip_pos(c["hxAXLines"]["Properties"])
    p_lines.update({
        "FillPortions": "=1",
        "Items": filtered_lines_items,
        "TemplateSize": "=58",
        "Visible": f"={has_filtered_rows}",
    })

    p_line_row = strip_pos(c["hxAXLineRow"]["Properties"])
    p_line_row.update({
        "Height": "=58",
        "HtmlText": f"""=If(ThisItem.Src = "rec",
With({{st: ThisItem.Status, nd: IsBlank(ThisItem.Gross) || IsBlank(ThisItem.TransDate), sel: ThisItem.ReceiptId = varAriFix}},
"<div style='font-family:Segoe UI,sans-serif;height:58px;box-sizing:border-box;padding:0 16px;border-bottom:1px solid {C_HAIRLINE};border-left:4px solid " & If(sel, "{C_OBSIDIAN}", st = "Failed", "{C_CRIMSON}", nd || ThisItem.Sev, "{C_AMBER}", "transparent") & ";background:" & If(sel, "#F1EDE3", "{C_SURFACE}") & "'>" &
"<table style='width:100%;height:57px;border-collapse:collapse;table-layout:fixed;font-size:13px;color:{C_INK};font-variant-numeric:tabular-nums'><tr>" &
"<td style='width:42px;font-family:Consolas,monospace;font-size:11.5px;color:{C_FAINT}'>—</td>" &
"<td style='width:94px;font-family:Consolas,monospace;font-size:11.5px;white-space:nowrap'>" & If(IsBlank(ThisItem.TransDate), "<span style='color:{C_FAINT}'>no date</span>", ThisItem.TransDate) & "</td>" &
"<td style='padding-right:10px'><div style='font-weight:" & If(sel, "700", "600") & ";white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & If(IsBlank(ThisItem.Supplier), "<span style='color:{C_FAINT};font-weight:400'>Station unreadable</span>", Substitute(Substitute(Substitute(ThisItem.Supplier, "&", "&amp;"), "<", "&lt;"), ">", "&gt;")) & "</div>" &
"<div style='font-size:11px;color:{C_MUTED};white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & Substitute(Substitute(Substitute(ThisItem.Where, "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div></td>" &
"<td style='width:86px;text-align:right;padding-right:10px;font-family:Consolas,monospace;font-size:12.5px;font-weight:700'>" & If(IsBlank(ThisItem.Gross), "<span style='color:{C_FAINT};font-weight:400'>—</span>", Text(ThisItem.Gross, "$#,##0.00", "en-US")) & "</td>" &
"<td style='width:124px;text-align:right;white-space:nowrap'><span style='display:inline-block;padding:2px 8px;border-radius:3px;font-family:Consolas,monospace;font-size:10.5px;font-weight:700;letter-spacing:.03em;" &
Switch(st, "Failed", "background:{C_CRIMSON_BG};color:{C_CRIMSON}'>✕ UNREAD", "Rejected", "background:{C_AMBER_BG};color:{C_AMBER}'>REJECTED", If(ThisItem.Sev, "background:{C_AMBER_BG};color:{C_AMBER}'>MULTI", nd, "background:{C_AMBER_BG};color:{C_AMBER}'>DETAILS", "background:{C_STONE};color:{C_MUTED}'>QUEUED")) & "</span></td></tr></table></div>"),
With({{st: ThisItem.Status, rc: LookUp(colAriRec, ID = ThisItem.ReceiptId), sel: ThisItem.ID = varAriLine, has: ThisItem.ReceiptId > 0, open: LookUp(colAriBills, ID = varAriBill).Status = "Open"}},
"<div style='font-family:Segoe UI,sans-serif;height:58px;box-sizing:border-box;padding:0 16px;border-bottom:1px solid {C_HAIRLINE};border-left:4px solid " & If(sel, "{C_OBSIDIAN}", st = "Check", "{C_COBALT}", !has, "{C_AMBER}", "{C_PINE}") & ";background:" & If(sel, "#F1EDE3", st = "Check", "#F8FAFF", !has, "#FFFDF7", "{C_SURFACE}") & "'>" &
"<table style='width:100%;height:57px;border-collapse:collapse;table-layout:fixed;font-size:13px;color:{C_INK};font-variant-numeric:tabular-nums'><tr>" &
"<td style='width:42px;font-family:Consolas,monospace;font-size:11.5px;font-weight:700;color:{C_INK}'>" & If(ThisItem.ReceiptNo > 0, Text(ThisItem.ReceiptNo, "00"), "—") & "</td>" &
"<td style='width:94px;font-family:Consolas,monospace;font-size:11.5px;white-space:nowrap'>" & ThisItem.TransDate & "</td>" &
"<td style='padding-right:10px'><div style='font-weight:" & If(sel, "700", "600") & ";white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & Substitute(Substitute(Substitute(ThisItem.Supplier & " · " & ThisItem.Location, "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div>" &
"<div style='font-size:11px;color:" & If(st = "Check", "{C_COBALT}", !has, "{C_AMBER}", "{C_MUTED}") & ";white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" &
If(st = "Check", "Verify: " & With({{l: ThisItem}}, If(!IsBlank(rc.RTotal) && Abs(rc.RTotal - l.Gross) >= 0.005, "receipt " & Text(rc.RTotal, "$#,##0.00", "en-US"), !IsBlank(rc.RDate) && rc.RDate <> l.TransDate, "dated " & rc.RDate, "confirm match in right desk")),
   "Veh " & ThisItem.VehicleUnit & " · " & ThisItem.Product) & "</div></td>" &
"<td style='width:86px;text-align:right;padding-right:10px;font-family:Consolas,monospace;font-size:12.5px;font-weight:700'>" & Text(ThisItem.Gross, "$#,##0.00", "en-US") & "</td>" &
"<td style='width:124px;text-align:right;white-space:nowrap'><span style='display:inline-block;padding:2px 8px;border-radius:3px;font-family:Consolas,monospace;font-size:10.5px;font-weight:700;letter-spacing:.03em;" &
Switch(st, "Check", "background:{C_COBALT_BG};color:{C_COBALT}'>● CHECK", "Declaration", "background:{C_PINE_BG};color:{C_PINE}'>✓ STAT DEC", "Matched", "background:{C_PINE_BG};color:{C_PINE}'>✓ RECEIPT" & If(varAriView = "fmc" && IsBlank(rc.GSRRankName), " !GSR", ""), "background:{C_AMBER_BG};color:{C_AMBER}'>▲ MISSING") & "</span></td></tr></table></div>"))""",
    })

    p_line_hit = strip_pos(c["hxAXLineHit"]["Properties"])
    p_line_hit.update({
        "Height": "=58",
        "HoverFill": "=RGBA(18, 21, 28, 0.04)",
        "OnSelect": (
            '=If(varAriFixDirty && LookUp(colAriBills, ID = varAriBill).Status = "Open", Select(hxAXMatch)); Set(varAriFixDirty, false); '
            'If(ThisItem.Src = "rec", Set(varAriLine, Blank()); Set(varAriMenu, Blank()); Set(varAriFix, ThisItem.ReceiptId); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false), '
            'Set(varAriMenu, Blank()); Set(varAriFix, Blank()); Set(varAriPickOn, false); Set(varAriRawOn, false); Set(varAriLine, ThisItem.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false))'
        ),
        "PressedFill": "=RGBA(18, 21, 28, 0.08)",
        "RadiusBottomLeft": "=0",
        "RadiusBottomRight": "=0",
        "RadiusTopLeft": "=0",
        "RadiusTopRight": "=0",
        "Tooltip": '=If(ThisItem.Src = "rec", "Inspect & edit receipt in right pane", "Inspect line & receipt evidence in right pane")',
        "Width": "=Parent.TemplateWidth",
        "X": "=0",
        "Y": "=0",
    })

    # Keep hxAXYes & hxAXNo hidden (clicking the row loads instant inline verification in right split pane!)
    p_yes = dict(c["hxAXYes"]["Properties"])
    p_yes["Visible"] = "=false"
    p_no = dict(c["hxAXNo"]["Properties"])
    p_no["Visible"] = "=false"

    flt_empty = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_SURFACE}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=10",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": f"=!({has_filtered_rows}) && {has_ledger_content}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXFltEmptyTxt",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "Height": "=48",
                        "HtmlText": f"=\"<div style='text-align:center;font-family:Segoe UI,sans-serif'><div style='font-family:Georgia,serif;font-size:17px;font-weight:700;color:{C_INK}'>No rows in this filter</div><div style='font-size:12px;color:{C_MUTED};margin-top:4px'>Clear the filter to see all receipts and activity sheet lines.</div></div>\"",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=320",
                    },
                ),
            ),
            wrap(
                "hxAXFltReset",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_paper_btn(
                        {
                            "FillPortions": "=0",
                            "LayoutMinHeight": "=0",
                            "LayoutMinWidth": "=0",
                            "OnSelect": '=Set(varAriTestFlt, "all")',
                            "PaddingBottom": "=0",
                            "PaddingTop": "=0",
                            "Size": "=9.5",
                            "Text": '="Show all rows"',
                            "Width": "=128",
                        },
                        height=34,
                        radius=6,
                    ),
                ),
            ),
        ],
    )

    empty_ledger = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_SURFACE}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=14",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=32",
            "PaddingRight": "=32",
            "Visible": f"=!{has_ledger_content}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXEmptyMsg",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "Height": "=86",
                        "HtmlText": (
                            f"=\"<div style='text-align:center;font-family:Segoe UI,sans-serif'>"
                            f"<div style='font-family:Consolas,monospace;font-size:10px;letter-spacing:.12em;color:{C_BRASS};font-weight:700'>EMPTY LEDGER</div>"
                            f"<div style='font-family:Georgia,serif;font-size:20px;font-weight:700;color:{C_INK};margin-top:6px'>No receipts or sheet loaded yet</div>"
                            f"<div style='font-size:12.5px;color:{C_MUTED};margin-top:6px'>Open Upload Studio to drop receipts or the monthly card-system activity sheet.</div></div>\""
                        ),
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=380",
                    },
                ),
            ),
            wrap(
                "hxAXEmptyGoUp",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_ink_btn(
                        {
                            "FillPortions": "=0",
                            "LayoutMinHeight": "=0",
                            "LayoutMinWidth": "=0",
                            "OnSelect": '=Set(varAriDeskMode, "intake")',
                            "PaddingBottom": "=0",
                            "PaddingTop": "=0",
                            "Size": "=10",
                            "Text": '="Open Upload Studio →"',
                            "Width": "=176",
                        },
                        height=38,
                        radius=6,
                    ),
                ),
            ),
        ],
    )

    p_foot_note = strip_pos(c["hxAXFootNote"]["Properties"])
    p_foot_note.update({
        "FillPortions": "=0",
        "Height": "=34",
        "HtmlText": f"""=With({{b: LookUp(colAriBills, ID = varAriBill)}}, "<div style='font-family:Segoe UI,sans-serif;height:34px;line-height:33px;box-sizing:border-box;background:{C_PAPER};border-top:1px solid {C_HAIRLINE};padding:0 16px;font-size:11.5px;color:{C_MUTED};white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & If(varAriView = "fmc" && fcrIsFMC, Switch(b.Status, "Open", If(CountRows(Filter(colAriLines, Status = "Check")) > 0, "Confirm Yes / No on Check lines in the right inspector, then click Prepare pack.", "Prepare pack freezes numbering and builds the Section 34 review pack."), "Locked", "Pack frozen — open Check the pack to sign Section 34.", "Paid", "Paid · DRMIS " & b.PaidDocNo & ".", "Section 34 signed", "Section 34 signed — open dossier to enter payment number.", ""), "Click any line or queued receipt to inspect its image and details side-by-side.") & "</div>")""",
    })

    ledger_pane = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_SURFACE}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=360",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXLinesHead", make_ctrl("HtmlViewer@2.1.0", p_lines_head)),
            wrap(
                "hxAXLines",
                make_ctrl(
                    "Gallery@2.15.0",
                    p_lines,
                    variant="Vertical",
                    children=[
                        wrap("hxAXLineRow", make_ctrl("HtmlViewer@2.1.0", p_line_row)),
                        wrap("hxAXLineHit", make_ctrl("Classic/Button@2.2.0", p_line_hit)),
                        wrap("hxAXYes", make_ctrl("Classic/Button@2.2.0", p_yes)),
                        wrap("hxAXNo", make_ctrl("Classic/Button@2.2.0", p_no)),
                    ],
                ),
            ),
            wrap("hxAXFltEmpty", flt_empty),
            wrap("hxAXEmptyLedger", empty_ledger),
            wrap("hxAXFootNote", make_ctrl("HtmlViewer@2.1.0", p_foot_note)),
        ],
    )

    split_divider = make_ctrl(
        "Rectangle@2.3.0",
        {
            "Fill": f'=ColorValue("{C_HAIRLINE}")',
            "FillPortions": "=0",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=1",
        },
    )

    # --- 4B. RIGHT PANE: PERSISTENT LIVE EVIDENCE & ACTION INSPECTOR (hxAXInspector) ---
    # Panel 1: Inline Fix Receipt Workbench (hxAXFix) — dark light-table + 2-col editor!
    def pair_cell(lbl_name: str, lbl_props: dict, inp_name: str, inp_props: dict, cell_name: str) -> dict:
        lp = strip_pos(lbl_props)
        lp.update({
            "Color": f'=ColorValue("{C_MUTED}")',
            "FontWeight": "=FontWeight.Semibold",
            "Height": "=16",
            "Size": "=8.5",
        })
        lp.pop("Width", None)
        ip = style_editorial_input(inp_props, height=34, radius=6)
        ip.pop("FillPortions", None)
        ip.pop("Width", None)
        ip["Size"] = "=10"
        return wrap(
            cell_name,
            make_ctrl(
                "GroupContainer@1.5.0",
                {
                    "DropShadow": "=DropShadow.None",
                    "Fill": "=Color.Transparent",
                    "FillPortions": "=1",
                    "LayoutAlignItems": "=LayoutAlignItems.Stretch",
                    "LayoutDirection": "=LayoutDirection.Vertical",
                    "LayoutGap": "=3",
                    "LayoutMinHeight": "=0",
                    "LayoutMinWidth": "=0",
                },
                variant="AutoLayout",
                children=[
                    wrap(lbl_name, make_ctrl("Label@2.5.1", lp)),
                    wrap(inp_name, make_ctrl("Classic/TextInput@2.3.2", ip)),
                ],
            ),
        )

    p_fix_pic = strip_pos(c["hxAXFixPic"]["Properties"])
    p_fix_pic.update({
        "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
        "BorderThickness": "=1",
        "Fill": f'=ColorValue("{C_OBSIDIAN}")',
        "Height": "=If(IsMatch(Coalesce(LookUp(colAriRec, ID = varAriFix).Pic, \"\"), \"^\\d+x\\d+;.*\"), 210, 0)",
        "ImagePosition": "=ImagePosition.Fit",
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
    })
    p_fix_pic.pop("Width", None)
    p_fix_pic.pop("AlignInContainer", None)

    fix_lighttable = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_LIGHTTABLE}")',
            "FillPortions": "=0",
            "Height": "=If(IsMatch(Coalesce(LookUp(colAriRec, ID = varAriFix).Pic, \"\"), \"^\\d+x\\d+;.*\"), 276, 56)",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=8",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=10",
            "PaddingLeft": "=12",
            "PaddingRight": "=12",
            "PaddingTop": "=10",
            "RadiusBottomLeft": "=8",
            "RadiusBottomRight": "=8",
            "RadiusTopLeft": "=8",
            "RadiusTopRight": "=8",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXFixPic", make_ctrl("Image@2.2.3", p_fix_pic)),
            wrap(
                "hxAXFixView",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    {
                        **strip_pos(c["hxAXFixView"]["Properties"]),
                        "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
                        "BorderThickness": "=1",
                        "Color": f'=ColorValue("{C_BRASS}")',
                        "Fill": f'=ColorValue("{C_OBSIDIAN_2}")',
                        "FillPortions": "=0",
                        "Height": "=32",
                        "HoverBorderColor": f'=ColorValue("{C_BRASS}")',
                        "HoverColor": "=Color.White",
                        "HoverFill": f'=ColorValue("{C_OBSIDIAN_3}")',
                        "RadiusBottomLeft": "=6",
                        "RadiusBottomRight": "=6",
                        "RadiusTopLeft": "=6",
                        "RadiusTopRight": "=6",
                        "Size": "=9.5",
                        "Text": '="⤢ Open full page PDF / image"',
                    },
                ),
            ),
        ],
    )

    p_fix_top = strip_pos(c["hxAXFixTop"]["Properties"])
    p_fix_top["HtmlText"] = f"""=With({{r: LookUp(colAriRec, ID = varAriFix)}}, With({{sib: Sort(Filter(colAriRec, DocId = r.DocId && PageNo = r.PageNo && Status <> "Removed"), Coalesce(Part, 0), SortOrder.Ascending)}},
"<div style='font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_INK};line-height:1.45'>" &
"<div style='font-family:Georgia,serif;font-size:17px;font-weight:700;word-break:break-word'>" & Substitute(Substitute(Substitute(Mid(r.FileName, 17), "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div>" &
"<div style='font-family:Consolas,monospace;font-size:11px;color:{C_MUTED};margin-top:2px'>PAGE " & r.PageNo & If(CountRows(sib) > 1, " · PART " & CountRows(Filter(sib, Coalesce(Part, 0) <= Coalesce(r.Part, 0))) & "/" & CountRows(sib), "") & If(!IsBlank(r.Note), " · " & Substitute(Substitute(Substitute(r.Note, "&", "&amp;"), "<", "&lt;"), ">", "&gt;"), "") & "</div>" &
If("several" in Split(Coalesce(r.RMissing, ""), ",").Value, "<div style='margin-top:8px;padding:8px 10px;border-radius:6px;border-left:3px solid {C_AMBER};background:{C_AMBER_BG};color:{C_AMBER}'><b>Multiple receipts detected as one.</b> Verify below and use + Missed for the others.</div>", "") &
If(r.Status in ["Matched", "Check"] || r.ReceiptNo > 0, "", "<div style='margin-top:8px;padding:8px 10px;border-radius:6px;border-left:3px solid " & If(r.Status = "Failed", "{C_CRIMSON};background:{C_CRIMSON_BG};color:{C_CRIMSON}", !(r.Status in ["Rejected", "Skipped"]) && !IsBlank(r.RDate) && !IsBlank(r.RTotal), "{C_PINE};background:{C_PINE_BG};color:{C_PINE}", "{C_AMBER};background:{C_AMBER_BG};color:{C_AMBER}") & "'>" &
 Switch(r.Status, "Failed", "OCR could not read this receipt. Enter its details below, re-read, or remove.",
   "Rejected", "Rejected as a mismatch. Correct the details below to re-match.",
   "Skipped", "Read as an activity sheet, not a receipt.",
   If(IsBlank(r.RDate) || IsBlank(r.RTotal), "Missing date or total (highlighted below). Type from the receipt image to enable auto-matching.",
      "✓ Ready to match once the monthly activity sheet is uploaded.")) & "</div>") & "</div>"))"""

    fix_row1 = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": "=Color.Transparent",
            "FillPortions": "=0",
            "Height": "=54",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": '=LookUp(colAriRec, ID = varAriFix).Status <> "Skipped"',
        },
        variant="AutoLayout",
        children=[
            pair_cell("hxAXFixDateLbl", c["hxAXFixDateLbl"]["Properties"], "hxAXFixDate", c["hxAXFixDate"]["Properties"], "hxAXFixDateCell"),
            pair_cell("hxAXFixAmtLbl", c["hxAXFixAmtLbl"]["Properties"], "hxAXFixAmt", c["hxAXFixAmt"]["Properties"], "hxAXFixAmtCell"),
        ],
    )

    fix_row2 = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": "=Color.Transparent",
            "FillPortions": "=0",
            "Height": "=54",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": '=LookUp(colAriRec, ID = varAriFix).Status <> "Skipped"',
        },
        variant="AutoLayout",
        children=[
            pair_cell("hxAXFixLitLbl", c["hxAXFixLitLbl"]["Properties"], "hxAXFixLit", c["hxAXFixLit"]["Properties"], "hxAXFixLitCell"),
            pair_cell("hxAXFixCardLbl", c["hxAXFixCardLbl"]["Properties"], "hxAXFixCard", c["hxAXFixCard"]["Properties"], "hxAXFixCardCell"),
        ],
    )

    fix_row3 = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": "=Color.Transparent",
            "FillPortions": "=0",
            "Height": "=54",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": '=LookUp(colAriRec, ID = varAriFix).Status <> "Skipped"',
        },
        variant="AutoLayout",
        children=[
            pair_cell("hxAXFixSiteLbl", c["hxAXFixSiteLbl"]["Properties"], "hxAXFixSite", c["hxAXFixSite"]["Properties"], "hxAXFixSiteCell"),
            pair_cell("hxAXFixTransLbl", c["hxAXFixTransLbl"]["Properties"], "hxAXFixTrans", c["hxAXFixTrans"]["Properties"], "hxAXFixTransCell"),
        ],
    )

    p_fix_again = style_paper_btn(c["hxAXFixAgain"]["Properties"], height=32, radius=6)
    p_fix_again.update({"FillPortions": "=1", "Size": "=9", "Text": '="Re-read OCR"'})
    p_fix_join = style_paper_btn(c["hxAXFixJoin"]["Properties"], height=32, radius=6)
    p_fix_join.update({"FillPortions": "=1", "Size": "=9", "Text": '="Join next"'})
    p_fix_add = style_paper_btn(c["hxAXFixAdd"]["Properties"], height=32, radius=6)
    p_fix_add.update({"FillPortions": "=1", "Size": "=9", "Text": '="+ Missed receipt"'})
    p_fix_del = style_paper_btn(c["hxAXFixDel"]["Properties"], height=32, radius=6)
    p_fix_del.update({
        "BorderColor": '=ColorValue("#FCA5A5")',
        "Color": f'=ColorValue("{C_CRIMSON}")',
        "FillPortions": "=1",
        "HoverBorderColor": f'=ColorValue("{C_CRIMSON}")',
        "HoverColor": f'=ColorValue("{C_CRIMSON}")',
        "HoverFill": f'=ColorValue("{C_CRIMSON_BG}")',
        "Size": "=9",
        "Text": '="Remove"',
    })

    p_fix_read_box = strip_pos(c["hxAXFixReadBox"]["Properties"])
    p_fix_read_box.update({
        "BorderColor": f'=ColorValue("{C_HAIRLINE}")',
        "BorderThickness": "=1",
        "Fill": f'=ColorValue("{C_SURFACE}")',
        "Height": "=104",
        "RadiusBottomLeft": "=6",
        "RadiusBottomRight": "=6",
        "RadiusTopLeft": "=6",
        "RadiusTopRight": "=6",
    })

    fix_inline = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=20",
            "PaddingLeft": "=18",
            "PaddingRight": "=18",
            "PaddingTop": "=14",
            "Visible": f"={has_fix}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXFixNav",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "DropShadow": "=DropShadow.None",
                        "Fill": "=Color.Transparent",
                        "FillPortions": "=0",
                        "Height": "=32",
                        "LayoutAlignItems": "=LayoutAlignItems.Center",
                        "LayoutDirection": "=LayoutDirection.Horizontal",
                        "LayoutGap": "=6",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap("hxAXFixPrev", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXFixPrev"]["Properties"], height=30, radius=6))),
                        wrap("hxAXFixNext", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXFixNext"]["Properties"], height=30, radius=6))),
                        wrap(
                            "hxAXFixGap",
                            make_ctrl(
                                "Label@2.5.1",
                                {
                                    **strip_pos(c["hxAXFixGap"]["Properties"]),
                                    "Color": f'=ColorValue("{C_BRASS}")',
                                    "Font": "=Font.'Courier New'",
                                    "FontWeight": "=FontWeight.Bold",
                                    "Height": "=24",
                                    "Size": "=8.5",
                                    "Text": '="INSPECTOR · RECEIPT DETAIL"',
                                },
                            ),
                        ),
                        wrap("hxAXFixClose", make_ctrl("Classic/Button@2.2.0", style_paper_btn({**c["hxAXFixClose"]["Properties"], "Text": '="Done ✕"', "Width": "=82", "Size": "=9.5"}, height=30, radius=6))),
                    ],
                ),
            ),
            wrap("hxAXFixTop", make_ctrl("HtmlViewer@2.1.0", p_fix_top)),
            wrap("hxAXFixLightTable", fix_lighttable),
            wrap("hxAXFixRow1", fix_row1),
            wrap("hxAXFixRow2", fix_row2),
            wrap("hxAXFixRow3", fix_row3),
            wrap("hxAXFixSave", make_ctrl("Classic/Button@2.2.0", style_ink_btn(c["hxAXFixSave"]["Properties"], height=38, radius=6))),
            wrap(
                "hxAXFixActRow",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "DropShadow": "=DropShadow.None",
                        "Fill": "=Color.Transparent",
                        "FillPortions": "=0",
                        "Height": "=32",
                        "LayoutAlignItems": "=LayoutAlignItems.Center",
                        "LayoutDirection": "=LayoutDirection.Horizontal",
                        "LayoutGap": "=6",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap("hxAXFixAgain", make_ctrl("Classic/Button@2.2.0", p_fix_again)),
                        wrap("hxAXFixJoin", make_ctrl("Classic/Button@2.2.0", p_fix_join)),
                        wrap("hxAXFixAdd", make_ctrl("Classic/Button@2.2.0", p_fix_add)),
                        wrap("hxAXFixDel", make_ctrl("Classic/Button@2.2.0", p_fix_del)),
                    ],
                ),
            ),
            wrap("hxAXFixReadCap", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXFixReadCap"]["Properties"]))),
            wrap(
                "hxAXFixReadBox",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    p_fix_read_box,
                    variant="AutoLayout",
                    children=[wrap("hxAXFixRead", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXFixRead"]["Properties"])))],
                ),
            ),
        ],
    )

    # Panel 2: Inline Line Evidence & Human Verdict Workbench (hxAXDrawer)
    p_draw_pic = strip_pos(c["hxAXPic"]["Properties"])
    p_draw_pic.update({
        "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
        "BorderThickness": "=1",
        "Fill": f'=ColorValue("{C_OBSIDIAN}")',
        "Height": "=If(IsMatch(Coalesce(LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId).Pic, \"\"), \"^\\d+x\\d+;.*\"), 220, 0)",
        "ImagePosition": "=ImagePosition.Fit",
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
    })
    p_draw_pic.pop("Width", None)
    p_draw_pic.pop("AlignInContainer", None)

    p_no_pic = strip_pos(c["hxAXNoPic"]["Properties"])
    p_no_pic["HtmlText"] = (
        p_no_pic["HtmlText"]
        .replace("color:#4a5568", "color:#CBD5E1")
        .replace("color:#1b2230", "color:#F8FAFC")
        .replace("background:#f6f8fb", f"background:{C_OBSIDIAN_2}")
        .replace("border:1px dashed #c3ccd9", f"border:1px dashed {C_OBSIDIAN_3}")
    )

    draw_lighttable = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_LIGHTTABLE}")',
            "FillPortions": "=0",
            "Height": "=If(IsMatch(Coalesce(LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId).Pic, \"\"), \"^\\d+x\\d+;.*\"), 312, 152)",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=6",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=10",
            "PaddingLeft": "=12",
            "PaddingRight": "=12",
            "PaddingTop": "=8",
            "RadiusBottomLeft": "=8",
            "RadiusBottomRight": "=8",
            "RadiusTopLeft": "=8",
            "RadiusTopRight": "=8",
            "Visible": "=LookUp(colAriLines, ID = varAriLine).ReceiptId > 0",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXPicCap",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        **strip_pos(c["hxAXPicCap"]["Properties"]),
                        "HtmlText": c["hxAXPicCap"]["Properties"]["HtmlText"].replace("color:#4a5568", "color:#CBD5E1"),
                    },
                ),
            ),
            wrap("hxAXPic", make_ctrl("Image@2.2.3", p_draw_pic)),
            wrap("hxAXNoPic", make_ctrl("HtmlViewer@2.1.0", p_no_pic)),
            wrap(
                "hxAXView",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    {
                        **strip_pos(c["hxAXView"]["Properties"]),
                        "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
                        "BorderThickness": "=1",
                        "Color": f'=ColorValue("{C_BRASS}")',
                        "Fill": f'=ColorValue("{C_OBSIDIAN_2}")',
                        "FillPortions": "=0",
                        "Height": "=32",
                        "HoverBorderColor": f'=ColorValue("{C_BRASS}")',
                        "HoverColor": "=Color.White",
                        "HoverFill": f'=ColorValue("{C_OBSIDIAN_3}")',
                        "RadiusBottomLeft": "=6",
                        "RadiusBottomRight": "=6",
                        "RadiusTopLeft": "=6",
                        "RadiusTopRight": "=6",
                        "Size": "=9.5",
                        "Text": '="⤢ Open full page"',
                    },
                ),
            ),
        ],
    )

    p_detail = strip_pos(c["hxAXDetail"]["Properties"])
    p_detail["HtmlText"] = f"""=With({{l: LookUp(colAriLines, ID = varAriLine), r: LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId)}},
"<div style='font-family:Segoe UI,sans-serif;color:{C_INK};line-height:1.4'>" &
"<div style='font-family:Georgia,serif;font-size:17px;font-weight:700'>" & Switch(l.Status, "Check", If(r.Kind = "Declaration", "Verify statutory declaration", "Verify fuel receipt match"), "Missing", "Missing receipt", "Declaration", "Stat dec (" & l.ReceiptNo & ") verified", "Receipt (" & l.ReceiptNo & ") matched") & "</div>" &
"<div style='font-family:Consolas,monospace;font-size:11px;color:{C_MUTED};margin-top:3px'>" & l.TransDate & " · <b style='color:{C_INK}'>" & Text(l.Gross, "$#,##0.00", "en-US") & "</b> · " & Text(l.Litres, "0.0", "en-US") & " L · VEH " & l.VehicleUnit & " · CARD …" & l.CardLast4 & "</div>" &
"<div style='font-size:12px;color:{C_MUTED};margin-top:2px'>" & Substitute(Substitute(Substitute(l.Supplier & ", " & l.Location, "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div></div>")"""

    p_ask = strip_pos(c["hxAXAsk"]["Properties"])
    p_ask["HtmlText"] = f"""=With({{l: LookUp(colAriLines, ID = varAriLine), r: LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId)}},
"<div style='font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_INK};line-height:1.45;font-variant-numeric:tabular-nums'>" &
Switch(l.Status,
 "Check", "<div style='padding:8px 10px;border-radius:6px;background:{C_COBALT_BG};border-left:3px solid {C_COBALT};color:{C_INK}'><b>Human verdict needed:</b> " & If(!("date" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value) && "date~" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "date is a near match", !("date" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value), "date not found on receipt", l.MatchScore - IfError(Value(Last(Split(Coalesce(l.MatchEvidence, ""), "next best ")).Value), 0) < 4, "another receipt looks close", "partial field match") & ".</div>",
 "Missing", "<div style='padding:8px 10px;border-radius:6px;background:{C_AMBER_BG};border-left:3px solid {C_AMBER};color:{C_AMBER}'><b>No receipt linked.</b> Drop a file in Upload Studio or assign a queued receipt below.</div>",
 "<div style='padding:8px 10px;border-radius:6px;background:{C_PINE_BG};border-left:3px solid {C_PINE};color:{C_PINE}'>" & If(!IsBlank(l.ConfirmedByEmail), "Confirmed by " & Substitute(Substitute(Substitute(Coalesce(LookUp(colPeople, Lower(Email) = Lower(l.ConfirmedByEmail)).Title, l.ConfirmedByEmail), "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & If(IsBlank(l.ConfirmedAt), "", " · " & Text(l.ConfirmedAt, "yyyy-mm-dd")), "Auto-matched: activity sheet and receipt agree.") & "</div>") &
If(l.ReceiptId > 0 && !("picked by hand" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value),
 "<table style='width:100%;border-collapse:collapse;font-size:12px;margin-top:10px;background:{C_SURFACE};border:1px solid {C_HAIRLINE}'>" &
 "<tr style='background:{C_STONE};font-family:Consolas,monospace;font-size:10px;color:{C_MUTED}'><td style='padding:5px 8px'>FIELD</td><td style='padding:5px 8px'>SHEET</td><td style='padding:5px 8px'>RECEIPT</td><td style='padding:5px 8px;text-align:right'>RULE</td></tr>" &
 "<tr style='border-top:1px solid {C_HAIRLINE}'><td style='padding:5px 8px;color:{C_MUTED}'>Amount</td><td style='padding:5px 8px;font-weight:700'>" & Text(l.Gross, "$#,##0.00", "en-US") & "</td><td style='padding:5px 8px'>" & If(IsBlank(r.RTotal), "—", Text(r.RTotal, "$#,##0.00", "en-US")) & "</td><td style='padding:5px 8px;text-align:right;font-family:Consolas,monospace;font-size:10.5px;font-weight:700;color:" & If("amount" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_PINE}'>✓ OK", "amount~" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_AMBER}'>≈ NEAR", "{C_FAINT}'>—") & "</td></tr>" &
 "<tr style='border-top:1px solid {C_HAIRLINE}'><td style='padding:5px 8px;color:{C_MUTED}'>Date</td><td style='padding:5px 8px;font-weight:700'>" & l.TransDate & "</td><td style='padding:5px 8px'>" & Coalesce(r.RDate, "—") & "</td><td style='padding:5px 8px;text-align:right;font-family:Consolas,monospace;font-size:10.5px;font-weight:700;color:" & If("date" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_PINE}'>✓ OK", "date~" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_AMBER}'>≈ NEAR", "{C_FAINT}'>—") & "</td></tr>" &
 "<tr style='border-top:1px solid {C_HAIRLINE}'><td style='padding:5px 8px;color:{C_MUTED}'>Station</td><td style='padding:5px 8px'>" & Substitute(Substitute(Substitute(l.Location, "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</td><td style='padding:5px 8px'>" & Substitute(Substitute(Substitute(Coalesce(r.RStation, "—"), "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</td><td style='padding:5px 8px;text-align:right;font-family:Consolas,monospace;font-size:10.5px;font-weight:700;color:" & If("addr" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_PINE}'>✓ OK", "addr~" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_AMBER}'>≈ NEAR", "{C_FAINT}'>—") & "</td></tr>" &
 "<tr style='border-top:1px solid {C_HAIRLINE}'><td style='padding:5px 8px;color:{C_MUTED}'>Litres</td><td style='padding:5px 8px'>" & Text(l.Litres, "0.0", "en-US") & " L</td><td style='padding:5px 8px'>" & If(IsBlank(r.RLitres), "—", Text(r.RLitres, "0.000", "en-US") & " L") & "</td><td style='padding:5px 8px;text-align:right;font-family:Consolas,monospace;font-size:10.5px;font-weight:700;color:" & If("litres" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_PINE}'>✓ OK", "litres~" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_AMBER}'>≈ NEAR", "{C_FAINT}'>—") & "</td></tr>" &
 "<tr style='border-top:1px solid {C_HAIRLINE}'><td style='padding:5px 8px;color:{C_MUTED}'>Card</td><td style='padding:5px 8px'>…" & l.CardLast4 & "</td><td style='padding:5px 8px'>" & If(IsBlank(r.RCard), "—", "…" & r.RCard) & "</td><td style='padding:5px 8px;text-align:right;font-family:Consolas,monospace;font-size:10.5px;font-weight:700;color:" & If("card" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_PINE}'>✓ OK", "card~" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "{C_AMBER}'>≈ NEAR", "{C_FAINT}'>—") & "</td></tr></table>",
 l.ReceiptId > 0, "<div style='margin-top:6px;font-size:11.5px;color:{C_MUTED}'>Assigned manually.</div>", "") & "</div>")"""

    p_yes2 = style_ink_btn(c["hxAXYes2"]["Properties"], height=38, radius=6)
    p_yes2.update({
        "Fill": f'=ColorValue("{C_PINE}")',
        "BorderColor": f'=ColorValue("{C_PINE}")',
        "HoverFill": '=ColorValue("#166534")',
        "FillPortions": "=1",
        "Size": "=9.5",
    })
    p_no2 = style_paper_btn(c["hxAXNo2"]["Properties"], height=38, radius=6)
    p_no2.update({"FillPortions": "=1", "Size": "=9.5", "Text": '="✕ Different receipt"'})

    verdict_row = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": "=Color.Transparent",
            "FillPortions": "=0",
            "Height": "=38",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=8",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": '=LookUp(colAriLines, ID = varAriLine).Status = "Check" && LookUp(colAriBills, ID = varAriBill).Status = "Open"',
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXYes2", make_ctrl("Classic/Button@2.2.0", p_yes2)),
            wrap("hxAXNo2", make_ctrl("Classic/Button@2.2.0", p_no2)),
        ],
    )

    p_pick_tgl = strip_pos(c["hxAXPickTgl"]["Properties"])
    p_pick_tgl.update({
        "Color": f'=ColorValue("{C_COBALT}")',
        "Fill": "=Color.Transparent",
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=ColorValue("{C_STONE}")',
        "PressedFill": f'=ColorValue("{C_HAIRLINE}")',
        "Size": "=9.5",
    })
    p_raw_tgl = strip_pos(c["hxAXRawTgl"]["Properties"])
    p_raw_tgl.update({
        "Color": f'=ColorValue("{C_COBALT}")',
        "Fill": "=Color.Transparent",
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=ColorValue("{C_STONE}")',
        "PressedFill": f'=ColorValue("{C_HAIRLINE}")',
        "Size": "=9.5",
    })
    p_pick_use = style_paper_btn(c["hxAXPickUse"]["Properties"], height=32, radius=6)
    p_pick_use["X"] = c["hxAXPickUse"]["Properties"]["X"]
    p_pick_use["Y"] = c["hxAXPickUse"]["Properties"]["Y"]

    drawer_inline = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=20",
            "PaddingLeft": "=18",
            "PaddingRight": "=18",
            "PaddingTop": "=14",
            "Visible": f"={has_line}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXDrawNav",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "DropShadow": "=DropShadow.None",
                        "Fill": "=Color.Transparent",
                        "FillPortions": "=0",
                        "Height": "=32",
                        "LayoutAlignItems": "=LayoutAlignItems.Center",
                        "LayoutDirection": "=LayoutDirection.Horizontal",
                        "LayoutGap": "=6",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxAXDrawEyebrow",
                            make_ctrl(
                                "Label@2.5.1",
                                {
                                    "Color": f'=ColorValue("{C_BRASS}")',
                                    "FillPortions": "=1",
                                    "Font": "=Font.'Courier New'",
                                    "FontWeight": "=FontWeight.Bold",
                                    "Height": "=24",
                                    "LayoutMinHeight": "=0",
                                    "LayoutMinWidth": "=0",
                                    "Size": "=8.5",
                                    "Text": '="INSPECTOR · LINE EVIDENCE"',
                                },
                            ),
                        ),
                        wrap("hxAXDrawerClose", make_ctrl("Classic/Button@2.2.0", {k: v for k, v in style_paper_btn({**c["hxAXDrawerClose"]["Properties"], "Text": '="Close ✕"', "Width": "=82", "Size": "=9.5"}, height=30, radius=6).items() if k != "AlignInContainer"})),
                    ],
                ),
            ),
            wrap("hxAXDetail", make_ctrl("HtmlViewer@2.1.0", p_detail)),
            wrap("hxAXDrawLeft", draw_lighttable),
            wrap("hxAXAsk", make_ctrl("HtmlViewer@2.1.0", p_ask)),
            wrap("hxAXVerdictRow", verdict_row),
            wrap("hxAXUnmatch", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXUnmatch"]["Properties"], height=36, radius=6))),
            wrap("hxAXPickTgl", make_ctrl("Classic/Button@2.2.0", p_pick_tgl)),
            wrap("hxAXPickLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXPickLbl"]["Properties"]))),
            wrap(
                "hxAXPickGal",
                make_ctrl(
                    "Gallery@2.15.0",
                    strip_pos(c["hxAXPickGal"]["Properties"]),
                    variant="Vertical",
                    children=[
                        wrap("hxAXPickPic", make_ctrl("Image@2.2.3", c["hxAXPickPic"]["Properties"])),
                        wrap("hxAXPickTxt", make_ctrl("HtmlViewer@2.1.0", c["hxAXPickTxt"]["Properties"])),
                        wrap("hxAXPickUse", make_ctrl("Classic/Button@2.2.0", p_pick_use)),
                    ],
                ),
            ),
            wrap("hxAXGsrLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXGsrLbl"]["Properties"]))),
            wrap("hxAXGsrName", make_ctrl("Classic/TextInput@2.3.2", style_editorial_input(c["hxAXGsrName"]["Properties"], height=36, radius=6))),
            wrap("hxAXGsrDate", make_ctrl("Classic/TextInput@2.3.2", style_editorial_input(c["hxAXGsrDate"]["Properties"], height=36, radius=6))),
            wrap("hxAXGsrSave", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXGsrSave"]["Properties"], height=36, radius=6))),
            wrap("hxAXRawTgl", make_ctrl("Classic/Button@2.2.0", p_raw_tgl)),
            wrap("hxAXRaw", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXRaw"]["Properties"]))),
            wrap("hxAXEdit", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXEdit"]["Properties"], height=36, radius=6))),
        ],
    )

    # Panel 3: Smart Triage Briefing (when no row is selected yet!)
    idle_brief_html = f"""=With({{b: LookUp(colAriBills, ID = varAriBill), chk: CountRows(Filter(colAriLines, Status = "Check")), miss: CountRows(Filter(colAriLines, !(ReceiptId > 0))), recs: Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))}},
    With({{rq: CountRows(recs), nd: CountRows(Filter(recs, Status = "Failed" || IsBlank(RTotal) || IsBlank(RDate)))}},
    "<div style='font-family:Segoe UI,sans-serif;color:{C_INK}'>" &
    "<div style='font-family:Consolas,monospace;font-size:10px;font-weight:700;letter-spacing:.12em;color:{C_BRASS}'>LIVE EVIDENCE LIGHT-TABLE</div>" &
    "<div style='font-family:Georgia,serif;font-size:22px;font-weight:700;line-height:1.2;margin-top:8px'>" &
    If(chk > 0, chk & If(chk = 1, " receipt match needs your verdict", " receipt matches need your verdict"),
       miss > 0, miss & If(miss = 1, " activity line is missing proof", " activity lines are missing proof"),
       nd > 0, nd & If(nd = 1, " queued receipt needs details", " queued receipts need details"),
       rq > 0, rq & If(rq = 1, " receipt is ready in the queue", " receipts are ready in the queue"),
       !IsBlank(b.ID), "All lines accounted for",
       "Select a row or drop files to begin") & "</div>" &
    "<div style='font-size:13px;color:{C_MUTED};line-height:1.55;margin-top:10px'>" &
    If(chk > 0, "Click any row on the left — or launch the next Check item below — to inspect the fuel receipt side-by-side against the activity sheet without leaving the ledger.",
       nd > 0, "Click any row on the left — or start triaging below — to view the receipt on the dark light-table and type missing date/total fields directly inline.",
       rq > 0, "Your receipts are read and waiting. Drop the monthly card-system PDF (SHEET-…) in Upload Studio to auto-match every line.",
       !IsBlank(b.ID), "Every line in this month has a matched receipt or stat dec. Click any row to verify its image or GSR.",
       "Drop scanned receipts in Station 01 and your monthly ARI activity sheet PDF in Station 02 inside Upload Studio.") & "</div>" &
    "<div style='margin-top:18px;padding:14px 16px;background:{C_SURFACE};border:1px solid {C_HAIRLINE};border-radius:8px'>" &
    "<div style='font-family:Consolas,monospace;font-size:10px;color:{C_MUTED};letter-spacing:.08em;margin-bottom:8px'>DESK SNAPSHOT</div>" &
    "<table style='width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums'>" &
    "<tr style='border-bottom:1px solid {C_HAIRLINE}'><td style='padding:6px 0;color:{C_MUTED}'>Active month</td><td style='padding:6px 0;text-align:right;font-weight:600'>" & If(IsBlank(b.ID), "None loaded", IfError(Text(DateValue(b.BillMonth & "-01"), "MMMM yyyy", "en-US"), b.BillMonth)) & "</td></tr>" &
    "<tr style='border-bottom:1px solid {C_HAIRLINE}'><td style='padding:6px 0;color:{C_MUTED}'>Queued receipts</td><td style='padding:6px 0;text-align:right;font-weight:600'>" & rq & If(nd > 0, " (" & nd & " need details)", "") & "</td></tr>" &
    "<tr><td style='padding:6px 0;color:{C_MUTED}'>Saved months</td><td style='padding:6px 0;text-align:right;font-weight:600'>" & CountRows(colAriBills) & "</td></tr>" &
    "</table></div></div>"))"""

    next_triage_btn = make_ctrl(
        "Classic/Button@2.2.0",
        style_ink_btn(
            {
                "FillPortions": "=0",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": (
                    '=With({chk: First(Sort(Filter(colAriLines, Status = "Check"), RowNo)), '
                    'miss: First(Sort(Filter(colAriLines, !(ReceiptId > 0)), RowNo)), '
                    'nd: First(Sort(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]) && (Status = "Failed" || IsBlank(RTotal) || IsBlank(RDate))), ID, SortOrder.Ascending)), '
                    'anyr: First(Sort(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"])), ID, SortOrder.Ascending)), '
                    'anyl: First(Sort(colAriLines, RowNo))}, '
                    'If(!IsBlank(chk.ID), Set(varAriFix, Blank()); Set(varAriLine, chk.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false), '
                    '!IsBlank(miss.ID), Set(varAriFix, Blank()); Set(varAriLine, miss.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false), '
                    '!IsBlank(nd.ID), Set(varAriLine, Blank()); Set(varAriFix, nd.ID); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false), '
                    '!IsBlank(anyr.ID), Set(varAriLine, Blank()); Set(varAriFix, anyr.ID); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false), '
                    '!IsBlank(anyl.ID), Set(varAriFix, Blank()); Set(varAriLine, anyl.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false), '
                    'Set(varAriDeskMode, "intake")))'
                ),
                "PaddingBottom": "=0",
                "PaddingTop": "=0",
                "Size": "=10",
                "Text": f'=If({has_ledger_content}, "Open next item needing attention →", "Open Upload Studio →")',
            },
            height=42,
            radius=6,
        ),
    )

    go_upload_secondary = make_ctrl(
        "Classic/Button@2.2.0",
        style_paper_btn(
            {
                "FillPortions": "=0",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": '=Set(varAriDeskMode, "intake")',
                "PaddingBottom": "=0",
                "PaddingTop": "=0",
                "Size": "=9.5",
                "Text": '="↑ Upload receipts or activity sheet"',
                "Visible": f"={has_ledger_content}",
            },
            height=38,
            radius=6,
        ),
    )

    desk_idle = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=14",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=32",
            "PaddingLeft": "=28",
            "PaddingRight": "=28",
            "PaddingTop": "=32",
            "Visible": f"=!{has_fix} && !{has_line}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXIdleBrief",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "AutoHeight": "=true",
                        "FillPortions": "=0",
                        "HtmlText": idle_brief_html,
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                    },
                ),
            ),
            wrap("hxAXNextTriage", next_triage_btn),
            wrap("hxAXGoUpload", go_upload_secondary),
        ],
    )

    inspector_pane = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=0",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=Min(548, Max(400, Round(Parent.Width * 0.43, 0)))",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXFix", fix_inline),
            wrap("hxAXDrawer", drawer_inline),
            wrap("hxAXDeskIdle", desk_idle),
        ],
    )

    mid_audit_desk = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_SURFACE}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": f"={in_ledger}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXMain", ledger_pane),
            wrap("hxAXSplitRule", split_divider),
            wrap("hxAXInspector", inspector_pane),
        ],
    )

    # =========================================================================
    # 5. MODE 2 — DEDICATED 50/50 DOCUMENT INTAKE STUDIO (hxAXIntakeView)
    # =========================================================================
    p_up_head = strip_pos(c["hxAXUpHead"]["Properties"])
    p_up_head["HtmlText"] = (
        f"=\"<div style='font-family:Segoe UI,sans-serif;color:{C_INK}'>"
        f"<div style='font-family:Consolas,monospace;font-size:10.5px;font-weight:700;letter-spacing:.1em;color:{C_BRASS}'>STATION 01</div>"
        f"<div style='font-family:Georgia,serif;font-size:20px;font-weight:700;margin-top:2px'>Receipts &amp; Stat Decs</div>"
        f"<div style='font-size:12.5px;color:{C_MUTED};line-height:1.45;margin-top:4px'>Scanned PDFs or phone photos, up to 20 pages per file. Multiple upright receipts side-by-side on one page are split automatically.</div></div>\""
    )

    p_gsr_lbl = strip_pos(c["hxAXGsrLblBy"]["Properties"])
    p_gsr_lbl.update({
        "Height": "=18",
        "HtmlText": f"=\"<div style='font-family:Consolas,monospace;font-size:10px;font-weight:700;letter-spacing:.06em;color:{C_MUTED}'>GSR RECEIVER (APPLIED TO DROPPED RECEIPTS)</div>\"",
    })
    p_gsr_by = style_editorial_input(c["hxAXGsrBy"]["Properties"], height=36, radius=6)
    p_gsr_note = strip_pos(c["hxAXGsrByNote"]["Properties"])
    p_gsr_note["HtmlText"] = f"=\"<div style='font-size:11.5px;color:{C_MUTED}'>Dated with each receipt's fuel date; stat decs receive no GSR.</div>\""

    p_up = strip_pos(c["hxAXUp"]["Properties"])
    p_up.update({"BorderColor": f'=ColorValue("{C_BORDER}")', "LayoutMinHeight": "=130"})

    p_up_count = strip_pos(c["hxAXUpCount"]["Properties"])

    station_receipts = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderStyle": "=BorderStyle.Dashed",
            "BorderThickness": "=1.5",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_SURFACE}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=20",
            "PaddingLeft": "=22",
            "PaddingRight": "=22",
            "PaddingTop": "=20",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXUpHead", make_ctrl("HtmlViewer@2.1.0", p_up_head)),
            wrap("hxAXGsrLblBy", make_ctrl("HtmlViewer@2.1.0", p_gsr_lbl)),
            wrap("hxAXGsrBy", make_ctrl("Classic/TextInput@2.3.2", p_gsr_by)),
            wrap("hxAXGsrByNote", make_ctrl("HtmlViewer@2.1.0", p_gsr_note)),
            wrap("hxAXUp", make_ctrl("ModernAttachments@1.4.0", p_up)),
            wrap("hxAXUpCount", make_ctrl("HtmlViewer@2.1.0", p_up_count)),
        ],
    )

    p_ups_head = strip_pos(c["hxAXUpSHead"]["Properties"])
    p_ups_head["HtmlText"] = (
        f"=\"<div style='font-family:Segoe UI,sans-serif;color:{C_INK}'>"
        f"<div style='font-family:Consolas,monospace;font-size:10.5px;font-weight:700;letter-spacing:.1em;color:{C_COBALT}'>STATION 02</div>"
        f"<div style='font-family:Georgia,serif;font-size:20px;font-weight:700;margin-top:2px'>Activity Sheet &amp; Invoice</div>"
        f"<div style='font-size:12.5px;color:{C_MUTED};line-height:1.45;margin-top:4px'>Upload the digital PDF from the card system (SHEET-…), not a scan or photo. You can drop the ARI invoice PDF (INVOICE-…) here too.</div></div>\""
    )
    p_ups = strip_pos(c["hxAXUpS"]["Properties"])
    p_ups.update({"BorderColor": f'=ColorValue("{C_BORDER}")', "LayoutMinHeight": "=150"})

    station_sheet = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderStyle": "=BorderStyle.Dashed",
            "BorderThickness": "=1.5",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_SURFACE}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=20",
            "PaddingLeft": "=22",
            "PaddingRight": "=22",
            "PaddingTop": "=20",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXUpSHead", make_ctrl("HtmlViewer@2.1.0", p_ups_head)),
            wrap("hxAXUpS", make_ctrl("ModernAttachments@1.4.0", p_ups)),
            wrap("hxAXSheetInfo", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXSheetInfo"]["Properties"]))),
        ],
    )

    intake_stations = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": "=Color.Transparent",
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=22",
            "LayoutMinHeight": "=360",
            "LayoutMinWidth": "=0",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXDrop", station_receipts),
            wrap("hxAXDropS", station_sheet),
        ],
    )

    intake_view = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=16",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=If(tstOn, 104, 28)",
            "PaddingLeft": "=28",
            "PaddingRight": "=28",
            "PaddingTop": "=24",
            "Visible": f"={in_intake}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXIntakeStations", intake_stations),
            wrap("hxAXLast", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXLast"]["Properties"]))),
        ],
    )

    # =========================================================================
    # 6. MODE 3 — 3-COLUMN MONTHLY DOSSIER ARCHIVE WALL (hxAXMonthsView)
    # =========================================================================
    p_bills = strip_pos(c["hxAXBills"]["Properties"])
    p_bills.update({
        "FillPortions": "=1",
        "ShowScrollbar": "=true",
        "TemplatePadding": "=10",
        "TemplateSize": "=164",
        "Visible": "=!IsEmpty(colAriBills)",
        "WrapCount": "=3",
    })
    p_bills.pop("Height", None)

    p_bill_row = strip_pos(c["hxAXBillRow"]["Properties"])
    p_bill_row.update({
        "Height": "=148",
        "HtmlText": f"""=With({{sel: ThisItem.ID = varAriBill}},
"<div style='font-family:Segoe UI,sans-serif;height:146px;box-sizing:border-box;background:{C_SURFACE};border:1px solid " & If(sel, "{C_OBSIDIAN}", "{C_HAIRLINE}") & ";border-top:4px solid " & Switch(ThisItem.Status, "Paid", "{C_PINE}", "Section 34 signed", "{C_COBALT}", "Locked", "{C_BRASS}", "{C_OBSIDIAN}") & ";border-radius:8px;padding:16px 18px'>" &
"<div style='display:flex;justify-content:space-between;align-items:center'><span style='font-family:Consolas,monospace;font-size:10px;font-weight:700;letter-spacing:.08em;color:{C_MUTED}'>" & Upper(Coalesce(ThisItem.Unit, "")) & "</span>" &
"<span style='display:inline-block;padding:2px 8px;border-radius:3px;font-family:Consolas,monospace;font-size:10px;font-weight:700;" & Switch(ThisItem.Status, "Paid", "background:{C_PINE_BG};color:{C_PINE}'>✓ PAID", "Section 34 signed", "background:{C_COBALT_BG};color:{C_COBALT}'>S34 SIGNED", "Locked", "background:{C_AMBER_BG};color:{C_AMBER}'>PACK READY", "background:{C_STONE};color:{C_INK}'>OPEN") & "</span></div>" &
"<div style='font-family:Georgia,serif;font-size:20px;font-weight:700;color:{C_INK};margin-top:8px'>" & IfError(Text(DateValue(ThisItem.BillMonth & "-01"), "MMMM yyyy", "en-US"), ThisItem.BillMonth) & "</div>" &
"<div style='font-family:Consolas,monospace;font-size:13px;font-weight:700;color:{C_INK};margin-top:10px;font-variant-numeric:tabular-nums'>" & Text(Coalesce(ThisItem.GrossTotal, 0), "$#,##0.00", "en-US") & " <span style='font-weight:400;font-size:11.5px;color:{C_MUTED}'>· " & Coalesce(ThisItem.Lines, 0) & " lines</span></div>" &
"<div style='font-size:11.5px;color:{C_MUTED};margin-top:6px'>" & If(IsBlank(ThisItem.InvoiceNo), "No invoice yet", "Invoice " & ThisItem.InvoiceNo) & If(!IsBlank(ThisItem.DueDate), " · due " & ThisItem.DueDate, "") & "</div></div>")""",
    })

    p_bill_hit = strip_pos(c["hxAXBillHit"]["Properties"])
    p_bill_hit.update({
        "Height": "=148",
        "HoverFill": "=RGBA(18, 21, 28, 0.04)",
        "OnSelect": c["hxAXBillHit"]["Properties"]["OnSelect"].rstrip(" ;") + '; Set(varAriDeskMode, "ledger")',
        "PressedFill": "=RGBA(18, 21, 28, 0.08)",
        "RadiusBottomLeft": "=8",
        "RadiusBottomRight": "=8",
        "RadiusTopLeft": "=8",
        "RadiusTopRight": "=8",
    })

    months_empty = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": "=Color.Transparent",
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=12",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": "=IsEmpty(colAriBills)",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXMonthsEmptyTxt",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "Height": "=72",
                        "HtmlText": f"=\"<div style='text-align:center;font-family:Segoe UI,sans-serif'><div style='font-family:Georgia,serif;font-size:20px;font-weight:700;color:{C_INK}'>No monthly dossiers yet</div><div style='font-size:13px;color:{C_MUTED};margin-top:6px'>Drop your monthly ARI activity sheet PDF in Station 02 to create the first month folder.</div></div>\"",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=420",
                    },
                ),
            ),
            wrap(
                "hxAXMonthsGoUp",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_ink_btn(
                        {
                            "FillPortions": "=0",
                            "LayoutMinHeight": "=0",
                            "LayoutMinWidth": "=0",
                            "OnSelect": '=Set(varAriDeskMode, "intake")',
                            "PaddingBottom": "=0",
                            "PaddingTop": "=0",
                            "Size": "=10",
                            "Text": '="↑ Upload Activity Sheet"',
                            "Width": "=186",
                        },
                        height=38,
                        radius=6,
                    ),
                ),
            ),
        ],
    )

    months_view = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=14",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=24",
            "PaddingLeft": "=24",
            "PaddingRight": "=24",
            "PaddingTop": "=20",
            "Visible": f"={in_months}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXBills",
                make_ctrl(
                    "Gallery@2.15.0",
                    p_bills,
                    variant="Vertical",
                    children=[
                        wrap("hxAXBillRow", make_ctrl("HtmlViewer@2.1.0", p_bill_row)),
                        wrap("hxAXBillHit", make_ctrl("Classic/Button@2.2.0", p_bill_hit)),
                    ],
                ),
            ),
            wrap("hxAXMonthsEmpty", months_empty),
        ],
    )

    # =========================================================================
    # 7. FMC LOCKED PACK REVIEW (hxAXReview) & SIGNED DOSSIER (hxAXSigned)
    # =========================================================================
    p_pack_view = style_paper_btn(c["hxAXPackView"]["Properties"], height=32, radius=6)
    p_pack_view.update({
        "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
        "Color": f'=ColorValue("{C_BRASS}")',
        "Fill": f'=ColorValue("{C_OBSIDIAN_2}")',
        "HoverColor": "=Color.White",
        "HoverFill": f'=ColorValue("{C_OBSIDIAN_3}")',
        "Size": "=9.5",
        "Width": "=126",
    })
    p_pack_title = strip_pos(c["hxAXPackTitle"]["Properties"])
    p_pack_title["HtmlText"] = c["hxAXPackTitle"]["Properties"]["HtmlText"].replace("color:#1b2230", "color:#F8FAFC").replace("color:#4a5568", "color:#94A3B8")

    p_rail_row = strip_pos(c["hxAXRailRow"]["Properties"])
    p_rail_row["HtmlText"] = f"""=With({{k: Mid(ThisItem.Name, 6, 2), sel: ThisItem.ID = varAriPackDoc, ns: CountRows(Filter(colAriFiles, DocType = "ARI pack" && Mid(Name, 6, 2) = "00"))}},
"<div style='font-family:Consolas,monospace;height:106px;box-sizing:border-box;border-radius:6px;background:" & If(sel, "{C_OBSIDIAN_3}", "{C_OBSIDIAN_2}") & ";text-align:center;line-height:102px;font-size:12px;font-weight:700;color:" & If(sel, "{C_BRASS}", "#CBD5E1") & ";border:" & If(sel, "2px solid {C_BRASS}", "1px solid {C_OBSIDIAN_3}") & "'>" & If(k = "00", "SHEET" & If(ns > 1, " " & Last(Split(Substitute(ThisItem.Name, ".pdf", ""), "-")).Value, ""), "(" & IfError(Text(Value(k)), k) & ")") & "</div>")"""

    pack_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_OBSIDIAN_3}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_LIGHTTABLE}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=360",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXPackHead",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "DropShadow": "=DropShadow.None",
                        "Fill": f'=ColorValue("{C_OBSIDIAN}")',
                        "FillPortions": "=0",
                        "Height": "=54",
                        "LayoutAlignItems": "=LayoutAlignItems.Center",
                        "LayoutDirection": "=LayoutDirection.Horizontal",
                        "LayoutGap": "=12",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingLeft": "=16",
                        "PaddingRight": "=16",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap("hxAXPackTitle", make_ctrl("HtmlViewer@2.1.0", p_pack_title)),
                        wrap("hxAXPackView", make_ctrl("Classic/Button@2.2.0", p_pack_view)),
                    ],
                ),
            ),
            wrap("hxAXPackRule", make_ctrl("Rectangle@2.3.0", {"Fill": f'=ColorValue("{C_OBSIDIAN_3}")', "FillPortions": "=0", "Height": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"})),
            wrap(
                "hxAXPackBody",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "DropShadow": "=DropShadow.None",
                        "Fill": "=Color.Transparent",
                        "FillPortions": "=1",
                        "LayoutAlignItems": "=LayoutAlignItems.Stretch",
                        "LayoutDirection": "=LayoutDirection.Horizontal",
                        "LayoutGap": "=12",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=12",
                        "PaddingLeft": "=14",
                        "PaddingRight": "=14",
                        "PaddingTop": "=12",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxAXRail",
                            make_ctrl(
                                "Gallery@2.15.0",
                                {**strip_pos(c["hxAXRail"]["Properties"]), "Width": "=88"},
                                variant="Vertical",
                                children=[
                                    wrap("hxAXRailRow", make_ctrl("HtmlViewer@2.1.0", p_rail_row)),
                                    wrap("hxAXRailHit", make_ctrl("Classic/Button@2.2.0", c["hxAXRailHit"]["Properties"])),
                                ],
                            ),
                        ),
                        wrap(
                            "hxAXPackBox",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                {
                                    "DropShadow": "=DropShadow.None",
                                    "Fill": f'=ColorValue("{C_OBSIDIAN_2}")',
                                    "FillPortions": "=1",
                                    "LayoutMinHeight": "=0",
                                    "LayoutMinWidth": "=0",
                                    "RadiusBottomLeft": "=8",
                                    "RadiusBottomRight": "=8",
                                    "RadiusTopLeft": "=8",
                                    "RadiusTopRight": "=8",
                                },
                                variant="ManualLayout",
                                children=[
                                    wrap(
                                        "hxAXPackWait",
                                        make_ctrl(
                                            "HtmlViewer@2.1.0",
                                            {
                                                **c["hxAXPackWait"]["Properties"],
                                                "HtmlText": c["hxAXPackWait"]["Properties"]["HtmlText"].replace("color:#4a5568", "color:#CBD5E1"),
                                            },
                                        ),
                                    )
                                ],
                            ),
                        ),
                    ],
                ),
            ),
        ],
    )

    fc_children = [
        wrap(name, make_ctrl("Classic/TextInput@2.3.2", style_editorial_input(c[name]["Properties"], height=36, radius=6)))
        for name in ["hxAXFcCC", "hxAXFcFC", "hxAXFcFund", "hxAXFcGL", "hxAXFcIO", "hxAXFcComm", "hxAXFcLn"]
    ]

    review_view = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=18",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=18",
            "PaddingLeft": "=20",
            "PaddingRight": "=20",
            "PaddingTop": "=18",
            "Visible": f"={is_fmc_locked}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXPackCard", pack_card),
            wrap(
                "hxAXRevRight",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "DropShadow": "=DropShadow.None",
                        "Fill": "=Color.Transparent",
                        "FillPortions": "=0",
                        "LayoutAlignItems": "=LayoutAlignItems.Stretch",
                        "LayoutDirection": "=LayoutDirection.Vertical",
                        "LayoutGap": "=14",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "LayoutOverflowY": "=LayoutOverflow.Scroll",
                        "Width": "=392",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxAXCheckCard",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                {
                                    **strip_pos(c["hxAXCheckCard"]["Properties"]),
                                    "BorderColor": f'=ColorValue("{C_HAIRLINE}")',
                                    "Fill": f'=ColorValue("{C_SURFACE}")',
                                    "RadiusBottomLeft": "=10",
                                    "RadiusBottomRight": "=10",
                                    "RadiusTopLeft": "=10",
                                    "RadiusTopRight": "=10",
                                },
                                variant="AutoLayout",
                                children=[wrap("hxAXCheck", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXCheck"]["Properties"])))],
                            ),
                        ),
                        wrap(
                            "hxAXS34Card",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                {
                                    **strip_pos(c["hxAXS34Card"]["Properties"]),
                                    "BorderColor": f'=ColorValue("{C_HAIRLINE}")',
                                    "Fill": f'=ColorValue("{C_SURFACE}")',
                                    "Height": "=500",
                                    "RadiusBottomLeft": "=10",
                                    "RadiusBottomRight": "=10",
                                    "RadiusTopLeft": "=10",
                                    "RadiusTopRight": "=10",
                                },
                                variant="AutoLayout",
                                children=[
                                    wrap("hxAXS34Title", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXS34Title"]["Properties"]))),
                                    wrap("hxAXFcLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXFcLbl"]["Properties"]))),
                                    wrap("hxAXFcWrap", make_ctrl("GroupContainer@1.5.0", {**strip_pos(c["hxAXFcWrap"]["Properties"]), "Height": "=168"}, variant="AutoLayout", children=fc_children)),
                                    wrap("hxAXVdLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXVdLbl"]["Properties"]))),
                                    wrap(
                                        "hxAXVdWrap",
                                        make_ctrl(
                                            "GroupContainer@1.5.0",
                                            {**strip_pos(c["hxAXVdWrap"]["Properties"]), "Height": "=36"},
                                            variant="AutoLayout",
                                            children=[
                                                wrap("hxAXVendor", make_ctrl("Classic/TextInput@2.3.2", style_editorial_input(c["hxAXVendor"]["Properties"], height=36, radius=6))),
                                                wrap("hxAXDoa", make_ctrl("Classic/TextInput@2.3.2", style_editorial_input(c["hxAXDoa"]["Properties"], height=36, radius=6))),
                                            ],
                                        ),
                                    ),
                                    wrap("hxAXS34Note", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXS34Note"]["Properties"]))),
                                    wrap("hxAXS34", make_ctrl("Classic/Button@2.2.0", style_ink_btn(c["hxAXS34"]["Properties"], height=44, radius=6))),
                                    wrap("hxAXUnlock", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXUnlock"]["Properties"], height=38, radius=6))),
                                ],
                            ),
                        ),
                    ],
                ),
            ),
        ],
    )

    signed_view = make_ctrl(
        "GroupContainer@1.5.0",
        {
            **strip_pos(c["hxAXSigned"]["Properties"]),
            "Fill": f'=ColorValue("{C_STONE}")',
            "FillPortions": "=1",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAXSignCard",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        **strip_pos(c["hxAXSignCard"]["Properties"]),
                        "BorderColor": f'=ColorValue("{C_BORDER}")',
                        "DropShadow": "=DropShadow.Regular",
                        "Fill": f'=ColorValue("{C_SURFACE}")',
                        "RadiusBottomLeft": "=10",
                        "RadiusBottomRight": "=10",
                        "RadiusTopLeft": "=10",
                        "RadiusTopRight": "=10",
                        "Width": "=Min(660, Parent.Width - 56)",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap("hxAXSignHead", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXSignHead"]["Properties"]))),
                        wrap(
                            "hxAXSignLinks",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                strip_pos(c["hxAXSignLinks"]["Properties"]),
                                variant="AutoLayout",
                                children=[
                                    wrap("hxAXSignPack", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXSignPack"]["Properties"], height=40, radius=6))),
                                    wrap("hxAXSignInv", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXSignInv"]["Properties"], height=40, radius=6))),
                                ],
                            ),
                        ),
                        wrap("hxAXSignDocsLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXSignDocsLbl"]["Properties"]))),
                        wrap(
                            "hxAXSignDocs",
                            make_ctrl(
                                "Gallery@2.15.0",
                                strip_pos(c["hxAXSignDocs"]["Properties"]),
                                variant="Vertical",
                                children=[wrap("hxAXSignDoc", make_ctrl("Classic/Button@2.2.0", style_paper_btn(c["hxAXSignDoc"]["Properties"], height=40, radius=6)))],
                            ),
                        ),
                        wrap("hxAXSignRule", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXSignRule"]["Properties"]))),
                        wrap("hxAXPaidLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXPaidLbl"]["Properties"]))),
                        wrap(
                            "hxAXPaidRow",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                strip_pos(c["hxAXPaidRow"]["Properties"]),
                                variant="AutoLayout",
                                children=[
                                    wrap("hxAXPaidDoc", make_ctrl("Classic/TextInput@2.3.2", style_editorial_input(c["hxAXPaidDoc"]["Properties"], height=42, radius=6))),
                                    wrap("hxAXPaid", make_ctrl("Classic/Button@2.2.0", style_ink_btn(c["hxAXPaid"]["Properties"], height=42, radius=6))),
                                ],
                            ),
                        ),
                        wrap("hxAXPaidNote", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXPaidNote"]["Properties"]))),
                    ],
                ),
            ),
        ],
    )

    # =========================================================================
    # 8. STAGE & ROOT SHELL
    # =========================================================================
    stage = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXTop", top_masthead),
            wrap("hxAXTopRule", top_rule),
            wrap("hxAXStatus", make_ctrl("HtmlViewer@2.1.0", p_status)),
            wrap("hxAXSubRibbon", sub_ribbon),
            wrap("hxAXSubRule", sub_rule),
            wrap("hxAXMid", mid_audit_desk),
            wrap("hxAXIntakeView", intake_view),
            wrap("hxAXMonthsView", months_view),
            wrap("hxAXReview", review_view),
            wrap("hxAXSigned", signed_view),
        ],
    )

    root_container = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_PAPER}")',
            "Height": "=Parent.Height",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "Width": "=Parent.Width",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAXRailNav", rail_nav),
            wrap("hxAXRailAccent", rail_accent),
            wrap("hxAXStage", stage),
        ],
    )

    # =========================================================================
    # 9. SCREEN-LEVEL OVERLAYS & HIDDEN ENGINE CONTROLS (Strictly Back-to-Front!)
    # =========================================================================
    p_pack_pdf = dict(c["hxAXPackPdf"]["Properties"])
    p_pack_pdf.update({
        "Height": "=Max(200, Parent.Height - 182 - If(IsBlank(varAriBusy), 0, 36))",
        "Width": "=Max(200, Parent.Width - 650)",
        "X": "=205",
        "Y": "=151 + If(IsBlank(varAriBusy), 0, 36)",
    })

    p_tst_bar = dict(c["hxAXTstBar"]["Properties"])
    p_tst_bar.update({
        "X": "=82",
        "Y": "=Parent.Height - Self.Height - 12",
    })
    tst_bar = make_ctrl(
        "GroupContainer@1.5.0",
        p_tst_bar,
        variant="AutoLayout",
        children=[
            wrap("hxAXTstInfo", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXTstInfo"]["Properties"]))),
            wrap(
                "hxAXTstBtns",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    strip_pos(c["hxAXTstBtns"]["Properties"]),
                    variant="AutoLayout",
                    children=[
                        wrap("hxAXTstChange", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAXTstChange"]["Properties"]))),
                        wrap("hxAXTstFb", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAXTstFb"]["Properties"]))),
                    ],
                ),
            ),
        ],
    )

    p_menu = dict(c["hxAXMenu"]["Properties"])
    p_menu.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "Fill": f'=ColorValue("{C_SURFACE}")',
        "X": "=Parent.Width - 22 - Self.Width",
        "Y": "=58",
    })
    menu_popup = make_ctrl(
        "GroupContainer@1.5.0",
        p_menu,
        variant="AutoLayout",
        children=[
            wrap("hxAXRemind", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAXRemind"]["Properties"]))),
            wrap("hxAXMenuLine", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAXMenuLine"]["Properties"]))),
            wrap("hxAXDelete", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAXDelete"]["Properties"]))),
        ],
    )

    p_pg_card = dict(c["hxAXPgCard"]["Properties"])
    p_pg_card.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "Fill": f'=ColorValue("{C_SURFACE}")',
        "RadiusBottomLeft": "=10",
        "RadiusBottomRight": "=10",
        "RadiusTopLeft": "=10",
        "RadiusTopRight": "=10",
        "Width": "=Min(600, Parent.Width - 40)",
    })
    pg_card = make_ctrl(
        "GroupContainer@1.5.0",
        p_pg_card,
        variant="AutoLayout",
        children=[
            wrap("hxAXPgBody", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAXPgBody"]["Properties"]))),
            wrap("hxAXPgDone", make_ctrl("Classic/Button@2.2.0", style_ink_btn(c["hxAXPgDone"]["Properties"], height=38, radius=6))),
        ],
    )

    p_prev_close = style_paper_btn(c["hxAXPrevClose"]["Properties"], height=36, radius=6)
    p_prev_close["X"] = c["hxAXPrevClose"]["Properties"]["X"]
    p_prev_close["Y"] = c["hxAXPrevClose"]["Properties"]["Y"]

    screen_children = [
        wrap("hxAXRoot", root_container),
        wrap("hxAXReload", make_ctrl("Classic/Button@2.2.0", c["hxAXReload"]["Properties"])),
        wrap("hxAXMatch", make_ctrl("Classic/Button@2.2.0", c["hxAXMatch"]["Properties"])),
        wrap("hxAXRenum", make_ctrl("Classic/Button@2.2.0", c["hxAXRenum"]["Properties"])),
        wrap("hxAXMake", make_ctrl("Classic/Button@2.2.0", c["hxAXMake"]["Properties"])),
        wrap("hxAXTimer", make_ctrl("Timer@2.1.0", c["hxAXTimer"]["Properties"])),
        wrap("hxAXPoll", make_ctrl("Timer@2.1.0", c["hxAXPoll"]["Properties"])),
        wrap("hxAXDot", make_ctrl("Image@2.2.3", c["hxAXDot"]["Properties"])),
        wrap("hxAXFixImg", make_ctrl("Image@2.2.3", c["hxAXFixImg"]["Properties"])),
        wrap("hxAXFixGo", make_ctrl("Classic/Button@2.2.0", c["hxAXFixGo"]["Properties"])),
        wrap("hxAXPackPdf", make_ctrl("PDFViewer@2.5.0", p_pack_pdf)),
        wrap("hxAXTstBar", tst_bar),
        wrap("hxAXMenuScrim", make_ctrl("Classic/Button@2.2.0", c["hxAXMenuScrim"]["Properties"])),
        wrap("hxAXMenu", menu_popup),
        wrap("hxAXPgScrim", make_ctrl("Rectangle@2.3.0", c["hxAXPgScrim"]["Properties"])),
        wrap("hxAXPgCard", pg_card),
        wrap("hxAXPrevBack", make_ctrl("Rectangle@2.3.0", c["hxAXPrevBack"]["Properties"])),
        wrap("hxAXPdf", make_ctrl("PDFViewer@2.5.0", c["hxAXPdf"]["Properties"])),
        wrap("hxAXImg", make_ctrl("Image@2.2.3", c["hxAXImg"]["Properties"])),
        wrap("hxAXPrevClose", make_ctrl("Classic/Button@2.2.0", p_prev_close)),
    ]

    return {
        "Screens": {
            "scrAriTest": {
                "Properties": {
                    "Fill": f'=ColorValue("{C_PAPER}")',
                    "OnVisible": new_on_visible,
                },
                "Children": screen_children,
            }
        }
    }


def yaml_scalar(val: str) -> str:
    val = val.replace("\r\n", "\n")
    needs_quote = (
        val == ""
        or val[0] in ("'", '"', "{", "}", "[", "]", "#", "&", "*", "!", "|", ">", "%", "@", "`", "-", "?")
        or val.strip() != val
    )
    if needs_quote:
        escaped = val.replace("\\", "\\\\").replace('"', '\\"')
        return f'"{escaped}"'
    return val


def dump_pa_yaml(obj: dict, indent: int = 0) -> list[str]:
    lines = []
    pad = " " * indent
    for key, val in obj.items():
        if isinstance(val, dict):
            lines.append(f"{pad}{key}:")
            lines.extend(dump_pa_yaml(val, indent + 2))
        elif isinstance(val, list):
            lines.append(f"{pad}{key}:")
            for item in val:
                assert isinstance(item, dict) and len(item) == 1
                cname, cbody = next(iter(item.items()))
                lines.append(f"{pad}  - {cname}:")
                lines.extend(dump_pa_yaml(cbody, indent + 6))
        else:
            s = str(val).replace("\r\n", "\n")
            if "\n" in s or " #" in s or "\t#" in s or ": " in s or s.endswith(":"):
                lines.append(f"{pad}{key}: |-")
                for subline in s.split("\n"):
                    lines.append("" if subline == "" else f"{pad}  {subline}")
            else:
                lines.append(f"{pad}{key}: {yaml_scalar(s)}")
    return lines


def main():
    orig = load_original_screen()
    redesigned = build_radical_screen(orig)
    yaml_text = "\n".join(dump_pa_yaml(redesigned)) + "\n"
    OUT_YAML.parent.mkdir(parents=True, exist_ok=True)
    OUT_YAML.write_text(yaml_text, encoding="utf-8")
    OUT_JSON.write_text(json.dumps(redesigned, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {OUT_YAML} ({len(yaml_text)} bytes, {len(yaml_text.splitlines())} lines)")


if __name__ == "__main__":
    main()

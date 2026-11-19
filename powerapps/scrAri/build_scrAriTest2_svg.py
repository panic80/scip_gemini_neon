#!/usr/bin/env python3
"""
Builds the upgraded `scrAriTest2` ("Quiet Daylight Workbench — Side-by-Side Scrollable
Preview + Live Inspector") grounded in Design Atlas, keeping `scrAri`, `scrAri_1`,
`scrAriB`, and `scrAriTest` completely intact.

Key UX & UI upgrades:
1. NON-BLOCKING DOCKED DOCUMENT VIEWER (`hxAYDocCard` + `hxAYPdf` + `hxAYDocImgScroll`):
   - Clicking "View full page" NEVER covers the right-hand side panel or top bar!
   - Instead, the left card slot (830px wide on 1366x768) smoothly swaps from the
     receipt list to a full-height scrollable & zoomable Document Stage, while the
     480px right side panel stays 100% anchored, focused, and editable at zero reflow.
   - PDFs (`PDFViewer@2.5.0`) scroll across all pages with native zoom/page controls.
   - Images (`.jpg`/`.png`/crops) sit inside a native `LayoutOverflow.Scroll` container
     with `- / 140% / + / Fit` zoom controls so tall thermal receipts zoom to full
     column width and scroll top-to-bottom right beside the form.
2. LIVE QUEUE & LINE STEPPER (`‹` · `2 / 4` · `›`) WITH AUTO-FOLLOW PREVIEW:
   - Step directly to the previous/next receipt or activity line from the side-panel
     header without returning to the list; if the left Document Stage is open, it
     automatically follows to the new receipt's PDF/image.
3. PROGRESSIVE DISCLOSURE & ZERO SCROLL CLUTTER ON THE FORM:
   - When the full document is open on the left, duplicate small thumbnails collapse in
     the right panel so all 6 inputs + `Save details` sit comfortably at eye level.
   - Raw OCR text (`hxAYFixRawTgl`) is collapsed by default behind a clean toggle link.
4. PURE FUNCTIONAL SANS-SERIF TYPOGRAPHY (`Segoe UI` + `tabular-nums`, zero ornate/serif
   fonts) and 9 crisp native vector SVGs (`Image@2.2.3` + `EncodeUrl`).
"""

import json
import re
import subprocess
from pathlib import Path

ORIG_YAML_LOG = Path(
    "/Users/mattermost/.gemini/antigravity/brain/3264708c-a69c-4f6c-a008-89caf8771e94/.system_generated/steps/175/output.txt"
)
OUT_YAML = Path(
    "/Users/mattermost/.gemini/antigravity/brain/3264708c-a69c-4f6c-a008-89caf8771e94/scratch/scrAriTest2_svg.pa.yaml"
)
OUT_JSON = Path(
    "/Users/mattermost/.gemini/antigravity/brain/3264708c-a69c-4f6c-a008-89caf8771e94/scratch/scrAriTest2_svg_expected.json"
)

# Quiet Daylight Palette (100% crisp functional sans-serif, zero ornate fonts)
C_BG = "#F4F7FA"          # Soft daylight mist canvas
C_CARD = "#FFFFFF"        # Crisp white floating cards & top bar
C_WELL = "#F8FAFC"        # Subtle header strip & recessed surface
C_DOC_BG = "#EEF2F6"      # Calm neutral backdrop behind scrolled documents
C_TRACK = "#F1F5F9"       # Segmented control track & subtle dividers
C_BORDER = "#E2E8F0"      # Hairline card & bar borders
C_INPUT_BDR = "#CBD5E1"   # Control & input borders
C_INK = "#0F172A"         # Deep slate primary ink
C_MUTED = "#475569"       # Secondary readable text
C_SUBTLE = "#64748B"      # Quiet captions & column headers
C_FAINT = "#94A3B8"       # Disabled ink
C_TEAL = "#0F766E"        # Primary calm teal accent
C_TEAL_DARK = "#115E59"   # Primary hover
C_TEAL_SOFT = "#F0FDFA"   # Active row & split-preview button surface
C_TEAL_BDR = "#99F6E4"    # Subtle teal border
C_BLUE = "#2563EB"        # Check / verify
C_BLUE_SOFT = "#EFF6FF"
C_GREEN = "#059669"       # Matched / ready / paid
C_GREEN_SOFT = "#ECFDF5"
C_AMBER = "#D97706"       # Missing / needs details
C_AMBER_SOFT = "#FFFBEB"
C_RED = "#DC2626"         # Failed / destructive
C_RED_SOFT = "#FEF2F2"


def svg_img_formula(svg_markup: str) -> str:
    """Wrap static SVG XML (single-quoted attributes) as a Power Fx Image formula."""
    clean = " ".join(svg_markup.strip().split())
    assert '"' not in clean, "Use single quotes inside static SVG markup!"
    return f'="data:image/svg+xml;utf8," & EncodeUrl("{clean}")'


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
            mapping[name] = "hxAYDesign"
        elif name == "hxARLeft_4":
            mapping[name] = "hxAYLegacyLeft"
        elif name == "hxARLeft_5":
            mapping[name] = "hxAYDrawLeft"
        elif name.startswith("hxAR") and name.endswith("_2"):
            mapping[name] = "hxAY" + name[4:-2]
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


def style_primary_btn(props: dict, height: int = 38, radius: int = 8) -> dict:
    p = strip_pos(props)
    p.update({
        "BorderColor": f'=ColorValue("{C_TEAL}")',
        "BorderThickness": "=1",
        "Color": "=Color.White",
        "DisabledBorderColor": f'=ColorValue("{C_BORDER}")',
        "DisabledColor": f'=ColorValue("{C_FAINT}")',
        "DisabledFill": f'=ColorValue("{C_TRACK}")',
        "Fill": f'=ColorValue("{C_TEAL}")',
        "FocusedBorderColor": f'=ColorValue("{C_INK}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": "=FontWeight.Semibold",
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_TEAL_DARK}")',
        "HoverColor": "=Color.White",
        "HoverFill": f'=ColorValue("{C_TEAL_DARK}")',
        "PressedColor": "=Color.White",
        "PressedFill": '=ColorValue("#134E4A")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    return p


def style_soft_btn(props: dict, height: int = 34, radius: int = 8) -> dict:
    p = strip_pos(props)
    p.update({
        "BorderColor": f'=ColorValue("{C_INPUT_BDR}")',
        "BorderThickness": "=1",
        "Color": f'=ColorValue("{C_INK}")',
        "DisabledBorderColor": f'=ColorValue("{C_BORDER}")',
        "DisabledColor": f'=ColorValue("{C_FAINT}")',
        "DisabledFill": f'=ColorValue("{C_WELL}")',
        "Fill": f'=ColorValue("{C_CARD}")',
        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": "=FontWeight.Normal",
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_SUBTLE}")',
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=ColorValue("{C_WELL}")',
        "PressedColor": f'=ColorValue("{C_INK}")',
        "PressedFill": f'=ColorValue("{C_TRACK}")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    return p


def style_clean_input(props: dict, height: int = 34, radius: int = 8) -> dict:
    p = strip_pos(props)
    if p.get("BorderColor") in ('=ColorValue("#c3ccd9")', '=ColorValue("#CBD5E1")', None):
        p["BorderColor"] = f'=ColorValue("{C_INPUT_BDR}")'
    p.update({
        "BorderThickness": "=1",
        "Color": f'=ColorValue("{C_INK}")',
        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_SUBTLE}")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    if p.get("Fill") == '=ColorValue("#FFFFFF")':
        p["Fill"] = f'=ColorValue("{C_CARD}")'
    return p


def make_seg_btn(label: str, active_cond: str, on_select: str, width: int = 92) -> dict:
    return make_ctrl(
        "Classic/Button@2.2.0",
        {
            "BorderColor": f'=If({active_cond}, ColorValue("{C_BORDER}"), RGBA(0,0,0,0))',
            "BorderThickness": "=1",
            "Color": f'=If({active_cond}, ColorValue("{C_INK}"), ColorValue("{C_MUTED}"))',
            "Fill": f'=If({active_cond}, ColorValue("{C_CARD}"), RGBA(0,0,0,0))',
            "FillPortions": "=0",
            "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
            "FocusedBorderThickness": "=2",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": f'=If({active_cond}, FontWeight.Semibold, FontWeight.Normal)',
            "Height": "=30",
            "HoverBorderColor": f'=If({active_cond}, ColorValue("{C_BORDER}"), RGBA(0,0,0,0))',
            "HoverColor": f'=ColorValue("{C_INK}")',
            "HoverFill": f'=If({active_cond}, ColorValue("{C_CARD}"), ColorValue("#E2E8F0"))',
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "OnSelect": on_select,
            "PaddingBottom": "=0",
            "PaddingLeft": "=10",
            "PaddingRight": "=10",
            "PaddingTop": "=0",
            "PressedColor": f'=ColorValue("{C_INK}")',
            "PressedFill": f'=ColorValue("{C_CARD}")',
            "RadiusBottomLeft": "=7",
            "RadiusBottomRight": "=7",
            "RadiusTopLeft": "=7",
            "RadiusTopRight": "=7",
            "Size": "=9.5",
            "Text": label,
            "Width": f"={width}",
        },
    )


def make_filter_chip(label_formula: str, key: str) -> dict:
    return make_ctrl(
        "Classic/Button@2.2.0",
        {
            "BorderColor": f'=If(Coalesce(varAriSimpleFlt, "all") = "{key}", ColorValue("{C_TEAL}"), ColorValue("{C_BORDER}"))',
            "BorderThickness": "=1",
            "Color": f'=If(Coalesce(varAriSimpleFlt, "all") = "{key}", ColorValue("{C_TEAL}"), ColorValue("{C_MUTED}"))',
            "Fill": f'=If(Coalesce(varAriSimpleFlt, "all") = "{key}", ColorValue("{C_TEAL_SOFT}"), ColorValue("{C_CARD}"))',
            "FillPortions": "=0",
            "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
            "FocusedBorderThickness": "=2",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": f'=If(Coalesce(varAriSimpleFlt, "all") = "{key}", FontWeight.Semibold, FontWeight.Normal)',
            "Height": "=28",
            "HoverBorderColor": f'=ColorValue("{C_TEAL}")',
            "HoverColor": f'=ColorValue("{C_TEAL}")',
            "HoverFill": f'=ColorValue("{C_TEAL_SOFT}")',
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "OnSelect": f'=Set(varAriSimpleFlt, "{key}")',
            "PaddingBottom": "=0",
            "PaddingLeft": "=10",
            "PaddingRight": "=10",
            "PaddingTop": "=0",
            "PressedColor": f'=ColorValue("{C_TEAL}")',
            "PressedFill": f'=ColorValue("{C_TEAL_SOFT}")',
            "RadiusBottomLeft": "=14",
            "RadiusBottomRight": "=14",
            "RadiusTopLeft": "=14",
            "RadiusTopRight": "=14",
            "Size": "=9",
            "Text": label_formula,
            "Width": "=Max(58, Len(Self.Text) * 6.5 + 22)",
        },
    )


def build_svg_workbench_screen(orig: dict) -> dict:
    mapping = build_rename_map(orig["Children"])
    c = index_controls(orig, mapping)

    orig_on_visible = rename_refs(orig["Properties"]["OnVisible"], mapping)
    new_on_visible = (
        orig_on_visible.rstrip(" ;")
        + '; Set(varAriSimpleMode, "ledger"); Set(varAriSimpleFlt, "all"); '
        'Set(varAriZoom, 1.4); Set(varAriFixRawOn, false); Set(varAriWidePack, false)'
    )

    is_fmc_locked = '((varAriView = "fmc" && fcrIsFMC) && varAriDetail && LookUp(colAriBills, ID = varAriBill).Status = "Locked")'
    is_fmc_signed = '((varAriView = "fmc" && fcrIsFMC) && varAriDetail && LookUp(colAriBills, ID = varAriBill).Status in ["Section 34 signed", "Paid"])'
    is_fmc_detail = '((varAriView = "fmc" && fcrIsFMC) && varAriDetail && LookUp(colAriBills, ID = varAriBill).Status in ["Locked", "Section 34 signed", "Paid"])'
    has_unassigned = '!IsEmpty(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"])))'
    has_ledger_content = f"(!IsBlank(varAriBill) || {has_unassigned})"

    has_filtered_rows = (
        'Switch(Coalesce(varAriSimpleFlt, "all"), '
        '"action", (!IsBlank(varAriBill) && CountRows(Filter(colAriLines, Status = "Check" || !(ReceiptId > 0))) > 0) || '
        'CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]) && (Status = "Failed" || Status = "Rejected" || IsBlank(RTotal) || IsBlank(RDate) || "several" in Split(Coalesce(RMissing, ""), ",").Value))) > 0, '
        '"ready", (!IsBlank(varAriBill) && CountRows(Filter(colAriLines, Status in ["Matched", "Declaration"])) > 0) || '
        'CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped", "Failed", "Rejected"]) && !(Kind in ["Sheet", "Invoice"]) && !IsBlank(RTotal) && !IsBlank(RDate) && !("several" in Split(Coalesce(RMissing, ""), ",").Value))) > 0, '
        f'(!IsBlank(varAriBill) && !IsEmpty(colAriLines)) || {has_unassigned})'
    )

    in_ledger = f'(Coalesce(varAriSimpleMode, "ledger") = "ledger" && !{is_fmc_detail})'
    in_intake = f'(Coalesce(varAriSimpleMode, "ledger") = "intake" && !{is_fmc_detail})'
    in_months = f'(Coalesce(varAriSimpleMode, "ledger") = "months" && !{is_fmc_detail})'
    has_fix = '(!IsBlank(varAriFix) && !IsBlank(LookUp(colAriRec, ID = varAriFix).ID))'
    has_line = f'(!IsBlank(varAriLine) && !IsBlank(LookUp(colAriLines, ID = varAriLine).ID) && !{has_fix})'
    in_docked_prev = f'({in_ledger} && !IsBlank(varAriPrev))'
    in_modal_prev = f'(!{in_ledger} && !IsBlank(varAriPrev))'

    # =========================================================================
    # 1. SINGLE 56px PURE-WHITE TOP BAR
    # =========================================================================
    p_back = style_soft_btn(c["hxAYBack"]["Properties"], height=32, radius=8)
    p_back.update({
        "FillPortions": "=0",
        "OnSelect": f'=Set(varAriPrev, Blank()); If({is_fmc_detail}, Set(varAriDetail, false); Set(varAriLine, Blank()); Set(varAriSimpleMode, "months"), Navigate(scrOverview, ScreenTransition.None))',
        "PaddingLeft": "=8",
        "PaddingRight": "=8",
        "Size": "=9.5",
        "Text": f'=If({is_fmc_detail}, "← Months", "← Back")',
        "Tooltip": f'=If({is_fmc_detail}, "Return to months archive", "Return to G4xG8 Overview")',
        "Width": "=78",
    })

    # SVG #1: Bespoke 28x28 Fuel Receipt Brand Mark
    logo_svg = make_ctrl(
        "Image@2.2.3",
        {
            "FillPortions": "=0",
            "Height": "=28",
            "Image": svg_img_formula(
                f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' width='28' height='28'>"
                f"<rect x='1' y='1' width='26' height='26' rx='7' fill='{C_TEAL_SOFT}' stroke='{C_TEAL_BDR}' stroke-width='1.2'/>"
                f"<path d='M8.5 7.5h8.5a1.5 1.5 0 0 1 1.5 1.5v11.5l-2.2-1.4-2.1 1.4-2.1-1.4-2.1 1.4-1.5-1V9a1.5 1.5 0 0 1 1.5-1.5z' fill='none' stroke='{C_TEAL}' stroke-width='1.6' stroke-linejoin='round'/>"
                f"<path d='M11 11.5h5M11 14.5h3.5' stroke='{C_TEAL}' stroke-width='1.5' stroke-linecap='round'/>"
                f"<circle cx='20' cy='18.5' r='3.6' fill='{C_TEAL}'/>"
                f"<path d='M18.6 18.5l1 1 2-2' fill='none' stroke='#FFFFFF' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/>"
                f"</svg>"
            ),
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=28",
        },
    )

    brand_title = make_ctrl(
        "HtmlViewer@2.1.0",
        {
            "FillPortions": "=0",
            "Height": "=38",
            "HtmlText": (
                f"=\"<div style='font-family:Segoe UI,sans-serif;overflow:hidden;height:36px;display:flex;flex-direction:column;justify-content:center'>"
                f"<div style='font-size:14px;font-weight:700;color:{C_INK};line-height:1.15'>Fuel Receipts</div>"
                f"<div style='font-size:10.5px;color:{C_MUTED};line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>\" & "
                f"Substitute(Substitute(fcrMeName, \"&\", \"&amp;\"), \"<\", \"&lt;\") & \"</div></div>\""
            ),
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=0",
            "PaddingLeft": "=0",
            "PaddingRight": "=0",
            "PaddingTop": "=0",
            "Width": "=152",
        },
    )

    seg_desk = make_seg_btn(
        label='="Desk"',
        active_cond=f'(Coalesce(varAriSimpleMode, "ledger") = "ledger" && !{is_fmc_detail})',
        on_select='=Set(varAriDetail, false); Set(varAriSimpleMode, "ledger"); Set(varAriMenu, Blank())',
        width=76,
    )
    seg_upload = make_seg_btn(
        label='="Upload"',
        active_cond=f'(Coalesce(varAriSimpleMode, "ledger") = "intake" && !{is_fmc_detail})',
        on_select='=Set(varAriPrev, Blank()); Set(varAriDetail, false); Set(varAriSimpleMode, "intake"); Set(varAriMenu, Blank())',
        width=84,
    )
    seg_months = make_seg_btn(
        label='="Months" & If(CountRows(colAriBills) > 0, " (" & CountRows(colAriBills) & ")", "")',
        active_cond=f'(Coalesce(varAriSimpleMode, "ledger") = "months" || {is_fmc_detail})',
        on_select='=Set(varAriPrev, Blank()); Set(varAriDetail, false); Set(varAriSimpleMode, "months"); Set(varAriMenu, Blank())',
        width=98,
    )

    seg_track = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_TRACK}")',
            "FillPortions": "=0",
            "Height": "=36",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=2",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=2",
            "PaddingLeft": "=3",
            "PaddingRight": "=3",
            "PaddingTop": "=2",
            "RadiusBottomLeft": "=9",
            "RadiusBottomRight": "=9",
            "RadiusTopLeft": "=9",
            "RadiusTopRight": "=9",
            "Width": "=270",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYNavDesk", seg_desk),
            wrap("hxAYNavUpload", seg_upload),
            wrap("hxAYNavMonths", seg_months),
        ],
    )

    top_spacer_l = make_ctrl("Label@2.5.1", {"FillPortions": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Text": '=""'})
    top_spacer_r = make_ctrl("Label@2.5.1", {"FillPortions": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Text": '=""'})

    p_unit = strip_pos(c["hxAYUnit"]["Properties"])
    p_unit["OnChange"] = (
        p_unit["OnChange"].rstrip(" ;")
        + '; Set(varAriFix, Blank()); Set(varAriPrev, Blank()); Set(varAriSimpleFlt, "all")'
    )
    p_unit.update({
        "BorderColor": f'=ColorValue("{C_INPUT_BDR}")',
        "ChevronBackground": f'=ColorValue("{C_WELL}")',
        "ChevronDisabledBackground": f'=ColorValue("{C_WELL}")',
        "ChevronDisabledFill": f'=ColorValue("{C_FAINT}")',
        "ChevronFill": f'=ColorValue("{C_MUTED}")',
        "ChevronHoverBackground": f'=ColorValue("{C_TRACK}")',
        "ChevronHoverFill": f'=ColorValue("{C_INK}")',
        "Color": f'=ColorValue("{C_INK}")',
        "DisabledBorderColor": f'=ColorValue("{C_BORDER}")',
        "DisabledColor": f'=ColorValue("{C_FAINT}")',
        "DisabledFill": f'=ColorValue("{C_WELL}")',
        "Fill": f'=ColorValue("{C_CARD}")',
        "FillPortions": "=0",
        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
        "Font": "=Font.'Segoe UI'",
        "Height": "=32",
        "HoverBorderColor": f'=ColorValue("{C_SUBTLE}")',
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=ColorValue("{C_CARD}")',
        "PressedColor": f'=ColorValue("{C_INK}")',
        "PressedFill": f'=ColorValue("{C_TRACK}")',
        "SelectionColor": "=Color.White",
        "SelectionFill": f'=ColorValue("{C_TEAL}")',
        "Size": "=9.5",
        "Width": "=136",
    })

    p_view_unit = strip_pos(c["hxAYViewUnit"]["Properties"])
    p_view_unit.update({
        "BorderColor": f'=If(varAriView <> "fmc", ColorValue("{C_BORDER}"), RGBA(0,0,0,0))',
        "BorderThickness": "=1",
        "Color": f'=If(varAriView <> "fmc", ColorValue("{C_INK}"), ColorValue("{C_MUTED}"))',
        "Fill": f'=If(varAriView <> "fmc", ColorValue("{C_CARD}"), RGBA(0,0,0,0))',
        "FillPortions": "=0",
        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
        "FocusedBorderThickness": "=1",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": f'=If(varAriView <> "fmc", FontWeight.Semibold, FontWeight.Normal)',
        "Height": "=26",
        "HoverBorderColor": f'=If(varAriView <> "fmc", ColorValue("{C_BORDER}"), RGBA(0,0,0,0))',
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=If(varAriView <> "fmc", ColorValue("{C_CARD}"), ColorValue("#E2E8F0"))',
        "PressedColor": f'=ColorValue("{C_INK}")',
        "PressedFill": f'=ColorValue("{C_CARD}")',
        "RadiusBottomLeft": "=6",
        "RadiusBottomRight": "=6",
        "RadiusTopLeft": "=6",
        "RadiusTopRight": "=6",
        "Size": "=8.5",
        "Text": '="Unit"',
        "Width": "=46",
    })

    p_view_fmc = strip_pos(c["hxAYViewFmc"]["Properties"])
    p_view_fmc.update({
        "BorderColor": f'=If(varAriView = "fmc", ColorValue("{C_BORDER}"), RGBA(0,0,0,0))',
        "BorderThickness": "=1",
        "Color": f'=If(varAriView = "fmc", ColorValue("{C_INK}"), ColorValue("{C_MUTED}"))',
        "Fill": f'=If(varAriView = "fmc", ColorValue("{C_CARD}"), RGBA(0,0,0,0))',
        "FillPortions": "=0",
        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
        "FocusedBorderThickness": "=1",
        "Font": "=Font.'Segoe UI'",
        "FontWeight": f'=If(varAriView = "fmc", FontWeight.Semibold, FontWeight.Normal)',
        "Height": "=26",
        "HoverBorderColor": f'=If(varAriView = "fmc", ColorValue("{C_BORDER}"), RGBA(0,0,0,0))',
        "HoverColor": f'=ColorValue("{C_INK}")',
        "HoverFill": f'=If(varAriView = "fmc", ColorValue("{C_CARD}"), ColorValue("#E2E8F0"))',
        "PressedColor": f'=ColorValue("{C_INK}")',
        "PressedFill": f'=ColorValue("{C_CARD}")',
        "RadiusBottomLeft": "=6",
        "RadiusBottomRight": "=6",
        "RadiusTopLeft": "=6",
        "RadiusTopRight": "=6",
        "Size": "=8.5",
        "Text": '="FMC"',
        "Width": "=46",
    })

    role_toggle = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_TRACK}")',
            "FillPortions": "=0",
            "Height": "=32",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=2",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=2",
            "PaddingLeft": "=2",
            "PaddingRight": "=2",
            "PaddingTop": "=2",
            "RadiusBottomLeft": "=8",
            "RadiusBottomRight": "=8",
            "RadiusTopLeft": "=8",
            "RadiusTopRight": "=8",
            "Visible": "=fcrIsFMC",
            "Width": "=100",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYViewUnit", make_ctrl("Classic/Button@2.2.0", p_view_unit)),
            wrap("hxAYViewFmc", make_ctrl("Classic/Button@2.2.0", p_view_fmc)),
        ],
    )

    p_lock = style_primary_btn(c["hxAYLock"]["Properties"], height=32, radius=8)
    p_lock.update({
        "Size": "=9.5",
        "Width": "=118",
        "Visible": f'=({in_ledger}) && (varAriView = "fmc" && fcrIsFMC) && LookUp(colAriBills, ID = varAriBill).Status = "Open"',
    })

    p_go = style_primary_btn(c["hxAYGo"]["Properties"], height=32, radius=8)
    p_go.update({
        "Size": "=9.5",
        "Width": "=126",
        "Visible": f'=({in_ledger}) && (varAriView = "fmc" && fcrIsFMC) && LookUp(colAriBills, ID = varAriBill).Status in ["Locked", "Section 34 signed", "Paid"]',
    })

    p_more = style_soft_btn(c["hxAYMore"]["Properties"], height=32, radius=8)
    p_more.update({
        "Width": "=34",
        "Visible": f'=({in_ledger}) && (varAriView = "fmc" && fcrIsFMC) && LookUp(colAriBills, ID = varAriBill).Status = "Open"',
    })

    p_design = style_soft_btn(c["hxAYDesign"]["Properties"], height=32, radius=8)
    p_design.update({
        "BorderColor": "=RGBA(0,0,0,0)",
        "BorderThickness": "=0",
        "Color": f'=ColorValue("{C_MUTED}")',
        "Fill": "=RGBA(0,0,0,0)",
        "HoverBorderColor": f'=ColorValue("{C_BORDER}")',
        "HoverFill": f'=ColorValue("{C_WELL}")',
        "OnSelect": "=Set(varAriPrev, Blank()); Navigate(scrAriTest, ScreenTransition.None)",
        "Size": "=9",
        "Text": '="Desk v1"',
        "Tooltip": '="Compare with scrAriTest (Archival Audit Desk)"',
        "Width": "=68",
    })

    top_bar = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=0",
            "Height": "=56",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=20",
            "PaddingRight": "=20",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYBack", make_ctrl("Classic/Button@2.2.0", p_back)),
            wrap("hxAYLogoSvg", logo_svg),
            wrap("hxAYBrand", brand_title),
            wrap("hxAYTopGapL", top_spacer_l),
            wrap("hxAYSegTrack", seg_track),
            wrap("hxAYTopGapR", top_spacer_r),
            wrap("hxAYUnit", make_ctrl("Classic/DropDown@2.3.1", p_unit)),
            wrap("hxAYRoleTrack", role_toggle),
            wrap("hxAYLock", make_ctrl("Classic/Button@2.2.0", p_lock)),
            wrap("hxAYGo", make_ctrl("Classic/Button@2.2.0", p_go)),
            wrap("hxAYMore", make_ctrl("Classic/Button@2.2.0", p_more)),
            wrap("hxAYDesign", make_ctrl("Classic/Button@2.2.0", p_design)),
        ],
    )

    top_rule = make_ctrl(
        "Rectangle@2.3.0",
        {
            "Fill": f'=ColorValue("{C_BORDER}")',
            "FillPortions": "=0",
            "Height": "=1",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
        },
    )

    p_status = strip_pos(c["hxAYStatus"]["Properties"])
    p_status.update({
        "FillPortions": "=0",
        "Height": "=36",
        "HtmlText": f"=\"<div style='font-family:Segoe UI,sans-serif;font-size:12.5px;font-weight:600;height:36px;line-height:36px;padding:0 24px;background:{C_BLUE_SOFT};color:{C_BLUE};border-bottom:1px solid #BFDBFE;overflow:hidden'>Working: \" & varAriBusy & \"</div>\"",
    })

    # =========================================================================
    # 2A. LEFT PANE STATE 1 — LEDGER CARD (Visible when IsBlank(varAriPrev))
    # =========================================================================
    ring_svg_formula = f"""=With({{
    b: LookUp(colAriBills, ID = varAriBill),
    n: CountRows(colAriLines),
    cov: CountRows(Filter(colAriLines, ReceiptId > 0 && Status <> "Check")),
    recs: Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))
}},
With({{
    rq: CountRows(recs),
    rdy: CountRows(Filter(recs, !(Status in ["Failed", "Rejected"]) && !IsBlank(RTotal) && !IsBlank(RDate)))
}},
With({{
    pct: If(!IsBlank(b.ID) && n > 0, cov / n, rq > 0, rdy / rq, 0),
    col: If(!IsBlank(b.ID) && n > 0 && cov = n, "{C_GREEN}", !IsBlank(b.ID), "{C_TEAL}", rq > 0 && rdy = rq, "{C_GREEN}", rq > 0, "{C_AMBER}", "{C_FAINT}")
}},
"data:image/svg+xml;utf8," & EncodeUrl(
"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48' width='48' height='48'>" &
"<circle cx='24' cy='24' r='19' fill='{C_WELL}' stroke='{C_BORDER}' stroke-width='4.2'/>" &
"<circle cx='24' cy='24' r='19' fill='none' stroke='" & col & "' stroke-width='4.2' stroke-linecap='round' stroke-dasharray='" & Text(Round(pct * 119.4, 1), "0.0", "en-US") & " 119.4' transform='rotate(-90 24 24)'/>" &
"<text x='24' y='27.5' text-anchor='middle' font-family='Segoe UI,sans-serif' font-size='11' font-weight='700' fill='{C_INK}'>" & Text(Round(pct * 100, 0), "0", "en-US") & "%</text>" &
"</svg>"))))"""

    hero_ring = make_ctrl(
        "Image@2.2.3",
        {
            "FillPortions": "=0",
            "Height": "=48",
            "Image": ring_svg_formula,
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=48",
        },
    )

    hero_txt_formula = f"""=With({{
    b: LookUp(colAriBills, ID = varAriBill),
    n: CountRows(colAriLines),
    cov: CountRows(Filter(colAriLines, ReceiptId > 0)),
    chk: CountRows(Filter(colAriLines, Status = "Check")),
    miss: CountRows(Filter(colAriLines, !(ReceiptId > 0))),
    recs: Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))
}},
With({{
    rq: CountRows(recs),
    nd: CountRows(Filter(recs, Status = "Failed" || Status = "Rejected" || IsBlank(RTotal) || IsBlank(RDate)))
}},
"<div style='font-family:Segoe UI,sans-serif;overflow:hidden;height:48px;display:flex;flex-direction:column;justify-content:center;font-variant-numeric:tabular-nums'>" &
"<div style='font-size:16.5px;font-weight:700;color:{C_INK};line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" &
If(!IsBlank(b.ID), IfError(Text(DateValue(b.BillMonth & "-01"), "MMMM yyyy", "en-US"), b.BillMonth), rq > 0, "Queued receipts", "Fuel receipts") &
"</div>" &
"<div style='font-size:12px;color:{C_MUTED};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" &
If(!IsBlank(b.ID),
   cov & " of " & n & " covered · " & Text(Coalesce(b.GrossTotal, 0), "$#,##0.00", "en-US") & If(chk > 0, " · " & chk & " to confirm", "") & If(miss > 0, " · " & miss & " missing", ""),
   rq > 0, If(nd > 0, nd & " need details · ", "") & Max(0, rq - nd) & " ready · waiting for activity sheet",
   "Drop receipts or an activity sheet in Upload") &
"</div></div>"))"""

    hero_txt = make_ctrl(
        "HtmlViewer@2.1.0",
        {
            "FillPortions": "=1",
            "Height": "=50",
            "HtmlText": hero_txt_formula,
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=0",
            "PaddingLeft": "=0",
            "PaddingRight": "=0",
            "PaddingTop": "=0",
        },
    )

    flt_all = make_filter_chip(
        '="All " & (CountRows(colAriLines) + CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))))',
        "all",
    )
    flt_action = make_filter_chip(
        '="Action " & (CountRows(Filter(colAriLines, Status = "Check" || !(ReceiptId > 0))) + CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]) && (Status = "Failed" || Status = "Rejected" || IsBlank(RTotal) || IsBlank(RDate) || "several" in Split(Coalesce(RMissing, ""), ",").Value))))',
        "action",
    )
    flt_ready = make_filter_chip(
        '="Ready " & (CountRows(Filter(colAriLines, Status in ["Matched", "Declaration"])) + CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped", "Failed", "Rejected"]) && !(Kind in ["Sheet", "Invoice"]) && !IsBlank(RTotal) && !IsBlank(RDate) && !("several" in Split(Coalesce(RMissing, ""), ",").Value))))',
        "ready",
    )

    hero_bar = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=0",
            "Height": "=72",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=12",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=18",
            "PaddingRight": "=18",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYRingSvg", hero_ring),
            wrap("hxAYHeroTxt", hero_txt),
            wrap("hxAYFltAll", flt_all),
            wrap("hxAYFltAct", flt_action),
            wrap("hxAYFltRdy", flt_ready),
        ],
    )

    col_head = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_WELL}")',
            "FillPortions": "=0",
            "Height": "=30",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=56",
            "PaddingRight": "=32",
            "Visible": f"={has_filtered_rows}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAYColHeadL",
                make_ctrl(
                    "Label@2.5.1",
                    {
                        "Color": f'=ColorValue("{C_SUBTLE}")',
                        "FillPortions": "=1",
                        "Font": "=Font.'Segoe UI'",
                        "FontWeight": "=FontWeight.Semibold",
                        "Height": "=22",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "Size": "=8.5",
                        "Text": '="Station & source"',
                    },
                ),
            ),
            wrap(
                "hxAYColHeadR",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    {
                        "Align": "=Align.Right",
                        "BorderThickness": "=0",
                        "Color": f'=ColorValue("{C_SUBTLE}")',
                        "DisabledColor": f'=ColorValue("{C_SUBTLE}")',
                        "DisabledFill": "=Color.Transparent",
                        "DisplayMode": "=DisplayMode.View",
                        "Fill": "=Color.Transparent",
                        "FillPortions": "=0",
                        "Font": "=Font.'Segoe UI'",
                        "FontWeight": "=FontWeight.Semibold",
                        "Height": "=22",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Size": "=8.5",
                        "Text": '="Amount & status"',
                        "Width": "=120",
                    },
                ),
            ),
        ],
    )
    col_head_rule = make_ctrl(
        "Rectangle@2.3.0",
        {"Fill": f'=ColorValue("{C_BORDER}")', "FillPortions": "=0", "Height": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Visible": f"={has_filtered_rows}"},
    )

    orig_lines_items = c["hxAYLines"]["Properties"]["Items"].lstrip("=").strip()
    filtered_lines_items = (
        f'=Filter({orig_lines_items}, Switch(Coalesce(varAriSimpleFlt, "all"), '
        '"action", If(Src = "line", Status = "Check" || !(ReceiptId > 0), Status = "Failed" || Status = "Rejected" || IsBlank(Gross) || IsBlank(TransDate) || Sev), '
        '"ready", If(Src = "line", Status in ["Matched", "Declaration"], !(Status in ["Failed", "Rejected"]) && !IsBlank(Gross) && !IsBlank(TransDate) && !Sev), '
        'true))'
    )

    p_lines = strip_pos(c["hxAYLines"]["Properties"])
    p_lines.update({
        "FillPortions": "=1",
        "Items": filtered_lines_items,
        "TemplateSize": "=64",
        "Visible": f"={has_filtered_rows}",
    })

    row_icon_formula = f"""=With({{
    st: ThisItem.Status,
    rec: ThisItem.Src = "rec",
    nd: IsBlank(ThisItem.Gross) || IsBlank(ThisItem.TransDate) || ThisItem.Sev
}},
"data:image/svg+xml;utf8," & EncodeUrl(
If(rec && st = "Failed",
   "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' width='28' height='28'><circle cx='14' cy='14' r='13' fill='{C_RED_SOFT}' stroke='#FECACA' stroke-width='1'/><path d='M10.5 10.5l7 7M17.5 10.5l-7 7' stroke='{C_RED}' stroke-width='1.8' stroke-linecap='round'/></svg>",
   (rec && (st = "Rejected" || nd)) || (!rec && !(ThisItem.ReceiptId > 0)),
   "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' width='28' height='28'><circle cx='14' cy='14' r='13' fill='{C_AMBER_SOFT}' stroke='#FDE68A' stroke-width='1'/><path d='M14 9.5v5.2' stroke='{C_AMBER}' stroke-width='2' stroke-linecap='round'/><circle cx='14' cy='18.2' r='1.15' fill='{C_AMBER}'/></svg>",
   !rec && st = "Check",
   "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' width='28' height='28'><circle cx='14' cy='14' r='13' fill='{C_BLUE_SOFT}' stroke='#BFDBFE' stroke-width='1'/><path d='M8.5 14s2.2-3.8 5.5-3.8S19.5 14 19.5 14s-2.2 3.8-5.5 3.8S8.5 14 8.5 14z' fill='none' stroke='{C_BLUE}' stroke-width='1.6'/><circle cx='14' cy='14' r='1.7' fill='{C_BLUE}'/></svg>",
   !rec && st in ["Matched", "Declaration"],
   "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' width='28' height='28'><circle cx='14' cy='14' r='13' fill='{C_GREEN_SOFT}' stroke='#A7F3D0' stroke-width='1'/><path d='M9.5 14.3l3 3 6-6.2' fill='none' stroke='{C_GREEN}' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'/></svg>",
   "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' width='28' height='28'><circle cx='14' cy='14' r='13' fill='{C_TEAL_SOFT}' stroke='{C_TEAL_BDR}' stroke-width='1'/><path d='M9.5 14.3l3 3 6-6.2' fill='none' stroke='{C_TEAL}' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'/></svg>")))"""

    row_icon = make_ctrl(
        "Image@2.2.3",
        {
            "Height": "=28",
            "Image": row_icon_formula,
            "ImagePosition": "=ImagePosition.Fit",
            "Width": "=28",
            "X": "=16",
            "Y": "=18",
        },
    )

    p_line_row = strip_pos(c["hxAYLineRow"]["Properties"])
    p_line_row.update({
        "Height": "=64",
        "X": "=0",
        "Y": "=0",
        "HtmlText": f"""=If(ThisItem.Src = "rec",
With({{st: ThisItem.Status, nd: IsBlank(ThisItem.Gross) || IsBlank(ThisItem.TransDate) || ThisItem.Sev, sel: ThisItem.ReceiptId = varAriFix}},
"<div style='font-family:Segoe UI,sans-serif;height:64px;box-sizing:border-box;padding:0 18px 0 56px;border-bottom:1px solid {C_TRACK};border-left:3px solid " & If(sel, "{C_TEAL}", "transparent") & ";background:" & If(sel, "{C_TEAL_SOFT}", "{C_CARD}") & "'>" &
"<table style='width:100%;height:63px;border-collapse:collapse;table-layout:fixed;font-variant-numeric:tabular-nums'><tr>" &
"<td style='padding-right:12px'><div style='font-size:13.5px;font-weight:" & If(sel, "700", "600") & ";color:" & If(IsBlank(ThisItem.Supplier), "{C_SUBTLE}", "{C_INK}") & ";white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & If(IsBlank(ThisItem.Supplier), "Station unreadable", Substitute(Substitute(Substitute(ThisItem.Supplier, "&", "&amp;"), "<", "&lt;"), ">", "&gt;")) & "</div>" &
"<div style='font-size:11.5px;color:{C_MUTED};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & If(IsBlank(ThisItem.TransDate), "No date", ThisItem.TransDate) & " · " & Substitute(Substitute(Substitute(ThisItem.Where, "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div></td>" &
"<td style='width:116px;text-align:right;white-space:nowrap'><div style='font-size:13.5px;font-weight:700;color:{C_INK}'>" & If(IsBlank(ThisItem.Gross), "—", Text(ThisItem.Gross, "$#,##0.00", "en-US")) & "</div>" &
"<div style='font-size:11px;font-weight:600;margin-top:1px;color:" & If(st = "Failed", "{C_RED}'>Unreadable", st = "Rejected", "{C_AMBER}'>Rejected", ThisItem.Sev, "{C_AMBER}'>Multiple", nd, "{C_AMBER}'>Needs details", "{C_TEAL}'>Ready") & "</div></td></tr></table></div>"),
With({{st: ThisItem.Status, rc: LookUp(colAriRec, ID = ThisItem.ReceiptId), sel: ThisItem.ID = varAriLine, has: ThisItem.ReceiptId > 0}},
"<div style='font-family:Segoe UI,sans-serif;height:64px;box-sizing:border-box;padding:0 18px 0 56px;border-bottom:1px solid {C_TRACK};border-left:3px solid " & If(sel, "{C_TEAL}", "transparent") & ";background:" & If(sel, "{C_TEAL_SOFT}", "{C_CARD}") & "'>" &
"<table style='width:100%;height:63px;border-collapse:collapse;table-layout:fixed;font-variant-numeric:tabular-nums'><tr>" &
"<td style='padding-right:12px'><div style='font-size:13.5px;font-weight:" & If(sel, "700", "600") & ";color:{C_INK};white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & Substitute(Substitute(Substitute(ThisItem.Supplier & " · " & ThisItem.Location, "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div>" &
"<div style='font-size:11.5px;color:" & If(st = "Check", "{C_BLUE}", !has, "{C_AMBER}", "{C_MUTED}") & ";margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" &
ThisItem.TransDate & If(ThisItem.ReceiptNo > 0, " · #" & ThisItem.ReceiptNo, "") & " · " &
If(st = "Check", "Verify match in inspector", !has, "Missing receipt", "Veh " & ThisItem.VehicleUnit) & "</div></td>" &
"<td style='width:116px;text-align:right;white-space:nowrap'><div style='font-size:13.5px;font-weight:700;color:{C_INK}'>" & Text(ThisItem.Gross, "$#,##0.00", "en-US") & "</div>" &
"<div style='font-size:11px;font-weight:600;margin-top:1px;color:" & Switch(st, "Check", "{C_BLUE}'>Check", "Declaration", "{C_GREEN}'>Stat dec", "Matched", "{C_GREEN}'>Matched" & If(varAriView = "fmc" && IsBlank(rc.GSRRankName), " · GSR", ""), "{C_AMBER}'>Missing") & "</div></td></tr></table></div>"))""",
    })

    p_line_hit = strip_pos(c["hxAYLineHit"]["Properties"])
    p_line_hit.update({
        "Height": "=64",
        "HoverFill": "=RGBA(15, 118, 110, 0.04)",
        "OnSelect": (
            '=If(varAriFixDirty && LookUp(colAriBills, ID = varAriBill).Status = "Open", Select(hxAYMatch)); Set(varAriFixDirty, false); '
            'If(ThisItem.Src = "rec", Set(varAriLine, Blank()); Set(varAriMenu, Blank()); Set(varAriFixRawOn, false); Set(varAriFix, ThisItem.ReceiptId); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false), '
            'Set(varAriMenu, Blank()); Set(varAriFix, Blank()); Set(varAriPickOn, false); Set(varAriRawOn, false); Set(varAriLine, ThisItem.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false))'
        ),
        "PressedFill": "=RGBA(15, 118, 110, 0.08)",
        "RadiusBottomLeft": "=0",
        "RadiusBottomRight": "=0",
        "RadiusTopLeft": "=0",
        "RadiusTopRight": "=0",
        "Tooltip": '=If(ThisItem.Src = "rec", "Inspect & edit receipt", "Inspect line & receipt evidence")',
        "Width": "=Parent.TemplateWidth",
        "X": "=0",
        "Y": "=0",
    })

    p_yes = dict(c["hxAYYes"]["Properties"])
    p_yes["Visible"] = "=false"
    p_no = dict(c["hxAYNo"]["Properties"])
    p_no["Visible"] = "=false"

    flt_empty = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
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
                "hxAYFltEmptyTxt",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "AutoHeight": "=true",
                        "FillPortions": "=0",
                        "HtmlText": f"=\"<div style='text-align:center;font-family:Segoe UI,sans-serif'><div style='font-size:15px;font-weight:700;color:{C_INK}'>Nothing in this filter</div><div style='font-size:12.5px;color:{C_MUTED};margin-top:3px'>Switch back to All to see every item.</div></div>\"",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=300",
                    },
                ),
            ),
            wrap(
                "hxAYFltReset",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_soft_btn(
                        {"FillPortions": "=0", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "OnSelect": '=Set(varAriSimpleFlt, "all")', "PaddingBottom": "=0", "PaddingTop": "=0", "Size": "=9.5", "Text": '="Show all"', "Width": "=104"},
                        height=34,
                        radius=8,
                    ),
                ),
            ),
        ],
    )

    empty_ledger = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=12",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": f"=!{has_ledger_content}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAYEmptyMsg",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "AutoHeight": "=true",
                        "FillPortions": "=0",
                        "HtmlText": f"=\"<div style='text-align:center;font-family:Segoe UI,sans-serif'><div style='font-size:16px;font-weight:700;color:{C_INK}'>No receipts yet</div><div style='font-size:12.5px;color:{C_MUTED};margin-top:4px'>Upload fuel receipts or your monthly activity sheet to begin.</div></div>\"",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=340",
                    },
                ),
            ),
            wrap(
                "hxAYEmptyGoUp",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_primary_btn(
                        {"FillPortions": "=0", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "OnSelect": '=Set(varAriSimpleMode, "intake")', "PaddingBottom": "=0", "PaddingTop": "=0", "Size": "=9.5", "Text": '="Go to Upload →"', "Width": "=140"},
                        height=36,
                        radius=8,
                    ),
                ),
            ),
        ],
    )

    p_foot_note = strip_pos(c["hxAYFootNote"]["Properties"])
    p_foot_note.update({
        "FillPortions": "=0",
        "Height": "=32",
        "HtmlText": f"""=With({{b: LookUp(colAriBills, ID = varAriBill)}}, "<div style='font-family:Segoe UI,sans-serif;height:32px;line-height:31px;box-sizing:border-box;background:{C_WELL};border-top:1px solid {C_TRACK};padding:0 18px;font-size:11.5px;color:{C_MUTED};white-space:nowrap;overflow:hidden;text-overflow:ellipsis'>" & If(varAriView = "fmc" && fcrIsFMC, Switch(b.Status, "Open", If(CountRows(Filter(colAriLines, Status = "Check")) > 0, "Confirm Check items on the right, then click Prepare pack.", "Ready to prepare the Section 34 review pack."), "Locked", "Pack ready — open Check the pack to sign Section 34.", "Paid", "Paid · DRMIS " & b.PaidDocNo & ".", "Section 34 signed", "Signed — open Months to record payment.", ""), "Select any item to inspect it on the right, or open its full page side-by-side.") & "</div>")""",
    })

    ledger_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.Light",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=360",
            "RadiusBottomLeft": "=14",
            "RadiusBottomRight": "=14",
            "RadiusTopLeft": "=14",
            "RadiusTopRight": "=14",
            "Visible": "=IsBlank(varAriPrev)",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYHeroBar", hero_bar),
            wrap("hxAYColHead", col_head),
            wrap("hxAYColRule", col_head_rule),
            wrap(
                "hxAYLines",
                make_ctrl(
                    "Gallery@2.15.0",
                    p_lines,
                    variant="Vertical",
                    children=[
                        wrap("hxAYLineRow", make_ctrl("HtmlViewer@2.1.0", p_line_row)),
                        wrap("hxAYRowIcon", row_icon),
                        wrap("hxAYLineHit", make_ctrl("Classic/Button@2.2.0", p_line_hit)),
                        wrap("hxAYYes", make_ctrl("Classic/Button@2.2.0", p_yes)),
                        wrap("hxAYNo", make_ctrl("Classic/Button@2.2.0", p_no)),
                    ],
                ),
            ),
            wrap("hxAYFltEmpty", flt_empty),
            wrap("hxAYEmptyLedger", empty_ledger),
            wrap("hxAYFootNote", make_ctrl("HtmlViewer@2.1.0", p_foot_note)),
        ],
    )

    # =========================================================================
    # 2B. LEFT PANE STATE 2 — DOCKED SCROLLABLE DOCUMENT VIEWER (hxAYDocCard)
    #     Occupies ONLY the left card slot — NEVER covers the right side panel!
    # =========================================================================
    doc_back_btn = make_ctrl(
        "Classic/Button@2.2.0",
        style_soft_btn(
            {
                "FillPortions": "=0",
                "FontWeight": "=FontWeight.Semibold",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": "=Set(varAriPrev, Blank())",
                "PaddingBottom": "=0",
                "PaddingLeft": "=10",
                "PaddingRight": "=10",
                "PaddingTop": "=0",
                "Size": "=9.5",
                "Text": '="← Back to list"',
                "Tooltip": '="Close document preview and return to the receipt list (keeps right panel open)"',
                "Width": "=108",
            },
            height=32,
            radius=8,
        ),
    )

    # SVG #9: Crisp 24x24 Document Viewer Icon in Toolbar
    doc_svg = make_ctrl(
        "Image@2.2.3",
        {
            "FillPortions": "=0",
            "Height": "=24",
            "Image": svg_img_formula(
                f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24'>"
                f"<rect x='1' y='1' width='22' height='22' rx='6' fill='{C_TEAL_SOFT}' stroke='{C_TEAL_BDR}' stroke-width='1'/>"
                f"<path d='M8 6.5h5.5L17 10v7.5a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z' fill='#FFFFFF' stroke='{C_TEAL}' stroke-width='1.4' stroke-linejoin='round'/>"
                f"<path d='M13.2 6.5V10H17' fill='none' stroke='{C_TEAL}' stroke-width='1.3' stroke-linejoin='round'/>"
                f"</svg>"
            ),
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=24",
        },
    )

    doc_title = make_ctrl(
        "Label@2.5.1",
        {
            "Color": f'=ColorValue("{C_INK}")',
            "FillPortions": "=1",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": "=FontWeight.Bold",
            "Height": "=26",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Size": "=10",
            "Text": '=With({r: If(!IsBlank(varAriFix), LookUp(colAriRec, ID = varAriFix), LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId))}, If(!IsBlank(r.ID), Mid(r.FileName, 17) & If(!IsBlank(r.PageNo), "  ·  Page " & r.PageNo, ""), "Document preview"))',
        },
    )

    # Image zoom controls (shown when !varAriPrevPdf so tall phone photos zoom & scroll!)
    zoom_out = make_ctrl(
        "Classic/Button@2.2.0",
        style_soft_btn(
            {
                "FillPortions": "=0",
                "FontWeight": "=FontWeight.Bold",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": "=Set(varAriZoom, Max(1, Round(Coalesce(varAriZoom, 1.4) - 0.4, 1)))",
                "PaddingBottom": "=0",
                "PaddingLeft": "=0",
                "PaddingRight": "=0",
                "PaddingTop": "=0",
                "Size": "=11",
                "Text": '="−"',
                "Tooltip": '="Zoom out"',
                "Visible": "=!varAriPrevPdf",
                "Width": "=30",
            },
            height=28,
            radius=7,
        ),
    )

    zoom_reset = make_ctrl(
        "Classic/Button@2.2.0",
        style_soft_btn(
            {
                "FillPortions": "=0",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": "=Set(varAriZoom, If(Coalesce(varAriZoom, 1.4) = 1, 1.6, 1))",
                "PaddingBottom": "=0",
                "PaddingLeft": "=6",
                "PaddingRight": "=6",
                "PaddingTop": "=0",
                "Size": "=8.5",
                "Text": '=Text(Round(Coalesce(varAriZoom, 1.4) * 100, 0), "0", "en-US") & "%"',
                "Tooltip": '="Toggle 100% / 160% zoom"',
                "Visible": "=!varAriPrevPdf",
                "Width": "=52",
            },
            height=28,
            radius=7,
        ),
    )

    zoom_in = make_ctrl(
        "Classic/Button@2.2.0",
        style_soft_btn(
            {
                "FillPortions": "=0",
                "FontWeight": "=FontWeight.Bold",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": "=Set(varAriZoom, Min(3, Round(Coalesce(varAriZoom, 1.4) + 0.4, 1)))",
                "PaddingBottom": "=0",
                "PaddingLeft": "=0",
                "PaddingRight": "=0",
                "PaddingTop": "=0",
                "Size": "=11",
                "Text": '="+"',
                "Tooltip": '="Zoom in to scroll receipt details"',
                "Visible": "=!varAriPrevPdf",
                "Width": "=30",
            },
            height=28,
            radius=7,
        ),
    )

    pdf_hint = make_ctrl(
        "Classic/Button@2.2.0",
        {
            "Align": "=Align.Right",
            "BorderThickness": "=0",
            "Color": f'=ColorValue("{C_SUBTLE}")',
            "DisabledColor": f'=ColorValue("{C_SUBTLE}")',
            "DisabledFill": "=Color.Transparent",
            "DisplayMode": "=DisplayMode.View",
            "Fill": "=Color.Transparent",
            "FillPortions": "=0",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": "=FontWeight.Normal",
            "Height": "=24",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=0",
            "PaddingLeft": "=0",
            "PaddingRight": "=0",
            "PaddingTop": "=0",
            "Size": "=8.5",
            "Text": '="Scroll pages · edit on right →"',
            "Visible": "=varAriPrevPdf",
            "Width": "=168",
        },
    )

    doc_bar = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=0",
            "Height": "=48",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=14",
            "PaddingRight": "=14",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYDocBack", doc_back_btn),
            wrap("hxAYDocSvg", doc_svg),
            wrap("hxAYDocTitle", doc_title),
            wrap("hxAYZoomOut", zoom_out),
            wrap("hxAYZoomPct", zoom_reset),
            wrap("hxAYZoomIn", zoom_in),
            wrap("hxAYPdfHint", pdf_hint),
        ],
    )

    doc_rule = make_ctrl(
        "Rectangle@2.3.0",
        {"Fill": f'=ColorValue("{C_BORDER}")', "FillPortions": "=0", "Height": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"},
    )

    # Scrollable & zoomable image host inside docked left viewer!
    docked_img = make_ctrl(
        "Image@2.2.3",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "Fill": "=Color.White",
            "FillPortions": "=0",
            "Height": "=Round(580 * Coalesce(varAriZoom, 1.4), 0)",
            "Image": "=If(!varAriPrevPdf, varAriPrev, Blank())",
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=Max(240, Parent.Width - 28)",
        },
    )

    doc_img_scroll = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_DOC_BG}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=16",
            "PaddingLeft": "=14",
            "PaddingRight": "=14",
            "PaddingTop": "=16",
            "Visible": "=!varAriPrevPdf",
        },
        variant="AutoLayout",
        children=[wrap("hxAYDocImg", docked_img)],
    )

    doc_pdf_host = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_DOC_BG}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": "=varAriPrevPdf",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAYDocWait",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "AutoHeight": "=true",
                        "FillPortions": "=0",
                        "HtmlText": f"=\"<div style='font-family:Segoe UI,sans-serif;font-size:13px;color:{C_SUBTLE};text-align:center'>Loading document…</div>\"",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=240",
                    },
                ),
            )
        ],
    )

    doc_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_INPUT_BDR}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.Light",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=0",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=360",
            "RadiusBottomLeft": "=14",
            "RadiusBottomRight": "=14",
            "RadiusTopLeft": "=14",
            "RadiusTopRight": "=14",
            "Visible": "=!IsBlank(varAriPrev)",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYDocBar", doc_bar),
            wrap("hxAYDocRule", doc_rule),
            wrap("hxAYDocImgScroll", doc_img_scroll),
            wrap("hxAYDocPdfHost", doc_pdf_host),
        ],
    )

    # =========================================================================
    # 2C. RIGHT FLOATING SIDE PANEL (480px — NEVER COVERED BY DOCUMENT VIEWER!)
    # =========================================================================
    def pair_cell(lbl_name: str, lbl_props: dict, inp_name: str, inp_props: dict, cell_name: str) -> dict:
        lp = strip_pos(lbl_props)
        lp.update({
            "Color": f'=ColorValue("{C_MUTED}")',
            "Font": "=Font.'Segoe UI'",
            "FontWeight": "=FontWeight.Semibold",
            "Height": "=16",
            "Size": "=8.5",
        })
        lp.pop("Width", None)
        ip = style_clean_input(inp_props, height=34, radius=8)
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

    # Queue-wide + sibling receipt stepper formulas (100% numeric Ord keys + auto-syncs docked PDF viewer!)
    rec_ord_s = 'If(IsMatch(Coalesce(s.RDate, ""), "^\\d{4}-\\d{2}-\\d{2}$"), Value(Substitute(s.RDate, "-", "")), 99999999) * 1000000 + s.ID'
    rec_ord_r = 'If(IsMatch(Coalesce(r.RDate, ""), "^\\d{4}-\\d{2}-\\d{2}$"), Value(Substitute(r.RDate, "-", "")), 99999999) * 1000000 + r.ID'
    fix_pool_expr = (
        'With({r: LookUp(colAriRec, ID = varAriFix)}, '
        'With({pool: If(r.ReceiptNo > 0, '
        'ForAll(Filter(colAriRec, DocId = r.DocId && PageNo = r.PageNo && Status <> "Removed") As s, {ID: s.ID, DocId: s.DocId, FileName: s.FileName, Ord: Coalesce(s.Part, 0) * 1000000 + s.ID}), '
        f'ForAll(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"])) As s, {{ID: s.ID, DocId: s.DocId, FileName: s.FileName, Ord: {rec_ord_s}}}))}}, '
        f'With({{sp: Sort(pool, Ord, SortOrder.Ascending), ck: If(r.ReceiptNo > 0, Coalesce(r.Part, 0) * 1000000 + r.ID, {rec_ord_r})}}, '
    )

    fix_prev_onselect = (
        '=If(varAriFixDirty && LookUp(colAriBills, ID = varAriBill).Status = "Open", Select(hxAYMatch)); Set(varAriFixDirty, false); '
        + fix_pool_expr
        + 'With({prv: Last(Filter(sp, Ord < ck))}, With({tgt: If(IsBlank(prv.ID), Last(sp), prv)}, '
        'Set(varAriFix, tgt.ID); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false); '
        'If(!IsBlank(varAriPrev) && tgt.DocId <> r.DocId, Set(varAriPrev, Blank()); Set(varAriPrevPdf, EndsWith(Lower(tgt.FileName), ".pdf")); '
        'With({g: G4xG8GetRequestDocument.Run(tgt.DocId)}, Set(varAriPrev, "data:" & If(varAriPrevPdf, "application/pdf", Coalesce(g.contenttype, "image/jpeg")) & ";base64," & g.content))))))))'
    )

    fix_next_onselect = (
        '=If(varAriFixDirty && LookUp(colAriBills, ID = varAriBill).Status = "Open", Select(hxAYMatch)); Set(varAriFixDirty, false); '
        + fix_pool_expr
        + 'With({nxt: First(Filter(sp, Ord > ck))}, With({tgt: If(IsBlank(nxt.ID), First(sp), nxt)}, '
        'Set(varAriFix, tgt.ID); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false); '
        'If(!IsBlank(varAriPrev) && tgt.DocId <> r.DocId, Set(varAriPrev, Blank()); Set(varAriPrevPdf, EndsWith(Lower(tgt.FileName), ".pdf")); '
        'With({g: G4xG8GetRequestDocument.Run(tgt.DocId)}, Set(varAriPrev, "data:" & If(varAriPrevPdf, "application/pdf", Coalesce(g.contenttype, "image/jpeg")) & ";base64," & g.content))))))))'
    )

    fix_pos_text = (
        '=' + fix_pool_expr + '"Receipt details · " & CountRows(Filter(sp, Ord <= ck)) & " of " & CountRows(sp))))'
    )
    fix_has_multi = (
        '=With({r: LookUp(colAriRec, ID = varAriFix)}, If(r.ReceiptNo > 0, CountRows(Filter(colAriRec, DocId = r.DocId && PageNo = r.PageNo && Status <> "Removed")) > 1, CountRows(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))) > 1))'
    )

    p_fix_prev = style_soft_btn(c["hxAYFixPrev"]["Properties"], height=28, radius=7)
    p_fix_prev.update({
        "DisplayMode": f"=If(IsBlank(varAriBusy) && ({fix_has_multi[1:]}), DisplayMode.Edit, DisplayMode.Disabled)",
        "OnSelect": fix_prev_onselect,
        "PaddingLeft": "=0",
        "PaddingRight": "=0",
        "Size": "=10.5",
        "Text": '="‹"',
        "Tooltip": '="Previous receipt"',
        "Visible": "=true",
        "Width": "=30",
    })

    p_fix_next = style_soft_btn(c["hxAYFixNext"]["Properties"], height=28, radius=7)
    p_fix_next.update({
        "DisplayMode": f"=If(IsBlank(varAriBusy) && ({fix_has_multi[1:]}), DisplayMode.Edit, DisplayMode.Disabled)",
        "OnSelect": fix_next_onselect,
        "PaddingLeft": "=0",
        "PaddingRight": "=0",
        "Size": "=10.5",
        "Text": '="›"',
        "Tooltip": '="Next receipt"',
        "Visible": "=true",
        "Width": "=30",
    })

    p_fix_close = style_soft_btn(c["hxAYFixClose"]["Properties"], height=28, radius=7)
    p_fix_close.update({
        "OnSelect": c["hxAYFixClose"]["Properties"]["OnSelect"].rstrip(" ;") + "; Set(varAriPrev, Blank())",
        "PaddingLeft": "=0",
        "PaddingRight": "=0",
        "Size": "=10",
        "Text": '="✕"',
        "Tooltip": '="Close inspector"',
        "Width": "=30",
    })

    # Collapse small duplicate thumbnail when full scrollable document is already open on left!
    has_fix_thumb = 'IsBlank(varAriPrev) && IsMatch(Coalesce(LookUp(colAriRec, ID = varAriFix).Pic, ""), "^\\d+x\\d+;.*")'
    p_fix_pic = strip_pos(c["hxAYFixPic"]["Properties"])
    p_fix_pic.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "BorderThickness": "=1",
        "Fill": f'=ColorValue("{C_CARD}")',
        "Height": f"=If({has_fix_thumb}, 180, 0)",
        "ImagePosition": "=ImagePosition.Fit",
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "OnSelect": '=Set(varAriZoom, 1.4); With({p: Coalesce(LookUp(colAriRec, ID = varAriFix).Pic, "")}, If(IsMatch(p, "^\\d+x\\d+;.*"), Set(varAriPrevPdf, false); Set(varAriPrev, "data:image/png;base64," & Last(Split(p, ";")).Value)))',
        "Visible": f"={has_fix_thumb}",
    })
    p_fix_pic.pop("Width", None)
    p_fix_pic.pop("AlignInContainer", None)

    p_fix_view = style_soft_btn(c["hxAYFixView"]["Properties"], height=36, radius=8)
    p_fix_view.update({
        "BorderColor": f'=If(IsBlank(varAriPrev), ColorValue("{C_TEAL_BDR}"), ColorValue("{C_INPUT_BDR}"))',
        "Color": f'=If(IsBlank(varAriPrev), ColorValue("{C_TEAL}"), ColorValue("{C_INK}"))',
        "Fill": f'=If(IsBlank(varAriPrev), ColorValue("{C_TEAL_SOFT}"), ColorValue("{C_TRACK}"))',
        "FontWeight": "=FontWeight.Semibold",
        "HoverBorderColor": f'=ColorValue("{C_TEAL}")',
        "HoverColor": f'=ColorValue("{C_TEAL_DARK}")',
        "HoverFill": f'=ColorValue("{C_TEAL_SOFT}")',
        "OnSelect": (
            '=If(!IsBlank(varAriPrev), Set(varAriPrev, Blank()), '
            'Set(varAriZoom, 1.4); With({r: LookUp(colAriRec, ID = varAriFix)}, '
            'Set(varAriPrev, Blank()); Set(varAriPrevPdf, EndsWith(Lower(r.FileName), ".pdf")); '
            'With({g: G4xG8GetRequestDocument.Run(r.DocId)}, '
            'Set(varAriPrev, "data:" & If(varAriPrevPdf, "application/pdf", Coalesce(g.contenttype, "image/jpeg")) & ";base64," & g.content))))'
        ),
        "Size": "=9.5",
        "Text": '=If(IsBlank(varAriPrev), "⤢  View full page beside form", "←  Hide full page (back to list)")',
        "Tooltip": '="Open scrollable full-page receipt on the left while keeping these fields open"',
    })

    fix_preview_well = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_WELL}")',
            "FillPortions": "=0",
            "Height": f"=If({has_fix_thumb}, 242, 52)",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=8",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=8",
            "PaddingLeft": "=10",
            "PaddingRight": "=10",
            "PaddingTop": "=8",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYFixPic", make_ctrl("Image@2.2.3", p_fix_pic)),
            wrap("hxAYFixView", make_ctrl("Classic/Button@2.2.0", p_fix_view)),
        ],
    )

    p_fix_top = strip_pos(c["hxAYFixTop"]["Properties"])
    p_fix_top["HtmlText"] = f"""=With({{r: LookUp(colAriRec, ID = varAriFix)}}, With({{sib: Sort(Filter(colAriRec, DocId = r.DocId && PageNo = r.PageNo && Status <> "Removed"), Coalesce(Part, 0), SortOrder.Ascending)}},
"<div style='font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_INK};line-height:1.4'>" &
"<div style='font-size:15.5px;font-weight:700;word-break:break-word'>" & Substitute(Substitute(Substitute(Mid(r.FileName, 17), "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div>" &
"<div style='font-size:11.5px;color:{C_MUTED};margin-top:2px'>Page " & r.PageNo & If(CountRows(sib) > 1, " · Receipt " & CountRows(Filter(sib, Coalesce(Part, 0) <= Coalesce(r.Part, 0))) & " of " & CountRows(sib), "") & If(!IsBlank(r.Note), " · " & Substitute(Substitute(Substitute(r.Note, "&", "&amp;"), "<", "&lt;"), ">", "&gt;"), "") & "</div>" &
If("several" in Split(Coalesce(r.RMissing, ""), ",").Value, "<div style='margin-top:8px;padding:7px 10px;border-radius:8px;background:{C_AMBER_SOFT};border:1px solid #FDE68A;color:{C_AMBER}'><b>Multiple receipts on one page.</b> Check below and use + Missed for the rest.</div>", "") &
If(r.Status in ["Matched", "Check"] || r.ReceiptNo > 0, "", "<div style='margin-top:8px;padding:7px 10px;border-radius:8px;border:1px solid " & If(r.Status = "Failed", "#FECACA;background:{C_RED_SOFT};color:{C_RED}", !(r.Status in ["Rejected", "Skipped"]) && !IsBlank(r.RDate) && !IsBlank(r.RTotal), "#A7F3D0;background:{C_GREEN_SOFT};color:{C_GREEN}", "#FDE68A;background:{C_AMBER_SOFT};color:{C_AMBER}") & "'>" &
 Switch(r.Status, "Failed", "Couldn't read this receipt. Open full page to read and type details below.",
   "Rejected", "Marked as a mismatch. Update details below to re-match.",
   "Skipped", "Detected as an activity sheet, not a receipt.",
   If(IsBlank(r.RDate) || IsBlank(r.RTotal), "Missing date or total. Open full page on the left and enter highlighted fields.",
      "Ready to match once the monthly activity sheet is uploaded.")) & "</div>") & "</div>"))"""

    fix_row1 = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=54", "LayoutAlignItems": "=LayoutAlignItems.Stretch", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=10", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Visible": '=LookUp(colAriRec, ID = varAriFix).Status <> "Skipped"'},
        variant="AutoLayout",
        children=[
            pair_cell("hxAYFixDateLbl", c["hxAYFixDateLbl"]["Properties"], "hxAYFixDate", c["hxAYFixDate"]["Properties"], "hxAYFixDateCell"),
            pair_cell("hxAYFixAmtLbl", c["hxAYFixAmtLbl"]["Properties"], "hxAYFixAmt", c["hxAYFixAmt"]["Properties"], "hxAYFixAmtCell"),
        ],
    )
    fix_row2 = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=54", "LayoutAlignItems": "=LayoutAlignItems.Stretch", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=10", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Visible": '=LookUp(colAriRec, ID = varAriFix).Status <> "Skipped"'},
        variant="AutoLayout",
        children=[
            pair_cell("hxAYFixLitLbl", c["hxAYFixLitLbl"]["Properties"], "hxAYFixLit", c["hxAYFixLit"]["Properties"], "hxAYFixLitCell"),
            pair_cell("hxAYFixCardLbl", c["hxAYFixCardLbl"]["Properties"], "hxAYFixCard", c["hxAYFixCard"]["Properties"], "hxAYFixCardCell"),
        ],
    )
    fix_row3 = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=54", "LayoutAlignItems": "=LayoutAlignItems.Stretch", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=10", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Visible": '=LookUp(colAriRec, ID = varAriFix).Status <> "Skipped"'},
        variant="AutoLayout",
        children=[
            pair_cell("hxAYFixSiteLbl", c["hxAYFixSiteLbl"]["Properties"], "hxAYFixSite", c["hxAYFixSite"]["Properties"], "hxAYFixSiteCell"),
            pair_cell("hxAYFixTransLbl", c["hxAYFixTransLbl"]["Properties"], "hxAYFixTrans", c["hxAYFixTrans"]["Properties"], "hxAYFixTransCell"),
        ],
    )

    p_fix_again = style_soft_btn(c["hxAYFixAgain"]["Properties"], height=32, radius=8)
    p_fix_again.update({"FillPortions": "=1", "Size": "=9", "Text": '="Re-read"'})
    p_fix_join = style_soft_btn(c["hxAYFixJoin"]["Properties"], height=32, radius=8)
    p_fix_join.update({"FillPortions": "=1", "Size": "=9", "Text": '="Join next"'})
    p_fix_add = style_soft_btn(c["hxAYFixAdd"]["Properties"], height=32, radius=8)
    p_fix_add.update({"FillPortions": "=1", "Size": "=9", "Text": '="+ Missed"'})
    p_fix_del = style_soft_btn(c["hxAYFixDel"]["Properties"], height=32, radius=8)
    p_fix_del.update({
        "BorderColor": '=ColorValue("#FECACA")',
        "Color": f'=ColorValue("{C_RED}")',
        "FillPortions": "=1",
        "HoverBorderColor": f'=ColorValue("{C_RED}")',
        "HoverColor": f'=ColorValue("{C_RED}")',
        "HoverFill": f'=ColorValue("{C_RED_SOFT}")',
        "Size": "=9",
        "Text": '="Remove"',
    })

    # Progressive disclosure toggle for raw OCR text (keeps side panel uncluttered!)
    fix_raw_tgl = make_ctrl(
        "Classic/Button@2.2.0",
        {
            "Align": "=Align.Left",
            "BorderColor": "=RGBA(0,0,0,0)",
            "BorderThickness": "=0",
            "Color": f'=ColorValue("{C_SUBTLE}")',
            "Fill": "=Color.Transparent",
            "FillPortions": "=0",
            "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
            "FocusedBorderThickness": "=1",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": "=FontWeight.Semibold",
            "Height": "=28",
            "HoverColor": f'=ColorValue("{C_INK}")',
            "HoverFill": f'=ColorValue("{C_WELL}")',
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "OnSelect": "=Set(varAriFixRawOn, !varAriFixRawOn)",
            "PaddingBottom": "=0",
            "PaddingLeft": "=4",
            "PaddingRight": "=8",
            "PaddingTop": "=0",
            "PressedColor": f'=ColorValue("{C_INK}")',
            "PressedFill": f'=ColorValue("{C_TRACK}")',
            "RadiusBottomLeft": "=6",
            "RadiusBottomRight": "=6",
            "RadiusTopLeft": "=6",
            "RadiusTopRight": "=6",
            "Size": "=9",
            "Text": '=If(varAriFixRawOn, "▾ Hide scanner text", "▸ Show scanner text")',
            "Visible": "=!IsBlank(LookUp(colAriRec, ID = varAriFix).ReadText)",
        },
    )

    p_fix_read_cap = strip_pos(c["hxAYFixReadCap"]["Properties"])
    p_fix_read_cap["Visible"] = "=false"

    p_fix_read_box = strip_pos(c["hxAYFixReadBox"]["Properties"])
    p_fix_read_box.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "BorderThickness": "=1",
        "Fill": f'=ColorValue("{C_WELL}")',
        "Height": "=110",
        "RadiusBottomLeft": "=8",
        "RadiusBottomRight": "=8",
        "RadiusTopLeft": "=8",
        "RadiusTopRight": "=8",
        "Visible": "=Coalesce(varAriFixRawOn, false) && !IsBlank(LookUp(colAriRec, ID = varAriFix).ReadText)",
    })

    fix_inline = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=9",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=16",
            "PaddingLeft": "=20",
            "PaddingRight": "=20",
            "PaddingTop": "=14",
            "Visible": f"={has_fix}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAYFixNav",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=30", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=5", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"},
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxAYFixGap",
                            make_ctrl(
                                "Label@2.5.1",
                                {
                                    **strip_pos(c["hxAYFixGap"]["Properties"]),
                                    "Color": f'=ColorValue("{C_SUBTLE}")',
                                    "Font": "=Font.'Segoe UI'",
                                    "FontWeight": "=FontWeight.Semibold",
                                    "Height": "=24",
                                    "Size": "=9",
                                    "Text": fix_pos_text,
                                },
                            ),
                        ),
                        wrap("hxAYFixPrev", make_ctrl("Classic/Button@2.2.0", p_fix_prev)),
                        wrap("hxAYFixNext", make_ctrl("Classic/Button@2.2.0", p_fix_next)),
                        wrap("hxAYFixClose", make_ctrl("Classic/Button@2.2.0", p_fix_close)),
                    ],
                ),
            ),
            wrap("hxAYFixTop", make_ctrl("HtmlViewer@2.1.0", p_fix_top)),
            wrap("hxAYFixLightTable", fix_preview_well),
            wrap("hxAYFixRow1", fix_row1),
            wrap("hxAYFixRow2", fix_row2),
            wrap("hxAYFixRow3", fix_row3),
            wrap("hxAYFixSave", make_ctrl("Classic/Button@2.2.0", style_primary_btn({**c["hxAYFixSave"]["Properties"], "Text": '="Save details"'}, height=38, radius=8))),
            wrap(
                "hxAYFixActRow",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=32", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=6", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"},
                    variant="AutoLayout",
                    children=[
                        wrap("hxAYFixAgain", make_ctrl("Classic/Button@2.2.0", p_fix_again)),
                        wrap("hxAYFixJoin", make_ctrl("Classic/Button@2.2.0", p_fix_join)),
                        wrap("hxAYFixAdd", make_ctrl("Classic/Button@2.2.0", p_fix_add)),
                        wrap("hxAYFixDel", make_ctrl("Classic/Button@2.2.0", p_fix_del)),
                    ],
                ),
            ),
            wrap("hxAYFixRawTgl", fix_raw_tgl),
            wrap("hxAYFixReadCap", make_ctrl("HtmlViewer@2.1.0", p_fix_read_cap)),
            wrap(
                "hxAYFixReadBox",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    p_fix_read_box,
                    variant="AutoLayout",
                    children=[wrap("hxAYFixRead", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYFixRead"]["Properties"])))],
                ),
            ),
        ],
    )

    # --- Panel 2: Inline Line Evidence Inspector (hxAYDrawer) ---
    line_pool_expr = (
        'With({l: LookUp(colAriLines, ID = varAriLine), '
        'sp: Sort(ForAll(colAriLines As x, {ID: x.ID, ReceiptId: x.ReceiptId, Ord: Coalesce(x.RowNo, 0) * 1000000 + x.ID}), Ord, SortOrder.Ascending)}, '
        'With({ck: Coalesce(l.RowNo, 0) * 1000000 + l.ID}, '
    )

    draw_prev_btn = make_ctrl(
        "Classic/Button@2.2.0",
        style_soft_btn(
            {
                "DisplayMode": "=If(IsBlank(varAriBusy) && CountRows(colAriLines) > 1, DisplayMode.Edit, DisplayMode.Disabled)",
                "FillPortions": "=0",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": (
                    '=' + line_pool_expr +
                    'With({prv: Last(Filter(sp, Ord < ck))}, With({tgt: If(IsBlank(prv.ID), Last(sp), prv)}, '
                    'Set(varAriLine, tgt.ID); Set(varAriPickOn, false); Set(varAriRawOn, false); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false); '
                    'If(!IsBlank(varAriPrev), If(!(tgt.ReceiptId > 0), Set(varAriPrev, Blank()), '
                    'With({nr: LookUp(colAriRec, ID = tgt.ReceiptId), oldr: LookUp(colAriRec, ID = l.ReceiptId)}, '
                    'If(nr.DocId <> oldr.DocId, Set(varAriPrev, Blank()); Set(varAriPrevPdf, EndsWith(Lower(nr.FileName), ".pdf")); '
                    'With({g: G4xG8GetRequestDocument.Run(nr.DocId)}, Set(varAriPrev, "data:" & If(varAriPrevPdf, "application/pdf", Coalesce(g.contenttype, "image/jpeg")) & ";base64," & g.content))))))))))'
                ),
                "PaddingBottom": "=0",
                "PaddingLeft": "=0",
                "PaddingRight": "=0",
                "PaddingTop": "=0",
                "Size": "=10.5",
                "Text": '="‹"',
                "Tooltip": '="Previous line"',
                "Width": "=30",
            },
            height=28,
            radius=7,
        ),
    )

    draw_next_btn = make_ctrl(
        "Classic/Button@2.2.0",
        style_soft_btn(
            {
                "DisplayMode": "=If(IsBlank(varAriBusy) && CountRows(colAriLines) > 1, DisplayMode.Edit, DisplayMode.Disabled)",
                "FillPortions": "=0",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": (
                    '=' + line_pool_expr +
                    'With({nxt: First(Filter(sp, Ord > ck))}, With({tgt: If(IsBlank(nxt.ID), First(sp), nxt)}, '
                    'Set(varAriLine, tgt.ID); Set(varAriPickOn, false); Set(varAriRawOn, false); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false); '
                    'If(!IsBlank(varAriPrev), If(!(tgt.ReceiptId > 0), Set(varAriPrev, Blank()), '
                    'With({nr: LookUp(colAriRec, ID = tgt.ReceiptId), oldr: LookUp(colAriRec, ID = l.ReceiptId)}, '
                    'If(nr.DocId <> oldr.DocId, Set(varAriPrev, Blank()); Set(varAriPrevPdf, EndsWith(Lower(nr.FileName), ".pdf")); '
                    'With({g: G4xG8GetRequestDocument.Run(nr.DocId)}, Set(varAriPrev, "data:" & If(varAriPrevPdf, "application/pdf", Coalesce(g.contenttype, "image/jpeg")) & ";base64," & g.content))))))))))'
                ),
                "PaddingBottom": "=0",
                "PaddingLeft": "=0",
                "PaddingRight": "=0",
                "PaddingTop": "=0",
                "Size": "=10.5",
                "Text": '="›"',
                "Tooltip": '="Next line"',
                "Width": "=30",
            },
            height=28,
            radius=7,
        ),
    )

    has_line_thumb = 'IsBlank(varAriPrev) && IsMatch(Coalesce(LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId).Pic, ""), "^\\d+x\\d+;.*")'
    p_draw_pic = strip_pos(c["hxAYPic"]["Properties"])
    p_draw_pic.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "BorderThickness": "=1",
        "Fill": f'=ColorValue("{C_CARD}")',
        "Height": f"=If({has_line_thumb}, 190, 0)",
        "ImagePosition": "=ImagePosition.Fit",
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "OnSelect": '=Set(varAriZoom, 1.4); With({p: Coalesce(LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId).Pic, "")}, If(IsMatch(p, "^\\d+x\\d+;.*"), Set(varAriPrevPdf, false); Set(varAriPrev, "data:image/png;base64," & Last(Split(p, ";")).Value)))',
        "Visible": f"={has_line_thumb}",
    })
    p_draw_pic.pop("Width", None)
    p_draw_pic.pop("AlignInContainer", None)

    p_no_pic = strip_pos(c["hxAYNoPic"]["Properties"])
    p_no_pic["Visible"] = f'=IsBlank(varAriPrev) && ({p_no_pic["Visible"].lstrip("=")})'

    p_draw_view = style_soft_btn(c["hxAYView"]["Properties"], height=36, radius=8)
    p_draw_view.update({
        "BorderColor": f'=If(IsBlank(varAriPrev), ColorValue("{C_TEAL_BDR}"), ColorValue("{C_INPUT_BDR}"))',
        "Color": f'=If(IsBlank(varAriPrev), ColorValue("{C_TEAL}"), ColorValue("{C_INK}"))',
        "Fill": f'=If(IsBlank(varAriPrev), ColorValue("{C_TEAL_SOFT}"), ColorValue("{C_TRACK}"))',
        "FontWeight": "=FontWeight.Semibold",
        "HoverBorderColor": f'=ColorValue("{C_TEAL}")',
        "HoverColor": f'=ColorValue("{C_TEAL_DARK}")',
        "HoverFill": f'=ColorValue("{C_TEAL_SOFT}")',
        "OnSelect": (
            '=If(!IsBlank(varAriPrev), Set(varAriPrev, Blank()), '
            'Set(varAriZoom, 1.4); With({r: LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId)}, '
            'Set(varAriPrev, Blank()); Set(varAriPrevPdf, EndsWith(Lower(r.FileName), ".pdf")); '
            'With({g: G4xG8GetRequestDocument.Run(r.DocId)}, '
            'Set(varAriPrev, "data:" & If(varAriPrevPdf, "application/pdf", Coalesce(g.contenttype, "image/jpeg")) & ";base64," & g.content))))'
        ),
        "Size": "=9.5",
        "Text": '=If(IsBlank(varAriPrev), "⤢  View full page beside panel", "←  Hide full page (back to list)")',
    })

    draw_well = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_WELL}")',
            "FillPortions": "=0",
            "Height": f'=If(!IsBlank(varAriPrev), 76, {has_line_thumb}, 280, 148)',
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=6",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=8",
            "PaddingLeft": "=10",
            "PaddingRight": "=10",
            "PaddingTop": "=8",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
            "Visible": "=LookUp(colAriLines, ID = varAriLine).ReceiptId > 0",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYPicCap", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYPicCap"]["Properties"]))),
            wrap("hxAYPic", make_ctrl("Image@2.2.3", p_draw_pic)),
            wrap("hxAYNoPic", make_ctrl("HtmlViewer@2.1.0", p_no_pic)),
            wrap("hxAYView", make_ctrl("Classic/Button@2.2.0", p_draw_view)),
        ],
    )

    p_detail = strip_pos(c["hxAYDetail"]["Properties"])
    p_detail["HtmlText"] = f"""=With({{l: LookUp(colAriLines, ID = varAriLine), r: LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId)}},
"<div style='font-family:Segoe UI,sans-serif;color:{C_INK};line-height:1.4;font-variant-numeric:tabular-nums'>" &
"<div style='font-size:16px;font-weight:700'>" & Switch(l.Status, "Check", If(r.Kind = "Declaration", "Confirm stat dec match", "Confirm fuel receipt"), "Missing", "Missing receipt", "Declaration", "Stat dec #" & l.ReceiptNo, "Receipt #" & l.ReceiptNo) & "</div>" &
"<div style='font-size:12.5px;color:{C_MUTED};margin-top:2px'>" & l.TransDate & " · <b style='color:{C_INK}'>" & Text(l.Gross, "$#,##0.00", "en-US") & "</b> · " & Text(l.Litres, "0.0", "en-US") & " L · Veh " & l.VehicleUnit & "</div>" &
"<div style='font-size:12px;color:{C_MUTED};margin-top:1px'>" & Substitute(Substitute(Substitute(l.Supplier & ", " & l.Location, "&", "&amp;"), "<", "&lt;"), ">", "&gt;") & "</div></div>")"""

    p_ask = strip_pos(c["hxAYAsk"]["Properties"])
    p_ask["HtmlText"] = f"""=With({{l: LookUp(colAriLines, ID = varAriLine), r: LookUp(colAriRec, ID = LookUp(colAriLines, ID = varAriLine).ReceiptId)}},
"<div style='font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_INK};line-height:1.45;font-variant-numeric:tabular-nums'>" &
Switch(l.Status,
 "Check", "<div style='padding:8px 10px;border-radius:8px;background:{C_BLUE_SOFT};border:1px solid #BFDBFE;color:{C_INK}'><b>Please verify:</b> " & If(!("date" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value) && "date~" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value, "date is close", !("date" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value), "date not found on receipt", l.MatchScore - IfError(Value(Last(Split(Coalesce(l.MatchEvidence, ""), "next best ")).Value), 0) < 4, "another receipt looks close", "partial field match") & ".</div>",
 "Missing", "<div style='padding:8px 10px;border-radius:8px;background:{C_AMBER_SOFT};border:1px solid #FDE68A;color:{C_AMBER}'>No receipt linked yet. Upload a receipt or pick one below.</div>",
 "<div style='padding:8px 10px;border-radius:8px;background:{C_GREEN_SOFT};border:1px solid #A7F3D0;color:{C_GREEN}'>" & If(!IsBlank(l.ConfirmedByEmail), "Confirmed by " & Substitute(Substitute(Substitute(Coalesce(LookUp(colPeople, Lower(Email) = Lower(l.ConfirmedByEmail)).Title, l.ConfirmedByEmail), "&", "&amp;"), "<", "&lt;"), ">", "&gt;"), "Matched automatically.") & "</div>") &
If(l.ReceiptId > 0 && !("picked by hand" in Split(Coalesce(First(Split(Coalesce(l.MatchEvidence, ""), " · ")).Value, ""), "+").Value),
 "<table style='width:100%;border-collapse:collapse;font-size:12px;margin-top:10px;border:1px solid {C_BORDER};border-radius:8px'>" &
 "<tr style='background:{C_WELL};color:{C_MUTED};font-size:11px;font-weight:600'><td style='padding:6px 8px'>Field</td><td style='padding:6px 8px'>Sheet</td><td style='padding:6px 8px'>Receipt</td></tr>" &
 "<tr style='border-top:1px solid {C_TRACK}'><td style='padding:5px 8px;color:{C_MUTED}'>Amount</td><td style='padding:5px 8px;font-weight:600'>" & Text(l.Gross, "$#,##0.00", "en-US") & "</td><td style='padding:5px 8px'>" & If(IsBlank(r.RTotal), "—", Text(r.RTotal, "$#,##0.00", "en-US")) & "</td></tr>" &
 "<tr style='border-top:1px solid {C_TRACK}'><td style='padding:5px 8px;color:{C_MUTED}'>Date</td><td style='padding:5px 8px;font-weight:600'>" & l.TransDate & "</td><td style='padding:5px 8px'>" & Coalesce(r.RDate, "—") & "</td></tr>" &
 "<tr style='border-top:1px solid {C_TRACK}'><td style='padding:5px 8px;color:{C_MUTED}'>Litres</td><td style='padding:5px 8px'>" & Text(l.Litres, "0.0", "en-US") & " L</td><td style='padding:5px 8px'>" & If(IsBlank(r.RLitres), "—", Text(r.RLitres, "0.000", "en-US") & " L") & "</td></tr>" &
 "<tr style='border-top:1px solid {C_TRACK}'><td style='padding:5px 8px;color:{C_MUTED}'>Card</td><td style='padding:5px 8px'>…" & l.CardLast4 & "</td><td style='padding:5px 8px'>" & If(IsBlank(r.RCard), "—", "…" & r.RCard) & "</td></tr></table>",
 l.ReceiptId > 0, "<div style='margin-top:6px;font-size:11.5px;color:{C_MUTED}'>Picked manually.</div>", "") & "</div>")"""

    p_yes2 = style_primary_btn(c["hxAYYes2"]["Properties"], height=36, radius=8)
    p_yes2.update({"FillPortions": "=1", "Size": "=9.5", "Text": '="Confirm match"'})
    p_no2 = style_soft_btn(c["hxAYNo2"]["Properties"], height=36, radius=8)
    p_no2.update({"FillPortions": "=1", "Size": "=9.5", "Text": '="Different receipt"'})

    verdict_row = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=36", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=8", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Visible": '=LookUp(colAriLines, ID = varAriLine).Status = "Check" && LookUp(colAriBills, ID = varAriBill).Status = "Open"'},
        variant="AutoLayout",
        children=[
            wrap("hxAYYes2", make_ctrl("Classic/Button@2.2.0", p_yes2)),
            wrap("hxAYNo2", make_ctrl("Classic/Button@2.2.0", p_no2)),
        ],
    )

    p_pick_tgl = strip_pos(c["hxAYPickTgl"]["Properties"])
    p_pick_tgl.update({"Color": f'=ColorValue("{C_TEAL}")', "Fill": "=Color.Transparent", "Font": "=Font.'Segoe UI'", "HoverColor": f'=ColorValue("{C_TEAL_DARK}")', "HoverFill": f'=ColorValue("{C_TEAL_SOFT}")', "Size": "=9.5"})
    p_raw_tgl = strip_pos(c["hxAYRawTgl"]["Properties"])
    p_raw_tgl.update({"Color": f'=ColorValue("{C_SUBTLE}")', "Fill": "=Color.Transparent", "Font": "=Font.'Segoe UI'", "HoverColor": f'=ColorValue("{C_INK}")', "HoverFill": f'=ColorValue("{C_WELL}")', "Size": "=9"})
    p_pick_use = style_soft_btn(c["hxAYPickUse"]["Properties"], height=32, radius=8)
    p_pick_use["X"] = c["hxAYPickUse"]["Properties"]["X"]
    p_pick_use["Y"] = c["hxAYPickUse"]["Properties"]["Y"]

    p_drawer_close = {
        k: v
        for k, v in style_soft_btn(
            {
                **c["hxAYDrawerClose"]["Properties"],
                "OnSelect": c["hxAYDrawerClose"]["Properties"]["OnSelect"].rstrip(" ;") + "; Set(varAriPrev, Blank())",
                "Text": '="✕"',
                "Width": "=30",
                "Size": "=10",
            },
            height=28,
            radius=7,
        ).items()
        if k != "AlignInContainer"
    }

    drawer_inline = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=18",
            "PaddingLeft": "=20",
            "PaddingRight": "=20",
            "PaddingTop": "=14",
            "Visible": f"={has_line}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAYDrawNav",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=30", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=5", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"},
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxAYDrawEyebrow",
                            make_ctrl(
                                "Label@2.5.1",
                                {
                                    "Color": f'=ColorValue("{C_SUBTLE}")',
                                    "FillPortions": "=1",
                                    "Font": "=Font.'Segoe UI'",
                                    "FontWeight": "=FontWeight.Semibold",
                                    "Height": "=24",
                                    "LayoutMinHeight": "=0",
                                    "LayoutMinWidth": "=0",
                                    "Size": "=9",
                                    "Text": '=' + line_pool_expr + '"Line " & CountRows(Filter(sp, Ord <= ck)) & " of " & CountRows(sp)))',
                                },
                            ),
                        ),
                        wrap("hxAYDrawPrev", draw_prev_btn),
                        wrap("hxAYDrawNext", draw_next_btn),
                        wrap("hxAYDrawerClose", make_ctrl("Classic/Button@2.2.0", p_drawer_close)),
                    ],
                ),
            ),
            wrap("hxAYDetail", make_ctrl("HtmlViewer@2.1.0", p_detail)),
            wrap("hxAYDrawLeft", draw_well),
            wrap("hxAYAsk", make_ctrl("HtmlViewer@2.1.0", p_ask)),
            wrap("hxAYVerdictRow", verdict_row),
            wrap("hxAYUnmatch", make_ctrl("Classic/Button@2.2.0", style_soft_btn(c["hxAYUnmatch"]["Properties"], height=34, radius=8))),
            wrap("hxAYPickTgl", make_ctrl("Classic/Button@2.2.0", p_pick_tgl)),
            wrap("hxAYPickLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYPickLbl"]["Properties"]))),
            wrap(
                "hxAYPickGal",
                make_ctrl(
                    "Gallery@2.15.0",
                    strip_pos(c["hxAYPickGal"]["Properties"]),
                    variant="Vertical",
                    children=[
                        wrap("hxAYPickPic", make_ctrl("Image@2.2.3", c["hxAYPickPic"]["Properties"])),
                        wrap("hxAYPickTxt", make_ctrl("HtmlViewer@2.1.0", c["hxAYPickTxt"]["Properties"])),
                        wrap("hxAYPickUse", make_ctrl("Classic/Button@2.2.0", p_pick_use)),
                    ],
                ),
            ),
            wrap("hxAYGsrLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYGsrLbl"]["Properties"]))),
            wrap("hxAYGsrName", make_ctrl("Classic/TextInput@2.3.2", style_clean_input(c["hxAYGsrName"]["Properties"], height=36, radius=8))),
            wrap("hxAYGsrDate", make_ctrl("Classic/TextInput@2.3.2", style_clean_input(c["hxAYGsrDate"]["Properties"], height=36, radius=8))),
            wrap("hxAYGsrSave", make_ctrl("Classic/Button@2.2.0", style_soft_btn(c["hxAYGsrSave"]["Properties"], height=36, radius=8))),
            wrap("hxAYRawTgl", make_ctrl("Classic/Button@2.2.0", p_raw_tgl)),
            wrap("hxAYRaw", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYRaw"]["Properties"]))),
            wrap("hxAYEdit", make_ctrl("Classic/Button@2.2.0", style_soft_btn({**c["hxAYEdit"]["Properties"], "OnSelect": c["hxAYEdit"]["Properties"]["OnSelect"].rstrip(" ;") + "; Set(varAriFixRawOn, false)"}, height=36, radius=8))),
        ],
    )

    # --- Panel 3: Clean Idle Card with Custom Vector Illustration ---
    idle_svg = make_ctrl(
        "Image@2.2.3",
        {
            "FillPortions": "=0",
            "Height": "=96",
            "Image": svg_img_formula(
                f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 96' width='120' height='96'>"
                f"<circle cx='60' cy='48' r='42' fill='{C_TEAL_SOFT}'/>"
                f"<rect x='34' y='16' width='44' height='58' rx='7' fill='#FFFFFF' stroke='{C_INPUT_BDR}' stroke-width='1.5'/>"
                f"<path d='M43 30h24M43 39h18M43 48h22M43 57h12' stroke='#CBD5E1' stroke-width='2.4' stroke-linecap='round'/>"
                f"<rect x='43' y='28' width='10' height='4' rx='2' fill='{C_TEAL}'/>"
                f"<circle cx='78' cy='62' r='14' fill='#FFFFFF' stroke='{C_TEAL}' stroke-width='2.2'/>"
                f"<path d='M73 62.2l3.4 3.4 6.6-6.8' fill='none' stroke='{C_TEAL}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/>"
                f"</svg>"
            ),
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=120",
        },
    )

    idle_txt_formula = f"""=With({{b: LookUp(colAriBills, ID = varAriBill), chk: CountRows(Filter(colAriLines, Status = "Check")), miss: CountRows(Filter(colAriLines, !(ReceiptId > 0))), recs: Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]))}},
With({{rq: CountRows(recs), nd: CountRows(Filter(recs, Status = "Failed" || Status = "Rejected" || IsBlank(RTotal) || IsBlank(RDate)))}},
"<div style='text-align:center;font-family:Segoe UI,sans-serif;color:{C_INK}'>" &
"<div style='font-size:18px;font-weight:700;line-height:1.25'>" &
If(chk > 0, chk & If(chk = 1, " match to confirm", " matches to confirm"),
   miss > 0, miss & If(miss = 1, " line missing a receipt", " lines missing receipts"),
   nd > 0, nd & If(nd = 1, " receipt needs details", " receipts need details"),
   rq > 0, "All queued receipts are ready",
   !IsBlank(b.ID), "Everything looks covered",
   "Ready when you are") & "</div>" &
"<div style='font-size:13px;color:{C_MUTED};line-height:1.5;margin-top:6px'>" &
If(chk > 0, "Pick a line on the left or start with the next match below.",
   nd > 0, "Open the next incomplete receipt to view its PDF on the left while typing details here.",
   rq > 0, "Drop the monthly card-system activity sheet in Upload to auto-match.",
   !IsBlank(b.ID), "Click any row on the left to inspect its receipt side-by-side.",
   "Upload fuel receipts or an activity sheet to get started.") & "</div></div>"))"""

    next_btn = make_ctrl(
        "Classic/Button@2.2.0",
        style_primary_btn(
            {
                "FillPortions": "=0",
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "OnSelect": (
                    '=With({chk: First(Sort(Filter(colAriLines, Status = "Check"), RowNo)), '
                    'miss: First(Sort(Filter(colAriLines, !(ReceiptId > 0)), RowNo)), '
                    'nd: First(Sort(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"]) && (Status = "Failed" || Status = "Rejected" || IsBlank(RTotal) || IsBlank(RDate))), Coalesce(RDate, "9999") & Text(ID, "0000000"), SortOrder.Ascending)), '
                    'anyr: First(Sort(Filter(colAriRec, !(ReceiptNo > 0) && !(Status in ["Removed", "Skipped"]) && !(Kind in ["Sheet", "Invoice"])), Coalesce(RDate, "9999") & Text(ID, "0000000"), SortOrder.Ascending)), '
                    'anyl: First(Sort(colAriLines, RowNo))}, '
                    'Set(varAriFixRawOn, false); '
                    'If(!IsBlank(chk.ID), Set(varAriFix, Blank()); Set(varAriLine, chk.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false), '
                    '!IsBlank(miss.ID), Set(varAriFix, Blank()); Set(varAriLine, miss.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false), '
                    '!IsBlank(nd.ID), Set(varAriLine, Blank()); Set(varAriFix, nd.ID); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false), '
                    '!IsBlank(anyr.ID), Set(varAriLine, Blank()); Set(varAriFix, anyr.ID); Set(varAriFixRst, false); Set(varAriFixRst, true); Set(varAriFixRst, false), '
                    '!IsBlank(anyl.ID), Set(varAriFix, Blank()); Set(varAriLine, anyl.ID); Set(varAriRst, false); Set(varAriRst, true); Set(varAriRst, false), '
                    'Set(varAriSimpleMode, "intake")))'
                ),
                "PaddingBottom": "=0",
                "PaddingTop": "=0",
                "Size": "=10",
                "Text": f'=If({has_ledger_content}, "Review next item →", "Upload files →")',
                "Width": "=210",
            },
            height=40,
            radius=9,
        ),
    )

    p_go_upload = style_soft_btn(
        {
            "FillPortions": "=0",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "OnSelect": '=Set(varAriPrev, Blank()); Set(varAriSimpleMode, "intake")',
            "PaddingBottom": "=0",
            "PaddingTop": "=0",
            "Size": "=9.5",
            "Text": '="Or upload new files"',
            "Visible": f"={has_ledger_content}",
            "Width": "=170",
        },
        height=34,
        radius=8,
    )
    p_go_upload.update({
        "BorderColor": "=RGBA(0,0,0,0)",
        "BorderThickness": "=0",
        "Color": f'=ColorValue("{C_TEAL}")',
        "Fill": "=RGBA(0,0,0,0)",
        "FontWeight": "=FontWeight.Semibold",
        "HoverBorderColor": "=RGBA(0,0,0,0)",
        "HoverColor": f'=ColorValue("{C_TEAL_DARK}")',
        "HoverFill": f'=ColorValue("{C_TEAL_SOFT}")',
        "PressedColor": f'=ColorValue("{C_TEAL_DARK}")',
        "PressedFill": f'=ColorValue("{C_TEAL_SOFT}")',
    })
    go_upload_link = make_ctrl("Classic/Button@2.2.0", p_go_upload)

    desk_idle = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=14",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=32",
            "PaddingLeft": "=32",
            "PaddingRight": "=32",
            "PaddingTop": "=32",
            "Visible": f"=!{has_fix} && !{has_line}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYIdleSvg", idle_svg),
            wrap(
                "hxAYIdleBrief",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "AutoHeight": "=true",
                        "FillPortions": "=0",
                        "HtmlText": idle_txt_formula,
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=360",
                    },
                ),
            ),
            wrap("hxAYNextTriage", next_btn),
            wrap("hxAYGoUpload", go_upload_link),
        ],
    )

    # Fixed 480px right side panel: leaves a spacious 830px left document/ledger stage!
    inspector_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.Light",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=0",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "RadiusBottomLeft": "=14",
            "RadiusBottomRight": "=14",
            "RadiusTopLeft": "=14",
            "RadiusTopRight": "=14",
            "Width": "=480",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYFix", fix_inline),
            wrap("hxAYDrawer", drawer_inline),
            wrap("hxAYDeskIdle", desk_idle),
        ],
    )

    mid_desk = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_BG}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=16",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=16",
            "PaddingLeft": "=20",
            "PaddingRight": "=20",
            "PaddingTop": "=16",
            "Visible": f"={in_ledger}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYMain", ledger_card),
            wrap("hxAYDocCard", doc_card),
            wrap("hxAYInspector", inspector_card),
        ],
    )

    # =========================================================================
    # 3. MODE 2 — AIRY DUAL UPLOAD CARDS WITH VECTOR SVGs (hxAYIntakeView)
    # =========================================================================
    up1_svg = make_ctrl(
        "Image@2.2.3",
        {
            "FillPortions": "=0",
            "Height": "=44",
            "Image": svg_img_formula(
                f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 44 44' width='44' height='44'>"
                f"<rect x='1' y='1' width='42' height='42' rx='11' fill='{C_TEAL_SOFT}' stroke='{C_TEAL_BDR}' stroke-width='1.2'/>"
                f"<rect x='13' y='10' width='18' height='24' rx='3' fill='#FFFFFF' stroke='{C_TEAL}' stroke-width='1.7'/>"
                f"<path d='M17 17h10M17 21.5h7M17 26h9' stroke='{C_TEAL}' stroke-width='1.6' stroke-linecap='round'/>"
                f"<circle cx='31' cy='30' r='6' fill='{C_TEAL}'/>"
                f"<path d='M31 27.3v5.4M28.3 30h5.4' stroke='#FFFFFF' stroke-width='1.7' stroke-linecap='round'/>"
                f"</svg>"
            ),
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=44",
        },
    )

    up2_svg = make_ctrl(
        "Image@2.2.3",
        {
            "FillPortions": "=0",
            "Height": "=44",
            "Image": svg_img_formula(
                f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 44 44' width='44' height='44'>"
                f"<rect x='1' y='1' width='42' height='42' rx='11' fill='{C_BLUE_SOFT}' stroke='#BFDBFE' stroke-width='1.2'/>"
                f"<rect x='11' y='11' width='22' height='22' rx='3.5' fill='#FFFFFF' stroke='{C_BLUE}' stroke-width='1.7'/>"
                f"<path d='M11 17.5h22M18.5 17.5V33M11 25h22' stroke='{C_BLUE}' stroke-width='1.4'/>"
                f"<rect x='12' y='12' width='20' height='5' rx='2' fill='#DBEAFE'/>"
                f"</svg>"
            ),
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=44",
        },
    )

    p_up_head = strip_pos(c["hxAYUpHead"]["Properties"])
    p_up_head.update({
        "FillPortions": "=1",
        "HtmlText": (
            f"=\"<div style='font-family:Segoe UI,sans-serif;color:{C_INK}'>"
            f"<div style='font-size:17px;font-weight:700'>Receipts &amp; stat decs</div>"
            f"<div style='font-size:12.5px;color:{C_MUTED};margin-top:3px;line-height:1.4'>Scanned PDFs or phone photos, up to 20 pages. Side-by-side receipts split automatically.</div></div>\""
        ),
    })

    up1_hdr = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=62", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=14", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"},
        variant="AutoLayout",
        children=[
            wrap("hxAYUp1Svg", up1_svg),
            wrap("hxAYUpHead", make_ctrl("HtmlViewer@2.1.0", p_up_head)),
        ],
    )

    p_gsr_lbl = strip_pos(c["hxAYGsrLblBy"]["Properties"])
    p_gsr_lbl.update({
        "Height": "=18",
        "HtmlText": f"=\"<div style='font-family:Segoe UI,sans-serif;font-size:12px;font-weight:600;color:{C_MUTED}'>Goods &amp; Services Receiver (applied to dropped receipts)</div>\"",
    })
    p_gsr_by = style_clean_input(c["hxAYGsrBy"]["Properties"], height=36, radius=8)
    p_gsr_note = strip_pos(c["hxAYGsrByNote"]["Properties"])
    p_gsr_note["HtmlText"] = f"=\"<div style='font-family:Segoe UI,sans-serif;font-size:11.5px;color:{C_SUBTLE}'>Dated with each receipt's fuel date; stat decs receive no GSR.</div>\""

    p_up = strip_pos(c["hxAYUp"]["Properties"])
    p_up.update({"BorderColor": f'=ColorValue("{C_INPUT_BDR}")', "LayoutMinHeight": "=140"})

    station_receipts = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.Light",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=12",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=20",
            "PaddingLeft": "=22",
            "PaddingRight": "=22",
            "PaddingTop": "=20",
            "RadiusBottomLeft": "=16",
            "RadiusBottomRight": "=16",
            "RadiusTopLeft": "=16",
            "RadiusTopRight": "=16",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYUp1Hdr", up1_hdr),
            wrap("hxAYGsrLblBy", make_ctrl("HtmlViewer@2.1.0", p_gsr_lbl)),
            wrap("hxAYGsrBy", make_ctrl("Classic/TextInput@2.3.2", p_gsr_by)),
            wrap("hxAYGsrByNote", make_ctrl("HtmlViewer@2.1.0", p_gsr_note)),
            wrap("hxAYUp", make_ctrl("ModernAttachments@1.4.0", p_up)),
            wrap("hxAYUpCount", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYUpCount"]["Properties"]))),
        ],
    )

    p_ups_head = strip_pos(c["hxAYUpSHead"]["Properties"])
    p_ups_head.update({
        "FillPortions": "=1",
        "HtmlText": (
            f"=\"<div style='font-family:Segoe UI,sans-serif;color:{C_INK}'>"
            f"<div style='font-size:17px;font-weight:700'>Activity sheet &amp; invoice</div>"
            f"<div style='font-size:12.5px;color:{C_MUTED};margin-top:3px;line-height:1.4'>Digital PDF from the card system (SHEET-…) or ARI invoice PDF (INVOICE-…).</div></div>\""
        ),
    })

    up2_hdr = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "Height": "=62", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=14", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"},
        variant="AutoLayout",
        children=[
            wrap("hxAYUp2Svg", up2_svg),
            wrap("hxAYUpSHead", make_ctrl("HtmlViewer@2.1.0", p_ups_head)),
        ],
    )

    p_ups = strip_pos(c["hxAYUpS"]["Properties"])
    p_ups.update({"BorderColor": f'=ColorValue("{C_INPUT_BDR}")', "LayoutMinHeight": "=160"})

    station_sheet = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.Light",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=12",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=20",
            "PaddingLeft": "=22",
            "PaddingRight": "=22",
            "PaddingTop": "=20",
            "RadiusBottomLeft": "=16",
            "RadiusBottomRight": "=16",
            "RadiusTopLeft": "=16",
            "RadiusTopRight": "=16",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYUp2Hdr", up2_hdr),
            wrap("hxAYUpS", make_ctrl("ModernAttachments@1.4.0", p_ups)),
            wrap("hxAYSheetInfo", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYSheetInfo"]["Properties"]))),
        ],
    )

    intake_stations = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=1", "LayoutAlignItems": "=LayoutAlignItems.Stretch", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=20", "LayoutMinHeight": "=360", "LayoutMinWidth": "=0"},
        variant="AutoLayout",
        children=[
            wrap("hxAYDrop", station_receipts),
            wrap("hxAYDropS", station_sheet),
        ],
    )

    intake_view = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_BG}")',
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
            "PaddingTop": "=22",
            "Visible": f"={in_intake}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYIntakeStations", intake_stations),
            wrap("hxAYLast", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYLast"]["Properties"]))),
        ],
    )

    # =========================================================================
    # 4. MODE 3 — TACTILE VECTOR FOLDER ARCHIVE (hxAYMonthsView)
    # =========================================================================
    p_bills = strip_pos(c["hxAYBills"]["Properties"])
    p_bills.update({
        "FillPortions": "=1",
        "ShowScrollbar": "=true",
        "TemplatePadding": "=10",
        "TemplateSize": "=136",
        "Visible": "=!IsEmpty(colAriBills)",
        "WrapCount": "=3",
    })
    p_bills.pop("Height", None)

    bill_folder_svg = f"""=With({{
    bg: Switch(ThisItem.Status, "Paid", "{C_GREEN_SOFT}", "Section 34 signed", "{C_BLUE_SOFT}", "Locked", "{C_TEAL_SOFT}", "{C_TRACK}"),
    fg: Switch(ThisItem.Status, "Paid", "{C_GREEN}", "Section 34 signed", "{C_BLUE}", "Locked", "{C_TEAL}", "{C_MUTED}")
}},
"data:image/svg+xml;utf8," & EncodeUrl(
"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 42 36' width='42' height='36'>" &
"<path d='M3 9a4 4 0 0 1 4-4h9l3.5 4H35a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9z' fill='" & bg & "' stroke='" & fg & "' stroke-width='1.7' stroke-linejoin='round'/>" &
"<path d='M3 13h36' stroke='" & fg & "' stroke-width='1.2' opacity='0.4'/>" &
"</svg>"))"""

    bill_icon = make_ctrl(
        "Image@2.2.3",
        {"Height": "=36", "Image": bill_folder_svg, "ImagePosition": "=ImagePosition.Fit", "Width": "=42", "X": "=18", "Y": "=20"},
    )

    p_bill_row = strip_pos(c["hxAYBillRow"]["Properties"])
    p_bill_row.update({
        "Height": "=120",
        "X": "=0",
        "Y": "=0",
        "HtmlText": f"""=With({{sel: ThisItem.ID = varAriBill}},
"<div style='font-family:Segoe UI,sans-serif;height:118px;box-sizing:border-box;background:{C_CARD};border:1px solid " & If(sel, "{C_TEAL}", "{C_BORDER}") & ";border-radius:14px;padding:18px 18px 16px 72px'>" &
"<div style='font-size:16px;font-weight:700;color:{C_INK}'>" & IfError(Text(DateValue(ThisItem.BillMonth & "-01"), "MMMM yyyy", "en-US"), ThisItem.BillMonth) & "</div>" &
"<div style='font-size:13.5px;font-weight:600;color:{C_INK};margin-top:6px;font-variant-numeric:tabular-nums'>" & Text(Coalesce(ThisItem.GrossTotal, 0), "$#,##0.00", "en-US") & " <span style='font-weight:400;font-size:12px;color:{C_MUTED}'>· " & Coalesce(ThisItem.Lines, 0) & " lines</span></div>" &
"<div style='font-size:11.5px;font-weight:600;margin-top:8px;color:" & Switch(ThisItem.Status, "Paid", "{C_GREEN}'>Paid", "Section 34 signed", "{C_BLUE}'>Section 34 signed", "Locked", "{C_TEAL}'>Pack ready", "{C_MUTED}'>Open") & "</div></div>")""",
    })

    p_bill_hit = strip_pos(c["hxAYBillHit"]["Properties"])
    p_bill_hit.update({
        "Height": "=120",
        "HoverFill": "=RGBA(15, 118, 110, 0.04)",
        "OnSelect": c["hxAYBillHit"]["Properties"]["OnSelect"].rstrip(" ;") + '; Set(varAriPrev, Blank()); Set(varAriSimpleMode, "ledger")',
        "PressedFill": "=RGBA(15, 118, 110, 0.08)",
        "RadiusBottomLeft": "=14",
        "RadiusBottomRight": "=14",
        "RadiusTopLeft": "=14",
        "RadiusTopRight": "=14",
        "X": "=0",
        "Y": "=0",
    })

    months_empty_svg = make_ctrl(
        "Image@2.2.3",
        {
            "FillPortions": "=0",
            "Height": "=80",
            "Image": svg_img_formula(
                f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 80' width='96' height='80'>"
                f"<ellipse cx='48' cy='70' rx='32' ry='5' fill='#E2E8F0'/>"
                f"<path d='M16 24a6 6 0 0 1 6-6h18l6 7h28a6 6 0 0 1 6 6v30a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V24z' fill='#FFFFFF' stroke='{C_INPUT_BDR}' stroke-width='2' stroke-linejoin='round'/>"
                f"<path d='M16 32h64' stroke='{C_BORDER}' stroke-width='1.5'/>"
                f"<circle cx='48' cy='49' r='9' fill='{C_TEAL_SOFT}' stroke='{C_TEAL}' stroke-width='1.8'/>"
                f"<path d='M48 45v8M44 49h8' stroke='{C_TEAL}' stroke-width='1.8' stroke-linecap='round'/>"
                f"</svg>"
            ),
            "ImagePosition": "=ImagePosition.Fit",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Width": "=96",
        },
    )

    months_empty = make_ctrl(
        "GroupContainer@1.5.0",
        {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=1", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Vertical", "LayoutGap": "=12", "LayoutJustifyContent": "=LayoutJustifyContent.Center", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Visible": "=IsEmpty(colAriBills)"},
        variant="AutoLayout",
        children=[
            wrap("hxAYMonthsEmptySvg", months_empty_svg),
            wrap(
                "hxAYMonthsEmptyTxt",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "AutoHeight": "=true",
                        "FillPortions": "=0",
                        "HtmlText": f"=\"<div style='text-align:center;font-family:Segoe UI,sans-serif'><div style='font-size:18px;font-weight:700;color:{C_INK}'>No months yet</div><div style='font-size:13px;color:{C_MUTED};margin-top:6px;line-height:1.45'>Upload your monthly ARI activity sheet PDF to create the first month folder.</div></div>\"",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=460",
                    },
                ),
            ),
            wrap(
                "hxAYMonthsGoUp",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_primary_btn({"FillPortions": "=0", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "OnSelect": '=Set(varAriSimpleMode, "intake")', "PaddingBottom": "=0", "PaddingTop": "=0", "Size": "=10", "Text": '="Upload activity sheet"', "Width": "=178"}, height=38, radius=9),
                ),
            ),
        ],
    )

    months_view = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_BG}")',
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
                "hxAYBills",
                make_ctrl(
                    "Gallery@2.15.0",
                    p_bills,
                    variant="Vertical",
                    children=[
                        wrap("hxAYBillRow", make_ctrl("HtmlViewer@2.1.0", p_bill_row)),
                        wrap("hxAYBillIcon", bill_icon),
                        wrap("hxAYBillHit", make_ctrl("Classic/Button@2.2.0", p_bill_hit)),
                    ],
                ),
            ),
            wrap("hxAYMonthsEmpty", months_empty),
        ],
    )

    # =========================================================================
    # 5. FMC LOCKED PACK REVIEW (hxAYReview) & SIGNED DOSSIER (hxAYSigned)
    #    In Pack Review, "Wider PDF" toggles only the 88px page rail so Section 34
    #    side panel on the right is NEVER covered!
    # =========================================================================
    p_pack_view = style_soft_btn(c["hxAYPackView"]["Properties"], height=32, radius=8)
    p_pack_view.update({
        "Color": f'=ColorValue("{C_TEAL}")',
        "FontWeight": "=FontWeight.Semibold",
        "OnSelect": "=Set(varAriWidePack, !Coalesce(varAriWidePack, false))",
        "Size": "=9.5",
        "Text": '=If(Coalesce(varAriWidePack, false), "Show page strip", "⤢ Wider PDF")',
        "Tooltip": '="Expand PDF width without covering the Section 34 side panel"',
        "Width": "=126",
    })

    p_rail_row = strip_pos(c["hxAYRailRow"]["Properties"])
    p_rail_row["HtmlText"] = f"""=With({{k: Mid(ThisItem.Name, 6, 2), sel: ThisItem.ID = varAriPackDoc, ns: CountRows(Filter(colAriFiles, DocType = "ARI pack" && Mid(Name, 6, 2) = "00"))}},
"<div style='font-family:Segoe UI,sans-serif;height:106px;box-sizing:border-box;border-radius:8px;background:" & If(sel, "{C_TEAL_SOFT}", "{C_WELL}") & ";text-align:center;line-height:102px;font-size:12px;font-weight:700;color:" & If(sel, "{C_TEAL}", "{C_MUTED}") & ";border:" & If(sel, "2px solid {C_TEAL}", "1px solid {C_BORDER}") & "'>" & If(k = "00", "Sheet" & If(ns > 1, " " & Last(Split(Substitute(ThisItem.Name, ".pdf", ""), "-")).Value, ""), "(" & IfError(Text(Value(k)), k) & ")") & "</div>")"""

    pack_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.Light",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=360",
            "RadiusBottomLeft": "=14",
            "RadiusBottomRight": "=14",
            "RadiusTopLeft": "=14",
            "RadiusTopRight": "=14",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxAYPackHead",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {"DropShadow": "=DropShadow.None", "Fill": f'=ColorValue("{C_CARD}")', "FillPortions": "=0", "Height": "=52", "LayoutAlignItems": "=LayoutAlignItems.Center", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=12", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "PaddingLeft": "=16", "PaddingRight": "=16"},
                    variant="AutoLayout",
                    children=[
                        wrap("hxAYPackTitle", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYPackTitle"]["Properties"]))),
                        wrap("hxAYPackView", make_ctrl("Classic/Button@2.2.0", p_pack_view)),
                    ],
                ),
            ),
            wrap("hxAYPackRule", make_ctrl("Rectangle@2.3.0", {"Fill": f'=ColorValue("{C_TRACK}")', "FillPortions": "=0", "Height": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0"})),
            wrap(
                "hxAYPackBody",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=1", "LayoutAlignItems": "=LayoutAlignItems.Stretch", "LayoutDirection": "=LayoutDirection.Horizontal", "LayoutGap": "=12", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "PaddingBottom": "=12", "PaddingLeft": "=14", "PaddingRight": "=14", "PaddingTop": "=12"},
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxAYRail",
                            make_ctrl(
                                "Gallery@2.15.0",
                                {**strip_pos(c["hxAYRail"]["Properties"]), "Visible": "=!Coalesce(varAriWidePack, false)", "Width": "=88"},
                                variant="Vertical",
                                children=[
                                    wrap("hxAYRailRow", make_ctrl("HtmlViewer@2.1.0", p_rail_row)),
                                    wrap("hxAYRailHit", make_ctrl("Classic/Button@2.2.0", c["hxAYRailHit"]["Properties"])),
                                ],
                            ),
                        ),
                        wrap(
                            "hxAYPackBox",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                {"DropShadow": "=DropShadow.None", "Fill": f'=ColorValue("{C_WELL}")', "FillPortions": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "RadiusBottomLeft": "=10", "RadiusBottomRight": "=10", "RadiusTopLeft": "=10", "RadiusTopRight": "=10"},
                                variant="ManualLayout",
                                children=[wrap("hxAYPackWait", make_ctrl("HtmlViewer@2.1.0", c["hxAYPackWait"]["Properties"]))],
                            ),
                        ),
                    ],
                ),
            ),
        ],
    )

    fc_children = [
        wrap(name, make_ctrl("Classic/TextInput@2.3.2", style_clean_input(c[name]["Properties"], height=36, radius=8)))
        for name in ["hxAYFcCC", "hxAYFcFC", "hxAYFcFund", "hxAYFcGL", "hxAYFcIO", "hxAYFcComm", "hxAYFcLn"]
    ]

    review_view = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_BG}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=18",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=18",
            "PaddingLeft": "=24",
            "PaddingRight": "=24",
            "PaddingTop": "=18",
            "Visible": f"={is_fmc_locked}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYPackCard", pack_card),
            wrap(
                "hxAYRevRight",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {"DropShadow": "=DropShadow.None", "Fill": "=Color.Transparent", "FillPortions": "=0", "LayoutAlignItems": "=LayoutAlignItems.Stretch", "LayoutDirection": "=LayoutDirection.Vertical", "LayoutGap": "=14", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "LayoutOverflowY": "=LayoutOverflow.Scroll", "Width": "=392"},
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxAYCheckCard",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                {**strip_pos(c["hxAYCheckCard"]["Properties"]), "BorderColor": f'=ColorValue("{C_BORDER}")', "Fill": f'=ColorValue("{C_CARD}")', "RadiusBottomLeft": "=14", "RadiusBottomRight": "=14", "RadiusTopLeft": "=14", "RadiusTopRight": "=14"},
                                variant="AutoLayout",
                                children=[wrap("hxAYCheck", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYCheck"]["Properties"])))],
                            ),
                        ),
                        wrap(
                            "hxAYS34Card",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                {**strip_pos(c["hxAYS34Card"]["Properties"]), "BorderColor": f'=ColorValue("{C_BORDER}")', "Fill": f'=ColorValue("{C_CARD}")', "Height": "=500", "RadiusBottomLeft": "=14", "RadiusBottomRight": "=14", "RadiusTopLeft": "=14", "RadiusTopRight": "=14"},
                                variant="AutoLayout",
                                children=[
                                    wrap("hxAYS34Title", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYS34Title"]["Properties"]))),
                                    wrap("hxAYFcLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYFcLbl"]["Properties"]))),
                                    wrap("hxAYFcWrap", make_ctrl("GroupContainer@1.5.0", {**strip_pos(c["hxAYFcWrap"]["Properties"]), "Height": "=168"}, variant="AutoLayout", children=fc_children)),
                                    wrap("hxAYVdLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYVdLbl"]["Properties"]))),
                                    wrap(
                                        "hxAYVdWrap",
                                        make_ctrl(
                                            "GroupContainer@1.5.0",
                                            {**strip_pos(c["hxAYVdWrap"]["Properties"]), "Height": "=36"},
                                            variant="AutoLayout",
                                            children=[
                                                wrap("hxAYVendor", make_ctrl("Classic/TextInput@2.3.2", style_clean_input(c["hxAYVendor"]["Properties"], height=36, radius=8))),
                                                wrap("hxAYDoa", make_ctrl("Classic/TextInput@2.3.2", style_clean_input(c["hxAYDoa"]["Properties"], height=36, radius=8))),
                                            ],
                                        ),
                                    ),
                                    wrap("hxAYS34Note", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYS34Note"]["Properties"]))),
                                    wrap("hxAYS34", make_ctrl("Classic/Button@2.2.0", style_primary_btn(c["hxAYS34"]["Properties"], height=42, radius=9))),
                                    wrap("hxAYUnlock", make_ctrl("Classic/Button@2.2.0", style_soft_btn(c["hxAYUnlock"]["Properties"], height=36, radius=8))),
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
        {**strip_pos(c["hxAYSigned"]["Properties"]), "Fill": f'=ColorValue("{C_BG}")', "FillPortions": "=1"},
        variant="AutoLayout",
        children=[
            wrap(
                "hxAYSignCard",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {**strip_pos(c["hxAYSignCard"]["Properties"]), "BorderColor": f'=ColorValue("{C_BORDER}")', "DropShadow": "=DropShadow.Light", "Fill": f'=ColorValue("{C_CARD}")', "RadiusBottomLeft": "=16", "RadiusBottomRight": "=16", "RadiusTopLeft": "=16", "RadiusTopRight": "=16", "Width": "=Min(640, Parent.Width - 56)"},
                    variant="AutoLayout",
                    children=[
                        wrap("hxAYSignHead", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYSignHead"]["Properties"]))),
                        wrap(
                            "hxAYSignLinks",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                strip_pos(c["hxAYSignLinks"]["Properties"]),
                                variant="AutoLayout",
                                children=[
                                    wrap("hxAYSignPack", make_ctrl("Classic/Button@2.2.0", style_soft_btn(c["hxAYSignPack"]["Properties"], height=38, radius=8))),
                                    wrap("hxAYSignInv", make_ctrl("Classic/Button@2.2.0", style_soft_btn(c["hxAYSignInv"]["Properties"], height=38, radius=8))),
                                ],
                            ),
                        ),
                        wrap("hxAYSignDocsLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYSignDocsLbl"]["Properties"]))),
                        wrap(
                            "hxAYSignDocs",
                            make_ctrl(
                                "Gallery@2.15.0",
                                strip_pos(c["hxAYSignDocs"]["Properties"]),
                                variant="Vertical",
                                children=[wrap("hxAYSignDoc", make_ctrl("Classic/Button@2.2.0", style_soft_btn(c["hxAYSignDoc"]["Properties"], height=38, radius=8)))],
                            ),
                        ),
                        wrap("hxAYSignRule", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYSignRule"]["Properties"]))),
                        wrap("hxAYPaidLbl", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYPaidLbl"]["Properties"]))),
                        wrap(
                            "hxAYPaidRow",
                            make_ctrl(
                                "GroupContainer@1.5.0",
                                strip_pos(c["hxAYPaidRow"]["Properties"]),
                                variant="AutoLayout",
                                children=[
                                    wrap("hxAYPaidDoc", make_ctrl("Classic/TextInput@2.3.2", style_clean_input(c["hxAYPaidDoc"]["Properties"], height=40, radius=8))),
                                    wrap("hxAYPaid", make_ctrl("Classic/Button@2.2.0", style_primary_btn(c["hxAYPaid"]["Properties"], height=40, radius=8))),
                                ],
                            ),
                        ),
                        wrap("hxAYPaidNote", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYPaidNote"]["Properties"]))),
                    ],
                ),
            ),
        ],
    )

    # =========================================================================
    # 6. ROOT SHELL & SCREEN-LEVEL OVERLAYS (Strictly Back-to-Front)
    # =========================================================================
    root_container = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_BG}")',
            "Height": "=Parent.Height",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "Width": "=Parent.Width",
        },
        variant="AutoLayout",
        children=[
            wrap("hxAYTop", top_bar),
            wrap("hxAYTopRule", top_rule),
            wrap("hxAYStatus", make_ctrl("HtmlViewer@2.1.0", p_status)),
            wrap("hxAYMid", mid_desk),
            wrap("hxAYIntakeView", intake_view),
            wrap("hxAYMonthsView", months_view),
            wrap("hxAYReview", review_view),
            wrap("hxAYSigned", signed_view),
        ],
    )

    p_pack_pdf = dict(c["hxAYPackPdf"]["Properties"])
    p_pack_pdf.update({
        "Height": "=Max(200, Parent.Height - 172 - If(IsBlank(varAriBusy), 0, 36))",
        "Width": "=Max(200, Parent.Width - If(Coalesce(varAriWidePack, false), 488, 588))",
        "X": "=If(Coalesce(varAriWidePack, false), 39, 139)",
        "Y": "=141 + If(IsBlank(varAriBusy), 0, 36)",
    })

    # Hide test bar whenever docked/modal document viewer is active so it never blocks a PDF page
    p_tst_bar = dict(c["hxAYTstBar"]["Properties"])
    p_tst_bar.update({
        "Visible": "=tstOn && IsBlank(varAriPrev)",
        "X": "=24",
        "Y": "=Parent.Height - Self.Height - 14",
    })
    tst_bar = make_ctrl(
        "GroupContainer@1.5.0",
        p_tst_bar,
        variant="AutoLayout",
        children=[
            wrap("hxAYTstInfo", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYTstInfo"]["Properties"]))),
            wrap(
                "hxAYTstBtns",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    strip_pos(c["hxAYTstBtns"]["Properties"]),
                    variant="AutoLayout",
                    children=[
                        wrap("hxAYTstChange", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAYTstChange"]["Properties"]))),
                        wrap("hxAYTstFb", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAYTstFb"]["Properties"]))),
                    ],
                ),
            ),
        ],
    )

    p_menu = dict(c["hxAYMenu"]["Properties"])
    p_menu.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "Fill": f'=ColorValue("{C_CARD}")',
        "X": "=Parent.Width - 24 - Self.Width",
        "Y": "=54",
    })
    menu_popup = make_ctrl(
        "GroupContainer@1.5.0",
        p_menu,
        variant="AutoLayout",
        children=[
            wrap("hxAYRemind", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAYRemind"]["Properties"]))),
            wrap("hxAYMenuLine", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAYMenuLine"]["Properties"]))),
            wrap("hxAYDelete", make_ctrl("Classic/Button@2.2.0", strip_pos(c["hxAYDelete"]["Properties"]))),
        ],
    )

    p_pg_card = dict(c["hxAYPgCard"]["Properties"])
    p_pg_card.update({
        "BorderColor": f'=ColorValue("{C_BORDER}")',
        "Fill": f'=ColorValue("{C_CARD}")',
        "RadiusBottomLeft": "=14",
        "RadiusBottomRight": "=14",
        "RadiusTopLeft": "=14",
        "RadiusTopRight": "=14",
        "Width": "=Min(580, Parent.Width - 40)",
    })
    pg_card = make_ctrl(
        "GroupContainer@1.5.0",
        p_pg_card,
        variant="AutoLayout",
        children=[
            wrap("hxAYPgBody", make_ctrl("HtmlViewer@2.1.0", strip_pos(c["hxAYPgBody"]["Properties"]))),
            wrap("hxAYPgDone", make_ctrl("Classic/Button@2.2.0", style_primary_btn(c["hxAYPgDone"]["Properties"], height=38, radius=8))),
        ],
    )

    # Standalone scrim & close ONLY appear outside Desk mode (e.g., Signed Dossier).
    # In Desk mode (`in_ledger`), `hxAYPdf` docks inside `hxAYDocCard` on the left so
    # the right side panel (`hxAYInspector`) is NEVER covered!
    p_prev_back = dict(c["hxAYPrevBack"]["Properties"])
    p_prev_back["Visible"] = f"={in_modal_prev}"

    p_pdf = dict(c["hxAYPdf"]["Properties"])
    p_pdf.update({
        "Document": '=If(varAriPrevPdf, Coalesce(varAriPrev, ""), "")',
        "Height": f"=If({in_ledger}, Max(200, Parent.Height - 140 - If(IsBlank(varAriBusy), 0, 36)), Max(200, Parent.Height - 134 - If(IsBlank(varAriBusy), 0, 36)))",
        "Visible": "=!IsBlank(varAriPrev) && varAriPrevPdf",
        "Width": f"=If({in_ledger}, Max(240, Parent.Width - 538), Max(240, Parent.Width - 80))",
        "X": f"=If({in_ledger}, 21, 40)",
        "Y": f"=If({in_ledger}, 123, 114) + If(IsBlank(varAriBusy), 0, 36)",
    })

    # Standalone image viewer only used when !in_ledger (in Desk mode, hxAYDocImgScroll handles scrolling + zoom!)
    p_img = dict(c["hxAYImg"]["Properties"])
    p_img.update({
        "Height": "=Max(200, Parent.Height - 134 - If(IsBlank(varAriBusy), 0, 36))",
        "Visible": f"={in_modal_prev} && !varAriPrevPdf",
        "Width": "=Max(240, Parent.Width - 80)",
        "X": "=40",
        "Y": "=114 + If(IsBlank(varAriBusy), 0, 36)",
    })

    p_prev_close = style_soft_btn(c["hxAYPrevClose"]["Properties"], height=34, radius=8)
    p_prev_close.update({
        "Text": '="← Close document"',
        "Visible": f"={in_modal_prev}",
        "Width": "=148",
        "X": "=Parent.Width - 188",
        "Y": "=70 + If(IsBlank(varAriBusy), 0, 36)",
    })

    screen_children = [
        wrap("hxAYRoot", root_container),
        wrap("hxAYReload", make_ctrl("Classic/Button@2.2.0", c["hxAYReload"]["Properties"])),
        wrap("hxAYMatch", make_ctrl("Classic/Button@2.2.0", c["hxAYMatch"]["Properties"])),
        wrap("hxAYRenum", make_ctrl("Classic/Button@2.2.0", c["hxAYRenum"]["Properties"])),
        wrap("hxAYMake", make_ctrl("Classic/Button@2.2.0", c["hxAYMake"]["Properties"])),
        wrap("hxAYTimer", make_ctrl("Timer@2.1.0", c["hxAYTimer"]["Properties"])),
        wrap("hxAYPoll", make_ctrl("Timer@2.1.0", c["hxAYPoll"]["Properties"])),
        wrap("hxAYDot", make_ctrl("Image@2.2.3", c["hxAYDot"]["Properties"])),
        wrap("hxAYFixImg", make_ctrl("Image@2.2.3", c["hxAYFixImg"]["Properties"])),
        wrap("hxAYFixGo", make_ctrl("Classic/Button@2.2.0", c["hxAYFixGo"]["Properties"])),
        wrap("hxAYPackPdf", make_ctrl("PDFViewer@2.5.0", p_pack_pdf)),
        wrap("hxAYTstBar", tst_bar),
        wrap("hxAYMenuScrim", make_ctrl("Classic/Button@2.2.0", c["hxAYMenuScrim"]["Properties"])),
        wrap("hxAYMenu", menu_popup),
        wrap("hxAYPgScrim", make_ctrl("Rectangle@2.3.0", c["hxAYPgScrim"]["Properties"])),
        wrap("hxAYPgCard", pg_card),
        wrap("hxAYPrevBack", make_ctrl("Rectangle@2.3.0", p_prev_back)),
        wrap("hxAYPdf", make_ctrl("PDFViewer@2.5.0", p_pdf)),
        wrap("hxAYImg", make_ctrl("Image@2.2.3", p_img)),
        wrap("hxAYPrevClose", make_ctrl("Classic/Button@2.2.0", p_prev_close)),
    ]

    return {
        "Screens": {
            "scrAriTest2": {
                "Properties": {
                    "Fill": f'=ColorValue("{C_BG}")',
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
            if "\n" in s or " #" in s or "\t#" in s or ": " in s or s.endswith(":") or "<svg" in s:
                lines.append(f"{pad}{key}: |-")
                for subline in s.split("\n"):
                    lines.append("" if subline == "" else f"{pad}  {subline}")
            else:
                lines.append(f"{pad}{key}: {yaml_scalar(s)}")
    return lines


def main():
    orig = load_original_screen()
    redesigned = build_svg_workbench_screen(orig)
    yaml_text = "\n".join(dump_pa_yaml(redesigned)) + "\n"
    OUT_YAML.parent.mkdir(parents=True, exist_ok=True)
    OUT_YAML.write_text(yaml_text, encoding="utf-8")
    OUT_JSON.write_text(json.dumps(redesigned, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {OUT_YAML} ({len(yaml_text)} bytes, {len(yaml_text.splitlines())} lines)")


if __name__ == "__main__":
    main()

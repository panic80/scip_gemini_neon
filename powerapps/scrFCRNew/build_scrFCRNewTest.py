#!/usr/bin/env python3
"""
Builds `scrFCRNewTest` ("Quiet Daylight Procurement Workbench"), a complete
Design Atlas-grounded redesign of `scrFCRNew` as a standalone new screen in
`G4xG8 Unit Dashboard`, leaving `scrFCRNew` and all other screens untouched.

Design Atlas grounding (MCP revision 7febe904):
- reui-atlas-security-operations-dashboard + qolorio-role-context-theme-canvas +
  mint-palette / ocean-palette: cohesive light daylight operational canvas
  (#F4F7FA ground, #FFFFFF 14px cards, #E2E8F0 hairlines, #0F766E calm teal
  accent, functional Segoe UI + tabular-nums typography).
- powerappsui-docrouter-free-approval-workflow + powerapps-multistep-form-indicator +
  segmented-navigation: 60px white header with interactive 4-step segmented
  stepper (completed steps jump back on click), live request total pill, and
  docked Step 2 preview toggle.
- ux-patterns-inline-validation-comparison + sendbird-moderation-log-rule-human-review +
  powerapps-htmltext-dynamic-status-badges: amber OCR confidence highlighting,
  inline math-reconciliation pills, and explicit human-verification card.
- carter-ogunsola-print-shop-letter-intake: structured Step 4 executive
  procurement dossier with live Before -> After account balance meter.
"""

import json
import re
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ORIG_YAML = REPO_ROOT / "powerapps/G4xG8-Unit-Dashboard/Src/scrFCRNew.pa.yaml"
OUT_DIR = Path(__file__).resolve().parent
OUT_YAML = OUT_DIR / "scrFCRNewTest.pa.yaml"
OUT_JSON = OUT_DIR / "scrFCRNewTest_expected.json"

# Quiet Daylight Procurement Tokens (Design Atlas synthesis, matching scrAriTest2)
C_BG = "#F4F7FA"
C_CARD = "#FFFFFF"
C_WELL = "#F8FAFC"
C_TRACK = "#F1F5F9"
C_DOC_BG = "#EEF2F6"
C_BORDER = "#E2E8F0"
C_INPUT_BDR = "#CBD5E1"
C_INK = "#0F172A"
C_MUTED = "#475569"
C_SUBTLE = "#64748B"
C_FAINT = "#94A3B8"

C_TEAL = "#0F766E"
C_TEAL_DARK = "#115E59"
C_TEAL_PRESSED = "#134E4A"
C_TEAL_SOFT = "#F0FDFA"
C_TEAL_BDR = "#99F6E4"

C_BLUE = "#2563EB"
C_BLUE_SOFT = "#EFF6FF"
C_BLUE_BDR = "#BFDBFE"

C_GREEN = "#059669"
C_GREEN_SOFT = "#ECFDF5"
C_GREEN_BDR = "#A7F3D0"

C_AMBER = "#D97706"
C_AMBER_SOFT = "#FFFBEB"
C_AMBER_BDR = "#FDE68A"

C_RED = "#DC2626"
C_RED_SOFT = "#FEF2F2"
C_RED_BDR = "#FECACA"


def svg_img(svg_markup: str) -> str:
    """Wrap static SVG XML (single-quoted attributes) in a Power Fx data URI."""
    clean = " ".join(svg_markup.strip().split())
    assert '"' not in clean, "SVG attributes must use single quotes!"
    return f'="data:image/svg+xml;utf8," & EncodeUrl("{clean}")'


def svg_formula(expr: str) -> str:
    """Wrap a dynamic Power Fx SVG expression with EncodeUrl."""
    return f'="data:image/svg+xml;utf8," & EncodeUrl({expr})'


def load_original_screen() -> dict:
    ruby_script = r"""
require 'yaml'
require 'json'
doc = YAML.safe_load(File.read(ARGV[0]))
puts JSON.generate(doc["Screens"]["scrFCRNew"])
"""
    res = subprocess.run(
        ["ruby", "-e", ruby_script, str(ORIG_YAML)],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(res.stdout)


def rename_refs(val):
    if isinstance(val, str):
        return re.sub(r"\bhxNR([A-Za-z0-9_]*)\b", r"hxNF\1", val)
    return val


def index_controls(screen_obj: dict) -> dict:
    by_name = {}

    def walk(children):
        for item in children or []:
            for old_name, body in item.items():
                new_name = rename_refs(old_name)
                props = {
                    k: rename_refs(v)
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


def strip_layout_width(props: dict) -> dict:
    p = strip_pos(props)
    p.pop("Width", None)
    return p


def bi(fr_expr: str, en_expr: str) -> str:
    """Bilingual Power Fx string helper."""
    return f'If(varDOALanguage = "FR", {fr_expr}, {en_expr})'


def esc_html(expr: str) -> str:
    """Power Fx HTML escape helper matching scrFCRNew."""
    return f'Substitute(Substitute(Substitute({expr}, "&", "&amp;"), "<", "&lt;"), ">", "&gt;")'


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
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "PressedColor": "=Color.White",
        "PressedFill": f'=ColorValue("{C_TEAL_PRESSED}")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    return p


def style_soft_btn(props: dict, height: int = 36, radius: int = 8) -> dict:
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
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "PressedColor": f'=ColorValue("{C_INK}")',
        "PressedFill": f'=ColorValue("{C_TRACK}")',
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
    })
    return p


def style_teal_soft_btn(props: dict, height: int = 36, radius: int = 8) -> dict:
    p = style_soft_btn(props, height=height, radius=radius)
    p.update({
        "BorderColor": f'=ColorValue("{C_TEAL_BDR}")',
        "Color": f'=ColorValue("{C_TEAL}")',
        "Fill": f'=ColorValue("{C_TEAL_SOFT}")',
        "FontWeight": "=FontWeight.Semibold",
        "HoverBorderColor": f'=ColorValue("{C_TEAL}")',
        "HoverColor": f'=ColorValue("{C_TEAL_DARK}")',
        "HoverFill": '=ColorValue("#CCFBF1")',
        "PressedColor": f'=ColorValue("{C_TEAL_PRESSED}")',
        "PressedFill": '=ColorValue("#99F6E4")',
    })
    return p


def style_danger_soft_btn(props: dict, height: int = 36, radius: int = 8) -> dict:
    p = style_soft_btn(props, height=height, radius=radius)
    p.update({
        "BorderColor": f'=ColorValue("{C_RED_BDR}")',
        "Color": f'=ColorValue("{C_RED}")',
        "Fill": f'=ColorValue("{C_CARD}")',
        "HoverBorderColor": f'=ColorValue("{C_RED}")',
        "HoverColor": f'=ColorValue("{C_RED}")',
        "HoverFill": f'=ColorValue("{C_RED_SOFT}")',
        "PressedColor": f'=ColorValue("{C_RED}")',
        "PressedFill": '=ColorValue("#FEE2E2")',
    })
    return p


def style_input(props: dict, height: int = 38, radius: int = 8, keep_border: bool = False) -> dict:
    p = strip_pos(props)
    if not keep_border:
        p["BorderColor"] = f'=ColorValue("{C_INPUT_BDR}")'
    p.update({
        "BorderThickness": "=1",
        "Color": f'=ColorValue("{C_INK}")',
        "Fill": f'=ColorValue("{C_CARD}")',
        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
        "FocusedBorderThickness": "=2",
        "Font": "=Font.'Segoe UI'",
        "Height": f"={height}",
        "HoverBorderColor": f'=ColorValue("{C_SUBTLE}")',
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "PaddingLeft": "=10",
        "PaddingRight": "=10",
        "RadiusBottomLeft": f"={radius}",
        "RadiusBottomRight": f"={radius}",
        "RadiusTopLeft": f"={radius}",
        "RadiusTopRight": f"={radius}",
        "Size": "=10",
    })
    return p


def style_field_lbl(props: dict) -> dict:
    p = strip_layout_width(props)
    p.update({
        "Color": f'=ColorValue("{C_MUTED}")',
        "Font": "=Font.'Segoe UI'",
        "FontWeight": "=FontWeight.Semibold",
        "Height": "=24",
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
        "PaddingBottom": "=0",
        "PaddingLeft": "=0",
        "PaddingRight": "=0",
        "PaddingTop": "=4",
        "Size": "=9.5",
    })
    return p


def make_rule(fill: str = C_BORDER, visible: str = None) -> dict:
    props = {
        "Fill": f'=ColorValue("{fill}")',
        "FillPortions": "=0",
        "Height": "=1",
        "LayoutMinHeight": "=0",
        "LayoutMinWidth": "=0",
    }
    if visible is not None:
        props["Visible"] = visible
    return make_ctrl("Rectangle@2.3.0", props)


def make_step_btn(step_num: int, fr_lbl: str, en_lbl: str, width: int) -> dict:
    done = f"(varNRStep > {step_num})"
    active = f"(varNRStep = {step_num})"
    return make_ctrl(
        "Classic/Button@2.2.0",
        {
            "BorderColor": f'=If({active}, ColorValue("{C_INPUT_BDR}"), {done}, ColorValue("{C_GREEN_BDR}"), RGBA(0,0,0,0))',
            "BorderThickness": "=1",
            "Color": f'=If({active}, ColorValue("{C_TEAL}"), {done}, ColorValue("{C_GREEN}"), ColorValue("{C_SUBTLE}"))',
            "DisabledBorderColor": "=RGBA(0,0,0,0)",
            "DisabledColor": f'=ColorValue("{C_FAINT}")',
            "DisabledFill": "=RGBA(0,0,0,0)",
            "DisplayMode": f"=If(varNRStep >= {step_num} && !varNRSending, DisplayMode.Edit, DisplayMode.Disabled)",
            "Fill": f'=If({active}, ColorValue("{C_CARD}"), {done}, ColorValue("{C_GREEN_SOFT}"), RGBA(0,0,0,0))',
            "FillPortions": "=0",
            "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
            "FocusedBorderThickness": "=2",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": f"=If({active} || {done}, FontWeight.Semibold, FontWeight.Normal)",
            "Height": "=30",
            "HoverBorderColor": f'=If({done}, ColorValue("{C_GREEN}"), ColorValue("{C_INPUT_BDR}"))',
            "HoverColor": f'=If({done}, ColorValue("{C_GREEN}"), ColorValue("{C_INK}"))',
            "HoverFill": f'=If({active}, ColorValue("{C_CARD}"), {done}, ColorValue("#DCFCE7"), ColorValue("{C_BORDER}"))',
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "OnSelect": f"=If(varNRStep > {step_num} && !varNRSending, Set(varNRStep, {step_num}))",
            "PaddingBottom": "=0",
            "PaddingLeft": "=8",
            "PaddingRight": "=8",
            "PaddingTop": "=0",
            "PressedColor": f'=ColorValue("{C_INK}")',
            "PressedFill": f'=ColorValue("{C_CARD}")',
            "RadiusBottomLeft": "=7",
            "RadiusBottomRight": "=7",
            "RadiusTopLeft": "=7",
            "RadiusTopRight": "=7",
            "Size": "=9.5",
            "Text": f'=If({done}, "✓ ", "{step_num} ") & {bi(json.dumps(fr_lbl), json.dumps(en_lbl))}',
            "Tooltip": f'=If({done}, {bi(json.dumps("Revenir à l’étape " + str(step_num)), json.dumps("Go back to step " + str(step_num)))}, "")',
            "Width": f"={width}",
        },
    )


def make_path_card(
    path_key: str,
    svg_key: str,
    html_key: str,
    chk_key: str,
    btn_key: str,
    icon_svg_inner: str,
    title_fx: str,
    badge_fx: str,
    desc_fx: str,
    tooltip_fx: str,
) -> dict:
    sel = f'(varNRPath = "{path_key}")'
    badge_bg = f'If({sel}, "#CCFBF1", "#F1F5F9")'
    badge_fg = f'If({sel}, "{C_TEAL_DARK}", "{C_MUTED}")'
    icon_bg = f'If({sel}, "{C_TEAL}", "{C_TEAL_SOFT}")'
    icon_fg = f'If({sel}, "#FFFFFF", "{C_TEAL}")'
    icon_bdr = f'If({sel}, "{C_TEAL}", "{C_TEAL_BDR}")'

    icon_expr = (
        f'"<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 44 44\' width=\'44\' height=\'44\'>'
        f'<rect x=\'1\' y=\'1\' width=\'42\' height=\'42\' rx=\'11\' fill=\'" & {icon_bg} & "\' stroke=\'" & {icon_bdr} & "\' stroke-width=\'1.3\'/>'
        f'{icon_svg_inner}</svg>"'
    ).replace("__FG__", '" & ' + icon_fg + ' & "')

    chk_expr = (
        f'If({sel}, '
        f'"<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 22 22\' width=\'22\' height=\'22\'><circle cx=\'11\' cy=\'11\' r=\'10\' fill=\'{C_TEAL}\'/><path d=\'M6.5 11.2l3 3 6-6.2\' fill=\'none\' stroke=\'#FFFFFF\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/></svg>", '
        f'"<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 22 22\' width=\'22\' height=\'22\'><circle cx=\'11\' cy=\'11\' r=\'9.2\' fill=\'#FFFFFF\' stroke=\'{C_INPUT_BDR}\' stroke-width=\'1.6\'/></svg>")'
    )

    html_expr = (
        f'"<div style=\'font-family:Segoe UI,sans-serif;height:86px;display:flex;flex-direction:column;justify-content:center;overflow:hidden;padding-right:8px\'>'
        f'<div style=\'display:flex;align-items:center;gap:8px;white-space:nowrap;overflow:hidden\'>'
        f'<span style=\'font-size:14px;font-weight:700;color:{C_INK};overflow:hidden;text-overflow:ellipsis\'>" & {title_fx} & "</span>'
        f'<span style=\'font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:" & {badge_bg} & ";color:" & {badge_fg} & ";flex-shrink:0\'>" & {badge_fx} & "</span>'
        f'</div>'
        f'<div style=\'font-size:12px;color:{C_MUTED};margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\'>" & {desc_fx} & "</div>'
        f'</div>"'
    )

    return make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=If({sel}, ColorValue("{C_TEAL}"), ColorValue("{C_BORDER}"))',
            "BorderThickness": f"=If({sel}, 2, 1)",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=If({sel}, ColorValue("{C_TEAL_SOFT}"), ColorValue("{C_CARD}"))',
            "FillPortions": "=0",
            "Height": "=90",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "RadiusBottomLeft": "=12",
            "RadiusBottomRight": "=12",
            "RadiusTopLeft": "=12",
            "RadiusTopRight": "=12",
            "Visible": "=varNRStep = 1",
        },
        variant="ManualLayout",
        children=[
            wrap(
                svg_key,
                make_ctrl(
                    "Image@2.2.3",
                    {
                        "Height": "=44",
                        "Image": svg_formula(icon_expr),
                        "ImagePosition": "=ImagePosition.Fit",
                        "Width": "=44",
                        "X": "=16",
                        "Y": "=23",
                    },
                ),
            ),
            wrap(
                html_key,
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "Height": "=Parent.Height",
                        "HtmlText": f"={html_expr}",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=Max(140, Parent.Width - 120)",
                        "X": "=72",
                        "Y": "=0",
                    },
                ),
            ),
            wrap(
                chk_key,
                make_ctrl(
                    "Image@2.2.3",
                    {
                        "Height": "=22",
                        "Image": svg_formula(chk_expr),
                        "ImagePosition": "=ImagePosition.Fit",
                        "Width": "=22",
                        "X": "=Parent.Width - 38",
                        "Y": "=34",
                    },
                ),
            ),
            wrap(
                btn_key,
                make_ctrl(
                    "Classic/Button@2.2.0",
                    {
                        "BorderColor": "=RGBA(0,0,0,0)",
                        "BorderThickness": "=0",
                        "DisabledBorderColor": "=RGBA(0,0,0,0)",
                        "DisabledFill": "=RGBA(0,0,0,0)",
                        "Fill": "=RGBA(0,0,0,0)",
                        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
                        "FocusedBorderThickness": "=2",
                        "Height": "=Parent.Height",
                        "HoverBorderColor": "=RGBA(0,0,0,0)",
                        "HoverFill": "=RGBA(15, 118, 110, 0.05)",
                        "OnSelect": f'=Set(varNRPath, "{path_key}")',
                        "PaddingBottom": "=0",
                        "PaddingTop": "=0",
                        "PressedFill": "=RGBA(15, 118, 110, 0.11)",
                        "RadiusBottomLeft": "=12",
                        "RadiusBottomRight": "=12",
                        "RadiusTopLeft": "=12",
                        "RadiusTopRight": "=12",
                        "Text": '=""',
                        "Tooltip": f"={tooltip_fx}",
                        "Width": "=Parent.Width",
                        "X": "=0",
                        "Y": "=0",
                    },
                ),
            ),
        ],
    )


def build_screen(orig_scr: dict) -> dict:
    c = index_controls(orig_scr)

    # Preserve exact OnVisible logic while adding two screen-local UI defaults
    orig_on_visible = rename_refs(orig_scr["Properties"]["OnVisible"]).lstrip("=")
    new_on_visible = f"={orig_on_visible}; Set(varNFShowPrev, true); Set(varNFZoom, 1.25)"

    # Shared visibility expressions
    has_file_expr = 'If(varNRPath = "645", hxNFFFile.AttachmentsCount = 1, hxNFQFile.AttachmentsCount = 1)'
    doc_open_expr = (
        f"varNRStep = 2 && Coalesce(varNFShowPrev, true) && !IsBlank(varNRPrev) "
        f"&& Parent.Width >= 1100 && {has_file_expr}"
    )
    active_file_name = 'If(varNRPath = "645", First(hxNFFFile.Attachments).DisplayName, First(hxNFQFile.Attachments).DisplayName)'
    is_pdf_expr = f'EndsWith(Lower({active_file_name}), ".pdf")'
    # Top-level PDF viewer needs explicit Screen-relative check without Parent alias issues:
    top_doc_open = (
        f"varNRStep = 2 && Coalesce(varNFShowPrev, true) && !IsBlank(varNRPrev) "
        f"&& Self.Width > 0 && Parent.Width >= 1100 && {has_file_expr}"
    )
    doc_panel_vis = (
        f"varNRStep = 2 && Coalesce(varNFShowPrev, true) && !IsBlank(varNRPrev) "
        f"&& Parent.Width >= 1100 && {has_file_expr}"
    )

    # ------------------------------------------------------------------
    # 1. Top Header Bar (60px white bar + custom SVG + stepper + total)
    # ------------------------------------------------------------------
    p_back = style_soft_btn(c["hxNFBack"]["Properties"], height=34, radius=8)
    p_back.update({
        "Width": "=86",
        "Size": "=9.5",
        "PaddingLeft": "=8",
        "PaddingRight": "=8",
        "FontWeight": "=FontWeight.Semibold",
    })

    logo_svg = svg_img(
        f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28' width='28' height='28'>"
        f"<rect x='1' y='1' width='26' height='26' rx='7' fill='{C_TEAL_SOFT}' stroke='{C_TEAL_BDR}' stroke-width='1.2'/>"
        f"<path d='M8.5 7.5h7.2L19.5 11v9.5a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1z' fill='#FFFFFF' stroke='{C_TEAL}' stroke-width='1.5' stroke-linejoin='round'/>"
        f"<path d='M15.5 7.5V11h4' fill='none' stroke='{C_TEAL}' stroke-width='1.4' stroke-linejoin='round'/>"
        f"<path d='M10.5 14.5h6M10.5 17.5h4' stroke='{C_TEAL}' stroke-width='1.4' stroke-linecap='round'/>"
        f"<circle cx='20' cy='19.5' r='3.6' fill='{C_TEAL}'/>"
        f"<path d='M18.6 19.5l1 1 2-2' fill='none' stroke='#FFFFFF' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/>"
        f"</svg>"
    )

    title_html = (
        f'=With({{r: fcrIO}}, With({{ttl: If(varNRMode = "invoice", '
        f'{bi("\"Ajouter une facture\"", "\"Add invoice\"")} & " · " & varNRInv.\'Request ID\', FcrLabels.FormTitle), '
        f'sub: If(varNRMode = "invoice", Coalesce(varNRInv.\'IO Number\', "") & " · " & Coalesce(varNRInv.SelectedVendor, ""), '
        f'If(IsBlank(r.IONumber), {bi("\"Aucun OI sélectionné\"", "\"No IO selected\"")}, r.IONumber & " · " & r.UnitKey))}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;height:38px;display:flex;flex-direction:column;justify-content:center;overflow:hidden\'>'
        f'<div style=\'font-size:13.5px;font-weight:700;color:{C_INK};line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\'>" & {esc_html("ttl")} & "</div>'
        f'<div style=\'font-size:10.5px;color:{C_SUBTLE};line-height:1.15;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\'>" & {esc_html("sub")} & "</div>'
        f'</div>"))'
    )

    step_track = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_TRACK}")',
            "FillPortions": "=0",
            "Height": "=38",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=3",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=3",
            "PaddingLeft": "=3",
            "PaddingRight": "=3",
            "PaddingTop": "=3",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
            "Visible": '=!(varNRMode = "invoice") && Parent.Width >= 980',
            "Width": "=400",
        },
        variant="AutoLayout",
        children=[
            wrap("hxNFSt1", make_step_btn(1, "Type", "Type", 86)),
            wrap("hxNFSt2", make_step_btn(2, "Documents", "Documents", 112)),
            wrap("hxNFSt3", make_step_btn(3, "Détails", "Details", 92)),
            wrap("hxNFSt4", make_step_btn(4, "Envoi", "Review", 94)),
        ],
    )

    prev_toggle_btn = make_ctrl(
        "Classic/Button@2.2.0",
        style_teal_soft_btn(
            {
                "FillPortions": "=0",
                "OnSelect": "=Set(varNFShowPrev, !Coalesce(varNFShowPrev, true))",
                "PaddingLeft": "=10",
                "PaddingRight": "=10",
                "Size": "=9.5",
                "Text": (
                    f"=If(Coalesce(varNFShowPrev, true), "
                    f'{bi("\"Masquer aperçu\"", "\"Hide preview\"")}, '
                    f'{bi("\"Afficher aperçu\"", "\"Show preview\"")})'
                ),
                "Tooltip": f'={bi("\"Afficher ou masquer le document à gauche\"", "\"Show or hide the document preview pane\"")}',
                "Visible": f"=varNRStep = 2 && !IsBlank(varNRPrev) && Parent.Width >= 1100 && {has_file_expr}",
                "Width": "=124",
            },
            height=34,
            radius=8,
        ),
    )

    amt_pill_html = (
        f'=With({{c: Value(hxNFvCost.Text, "en-US"), '
        f'av: With({{io: fcrIO}}, If(!io.HasSplit, io.TotAvailable, varNRCI = "510", io.OMAvailable, io.PayAvailable))}}, '
        f'With({{over: varNRMode <> "invoice" && c > 0 && !IsBlank(av) && c > av}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;height:32px;display:flex;align-items:center;justify-content:center;gap:6px;padding:0 10px;border-radius:8px;'
        f'background:" & If(over, "{C_RED_SOFT}", c > 0, "{C_TEAL_SOFT}", "{C_WELL}") & ";'
        f'border:1px solid " & If(over, "{C_RED_BDR}", c > 0, "{C_TEAL_BDR}", "{C_BORDER}") & ";overflow:hidden\'>'
        f'<span style=\'font-size:10.5px;font-weight:600;color:" & If(over, "{C_RED}", "{C_SUBTLE}") & "\'>" & {bi("\"Total\"", "\"Req.\"")} & "</span>'
        f'<span style=\'font-size:12.5px;font-weight:700;font-variant-numeric:tabular-nums;color:" & If(over, "{C_RED}", c > 0, "{C_TEAL_DARK}", "{C_INK}") & "\'>" & Text(c, "$#,##0.00", "en-US") & "</span>'
        f'</div>"))'
    )

    top_bar = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=0",
            "Height": "=60",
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
            wrap("hxNFBack", make_ctrl("Classic/Button@2.2.0", p_back)),
            wrap(
                "hxNFLogoSvg",
                make_ctrl(
                    "Image@2.2.3",
                    {
                        "FillPortions": "=0",
                        "Height": "=28",
                        "Image": logo_svg,
                        "ImagePosition": "=ImagePosition.Fit",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "Width": "=28",
                    },
                ),
            ),
            wrap(
                "hxNFTitleBlock",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "FillPortions": "=0",
                        "Height": "=40",
                        "HtmlText": title_html,
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=224",
                    },
                ),
            ),
            wrap(
                "hxNFTopGapL",
                make_ctrl(
                    "Label@2.5.1",
                    {"FillPortions": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Text": '=""'},
                ),
            ),
            wrap("hxNFStepTrack", step_track),
            wrap(
                "hxNFTopGapR",
                make_ctrl(
                    "Label@2.5.1",
                    {"FillPortions": "=1", "LayoutMinHeight": "=0", "LayoutMinWidth": "=0", "Text": '=""'},
                ),
            ),
            wrap("hxNFPrevTgl", prev_toggle_btn),
            wrap(
                "hxNFAmtPill",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "FillPortions": "=0",
                        "Height": "=34",
                        "HtmlText": amt_pill_html,
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
                        "Width": "=136",
                    },
                ),
            ),
        ],
    )

    # ------------------------------------------------------------------
    # 2. Docked Left Document Stage (Step 2 when file attached & toggled on)
    # ------------------------------------------------------------------
    doc_ico_svg = svg_img(
        f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24'>"
        f"<rect x='1' y='1' width='22' height='22' rx='6' fill='{C_TEAL_SOFT}' stroke='{C_TEAL_BDR}' stroke-width='1'/>"
        f"<path d='M8 6.5h5.5L17 10v7.5a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z' fill='#FFFFFF' stroke='{C_TEAL}' stroke-width='1.4' stroke-linejoin='round'/>"
        f"<path d='M13.2 6.5V10H17' fill='none' stroke='{C_TEAL}' stroke-width='1.3' stroke-linejoin='round'/>"
        f"</svg>"
    )

    doc_bar = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_WELL}")',
            "FillPortions": "=0",
            "Height": "=46",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=8",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=14",
            "PaddingRight": "=14",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxNFDocIcoSvg",
                make_ctrl(
                    "Image@2.2.3",
                    {
                        "FillPortions": "=0",
                        "Height": "=24",
                        "Image": doc_ico_svg,
                        "ImagePosition": "=ImagePosition.Fit",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "Width": "=24",
                    },
                ),
            ),
            wrap(
                "hxNFDocName",
                make_ctrl(
                    "Label@2.5.1",
                    {
                        "Color": f'=ColorValue("{C_INK}")',
                        "FillPortions": "=1",
                        "Font": "=Font.'Segoe UI'",
                        "FontWeight": "=FontWeight.Semibold",
                        "Height": "=26",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "Size": "=10",
                        "Text": f"=Coalesce({active_file_name}, {bi('\"Aperçu du document\"', '\"Document preview\"')})",
                    },
                ),
            ),
            wrap(
                "hxNFZmOut",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_soft_btn(
                        {
                            "FillPortions": "=0",
                            "OnSelect": "=Set(varNFZoom, Max(0.8, Round(Coalesce(varNFZoom, 1.25) - 0.25, 2)))",
                            "PaddingLeft": "=0",
                            "PaddingRight": "=0",
                            "Size": "=11",
                            "Text": '="−"',
                            "Tooltip": f'={bi("\"Zoom arrière\"", "\"Zoom out\"")}',
                            "Visible": f"=!{is_pdf_expr}",
                            "Width": "=30",
                        },
                        height=28,
                        radius=7,
                    ),
                ),
            ),
            wrap(
                "hxNFZmPct",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_soft_btn(
                        {
                            "FillPortions": "=0",
                            "OnSelect": "=Set(varNFZoom, If(Coalesce(varNFZoom, 1.25) = 1, 1.4, 1))",
                            "PaddingLeft": "=6",
                            "PaddingRight": "=6",
                            "Size": "=8.5",
                            "Text": '=Text(Round(Coalesce(varNFZoom, 1.25) * 100, 0), "0", "en-US") & "%"',
                            "Tooltip": f'={bi("\"Basculer 100 % / 140 %\"", "\"Toggle 100% / 140% zoom\"")}',
                            "Visible": f"=!{is_pdf_expr}",
                            "Width": "=52",
                        },
                        height=28,
                        radius=7,
                    ),
                ),
            ),
            wrap(
                "hxNFZmIn",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_soft_btn(
                        {
                            "FillPortions": "=0",
                            "OnSelect": "=Set(varNFZoom, Min(2.5, Round(Coalesce(varNFZoom, 1.25) + 0.25, 2)))",
                            "PaddingLeft": "=0",
                            "PaddingRight": "=0",
                            "Size": "=11",
                            "Text": '="+"',
                            "Tooltip": f'={bi("\"Zoom avant\"", "\"Zoom in\"")}',
                            "Visible": f"=!{is_pdf_expr}",
                            "Width": "=30",
                        },
                        height=28,
                        radius=7,
                    ),
                ),
            ),
            wrap(
                "hxNFDocClose",
                make_ctrl(
                    "Classic/Button@2.2.0",
                    style_soft_btn(
                        {
                            "FillPortions": "=0",
                            "OnSelect": "=Set(varNFShowPrev, false)",
                            "PaddingLeft": "=8",
                            "PaddingRight": "=8",
                            "Size": "=9",
                            "Text": f'={bi("\"Masquer\"", "\"Hide\"")}',
                            "Tooltip": f'={bi("\"Masquer l’aperçu\"", "\"Hide document preview\"")}',
                            "Width": "=72",
                        },
                        height=28,
                        radius=7,
                    ),
                ),
            ),
        ],
    )

    doc_img_scroll = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_DOC_BG}")',
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=16",
            "PaddingLeft": "=14",
            "PaddingRight": "=14",
            "PaddingTop": "=16",
            "Visible": f"=!{is_pdf_expr}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxNFDocImg",
                make_ctrl(
                    "Image@2.2.3",
                    {
                        "BorderColor": f'=ColorValue("{C_BORDER}")',
                        "BorderThickness": "=1",
                        "Fill": "=Color.White",
                        "Height": "=Round(560 * Coalesce(varNFZoom, 1.25), 0)",
                        "Image": '=If(varNRPath = "645", First(hxNFFFile.Attachments).Value, First(hxNFQFile.Attachments).Value)',
                        "ImagePosition": "=ImagePosition.Fit",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "Width": "=Max(260, Parent.Width - 28)",
                    },
                ),
            )
        ],
    )

    doc_pdf_host = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_DOC_BG}")',
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": f"={is_pdf_expr}",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxNFDocWait",
                make_ctrl(
                    "HtmlViewer@2.1.0",
                    {
                        "AutoHeight": "=true",
                        "HtmlText": f'="<div style=\'font-family:Segoe UI,sans-serif;font-size:13px;color:{C_SUBTLE};text-align:center\'>" & {bi("\"Chargement du document…\"", "\"Loading document…\"")} & "</div>"',
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "PaddingBottom": "=0",
                        "PaddingLeft": "=0",
                        "PaddingRight": "=0",
                        "PaddingTop": "=0",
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
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=340",
            "RadiusBottomLeft": "=14",
            "RadiusBottomRight": "=14",
            "RadiusTopLeft": "=14",
            "RadiusTopRight": "=14",
            "Visible": f"={doc_panel_vis}",
        },
        variant="AutoLayout",
        children=[
            wrap("hxNFDocBar", doc_bar),
            wrap("hxNFDocRule", make_rule(C_BORDER)),
            wrap("hxNFDocImgScroll", doc_img_scroll),
            wrap("hxNFDocPdfHost", doc_pdf_host),
        ],
    )

    # ------------------------------------------------------------------
    # 3. Main Form Card Children (Step 1..4 + hidden helper labels)
    # ------------------------------------------------------------------
    def sec_head(html_expr: str, visible_expr: str) -> dict:
        return make_ctrl(
            "HtmlViewer@2.1.0",
            {
                "AutoHeight": "=true",
                "HtmlText": html_expr,
                "LayoutMinHeight": "=0",
                "LayoutMinWidth": "=0",
                "PaddingBottom": "=0",
                "PaddingLeft": "=0",
                "PaddingRight": "=0",
                "PaddingTop": "=0",
                "Visible": visible_expr,
            },
        )

    # --- STEP 1: Procurement Path Selection Cards ---
    s1_head = sec_head(
        f'="<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK};padding-bottom:4px\'>'
        f'<div style=\'font-size:19px;font-weight:700;letter-spacing:-0.01em\'>" & {bi("\"À quoi sert cette demande?\"", "\"What is this request for?\"")} & "</div>'
        f'<div style=\'font-size:12.5px;color:{C_SUBTLE};margin-top:4px;line-height:1.5\'>" & {bi("\"Choisissez le parcours d’approvisionnement approprié. Les documents requis et les seuils PAM s’ajustent automatiquement.\"", "\"Choose the procurement path. Required documents and PAM thresholds adapt automatically.\"")} & "</div>'
        f'</div>"',
        "=varNRStep = 1",
    )

    card_645 = make_path_card(
        path_key="645",
        svg_key="hxNFC645Svg",
        html_key="hxNFC645Html",
        chk_key="hxNFC645Chk",
        btn_key="hxNFP645",
        icon_svg_inner=(
            "<rect x='10' y='17' width='17' height='10' rx='2' fill='none' stroke='__FG__' stroke-width='1.8'/>"
            "<path d='M27 20h4.5l3 3.5V27H27z' fill='none' stroke='__FG__' stroke-width='1.8' stroke-linejoin='round'/>"
            "<circle cx='15.5' cy='29' r='2.5' fill='none' stroke='__FG__' stroke-width='1.8'/>"
            "<circle cx='30.5' cy='29' r='2.5' fill='none' stroke='__FG__' stroke-width='1.8'/>"
        ),
        title_fx=bi('"DND 645 · Demande de transport"', '"DND 645 · Transport request"'),
        badge_fx=bi('"Aucune soumission"', '"No quote needed"'),
        desc_fx=bi('"Véhicule, autobus, location · formulaire rempli (code FIN laissé vide)"', '"Vehicle, bus, rental · filled-in form with fin code block empty"'),
        tooltip_fx=bi('"Sélectionner DND 645 – demande de transport"', '"Select DND 645 – transport request"'),
    )

    card_lpo = make_path_card(
        path_key="LPO",
        svg_key="hxNFCLPOSvg",
        html_key="hxNFCLPOHtml",
        chk_key="hxNFCLPOChk",
        btn_key="hxNFPLPO",
        icon_svg_inner=(
            "<path d='M14 11h16a1.5 1.5 0 0 1 1.5 1.5v19l-3-2-2.8 2-2.7-2-2.7 2-2.8-2-3 2v-19A1.5 1.5 0 0 1 14 11z' fill='none' stroke='__FG__' stroke-width='1.8' stroke-linejoin='round'/>"
            "<path d='M17.5 17.5h9M17.5 21.5h6' stroke='__FG__' stroke-width='1.8' stroke-linecap='round'/>"
        ),
        title_fx=bi('"BCL · Bon de commande local"', '"LPO · Local purchase order"'),
        badge_fx=bi('"Jusqu’à 5 000 $"', '"Up to $5,000"'),
        desc_fx=bi('"Achat local avec 1 à 3 soumissions selon le palier PAM"', '"Local purchase with 1 quote ≤$1k, 2 ≤$2.5k, or 3 up to $5,000"'),
        tooltip_fx=bi('"Sélectionner BCL – bon de commande local (jusqu’à 5 000 $)"', '"Select LPO – local purchase order (up to $5,000)"'),
    )

    card_soa = make_path_card(
        path_key="SOA",
        svg_key="hxNFCSOASvg",
        html_key="hxNFCSOAHtml",
        chk_key="hxNFCSOAChk",
        btn_key="hxNFPSOA",
        icon_svg_inner=(
            "<path d='M22 10l10 4v7.5c0 6.2-4.3 10.6-10 12.5-5.7-1.9-10-6.3-10-12.5V14l10-4z' fill='none' stroke='__FG__' stroke-width='1.8' stroke-linejoin='round'/>"
            "<path d='M17.5 22l3 3 6-6' fill='none' stroke='__FG__' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/>"
        ),
        title_fx=bi('"OC · Offre à commandes"', '"SOA · Standing offer"'),
        badge_fx=bi('"Jusqu’à 25 000 $"', '"Up to $25,000"'),
        desc_fx=bi('"Numéro d’OC requis + au moins 1 soumission ou commande subséquente"', '"Standing offer (SOA) number + at least 1 quote or call-up"'),
        tooltip_fx=bi('"Sélectionner OC – offre à commandes (jusqu’à 25 000 $)"', '"Select SOA – standing offer (up to $25,000)"'),
    )

    s1_info = make_ctrl(
        "HtmlViewer@2.1.0",
        {
            "AutoHeight": "=true",
            "HtmlText": (
                f'="<div style=\'font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_INK};'
                f'background:{C_TEAL_SOFT};border:1px solid {C_TEAL_BDR};border-radius:10px;padding:12px 14px;line-height:1.55\'>'
                f'<div style=\'font-weight:700;color:{C_TEAL_DARK};margin-bottom:3px\'>&#10003;&nbsp; " & {bi("\"Ce qu’il vous faut\"", "\"What you’ll need\"")} & "</div>'
                f'<div style=\'color:{C_MUTED}\'>" & Switch(varNRPath, '
                f'"645", {bi("\"Le DND 645 (PDF ou photo/scan), rempli, avec le bloc du code financier laissé vide. Le FMC émet le code FIN et confirme le montant. Aucune soumission requise.\"", "\"The DND 645 as a PDF or photo/scan, filled in, with the financial code block left empty. The FMC issues the fin code and confirms the amount. No quote is needed.\"")}, '
                f'"LPO", {bi("\"Vos soumissions (PDF ou image) : 1 jusqu’à 1 000 $, 2 jusqu’à 2 500 $, 3 au-delà. Plus de 5 000 $ n’est pas un BCL.\"", "\"Your quotes (PDF or image): 1 quote up to $1,000, 2 up to $2,500, 3 above that. Over $5,000 is not an LPO.\"")}, '
                f'{bi("\"Le numéro de l’offre à commandes (OC) et au moins 1 soumission ou commande subséquente du titulaire de l’OC.\"", "\"The standing offer (SOA) number and at least 1 quote or call-up from the SOA holder.\"")}) & "</div></div>"'
            ),
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=0",
            "PaddingLeft": "=0",
            "PaddingRight": "=0",
            "PaddingTop": "=0",
            "Visible": "=varNRStep = 1 && !IsBlank(varNRPath)",
        },
    )

    # --- STEP 2 (DND 645) ---
    f_head = sec_head(
        f'="<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK}\'>'
        f'<div style=\'font-size:18px;font-weight:700\'>" & {bi("\"Joindre le DND 645\"", "\"Attach the DND 645\"")} & "</div>'
        f'<div style=\'font-size:12.5px;color:{C_SUBTLE};margin-top:3px;line-height:1.5\'>" & {bi("\"Un PDF ou une photo/scan : le formulaire rempli, avec le bloc du code financier laissé vide.\"", "\"One PDF or photo/scan: the filled-in form, with the financial code block left empty.\"")} & "</div>'
        f'</div>"',
        '=varNRStep = 2 && varNRPath = "645"',
    )

    p_f_file = strip_layout_width(c["hxNFFFile"]["Properties"])
    p_f_file.update({"BorderColor": f'=ColorValue("{C_INPUT_BDR}")', "Height": "=144"})

    p_f_read_row = strip_layout_width(c["hxNFFReadRow"]["Properties"])
    p_f_read_row.pop("AlignInContainer", None)
    p_f_read_btn = style_teal_soft_btn(c["hxNFFRead"]["Properties"], height=34, radius=8)
    p_f_read_btn["Width"] = "=186"

    p_f_msg = strip_layout_width(c["hxNFFMsg"]["Properties"])
    p_f_msg["HtmlText"] = (
        f'=With({{m: varNRForm, has: !IsBlank(varNRForm) && varNRForm.File = First(hxNFFFile.Attachments).DisplayName}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_MUTED};line-height:1.5\'>" & '
        f'If(varNRBusy, '
        f'"<div style=\'padding:10px 14px;border-radius:10px;background:{C_BLUE_SOFT};border:1px solid {C_BLUE_BDR};color:{C_BLUE};font-weight:600\'>" & {bi("\"Lecture du formulaire…\"", "\"Reading the form…\"")} & "</div>", '
        f'!has, "", '
        f'!m.Ok, "<div style=\'padding:10px 14px;border-radius:10px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER}\'><b>" & {bi("\"Lecture impossible.\"", "\"Couldn’t read this file.\"")} & "</b> " & {bi("\"Vous pouvez quand même l’envoyer : entrez le montant ci-dessous.\"", "\"You can still send it: type the amount below.\"")} & "</div>", '
        f'!m.Is645, "<div style=\'padding:10px 14px;border-radius:10px;background:{C_RED_SOFT};border:1px solid {C_RED_BDR};color:{C_RED}\'><b>" & {bi("\"Ceci ne ressemble pas à un DND 645.\"", "\"This doesn’t look like a DND 645.\"")} & "</b> " & If(IsBlank(m.FormNo), "", {esc_html("m.FormNo")} & ". ") & {bi("\"Vérifiez que vous avez joint le bon fichier.\"", "\"Check that you attached the right file.\"")} & "</div>", '
        f'!m.Known, "<div style=\'padding:10px 14px;border-radius:10px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_INK}\'><b>DND 645" & If(IsBlank(m.FormEd), "", " (" & {esc_html("m.FormEd")} & ")") & "</b>. " & {bi("\"Les cases de cette copie n’ont pas pu être lues. Entrez le montant ci-dessous.\"", "\"This copy’s boxes couldn’t be read. Type the amount below.\"")} & "</div>", '
        f'"<div style=\'background:{C_WELL};border:1px solid {C_BORDER};border-radius:10px;padding:12px 14px\'>'
        f'<div style=\'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px\'>'
        f'<span style=\'font-weight:700;color:{C_INK}\'>" & {bi("\"Lu dans le formulaire\"", "\"Read from the form\"")} & " · DND 645" & If(IsBlank(m.FormEd), "", " (" & {esc_html("m.FormEd")} & ")") & "</span>'
        f'<span style=\'font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:{C_GREEN_SOFT};color:{C_GREEN};border:1px solid {C_GREEN_BDR}\'>OCR OK</span>'
        f'</div>'
        f'<table style=\'width:100%;border-collapse:collapse;font-size:12px\'>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top;width:128px\'>" & {bi("\"Demandé par\"", "\"Requested by\"")} & "</td><td style=\'padding:4px 0;color:{C_INK};font-weight:500\'>" & {esc_html("Trim(m.Rank & \" \" & m.Name)")} & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Unité\"", "\"Unit\"")} & "</td><td style=\'padding:4px 0;color:{C_INK}\'>" & {esc_html("Trim(m.UIC & \" \" & m.Unit)")} & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Véhicule\"", "\"Vehicle\"")} & "</td><td style=\'padding:4px 0;color:{C_INK}\'>" & {esc_html("m.Vehicle & If(IsBlank(m.OtherVehicle), \"\", \" (\" & m.OtherVehicle & \")\")")} & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Requis\"", "\"Required\"")} & "</td><td style=\'padding:4px 0;color:{C_INK}\'>" & m.DateReq & " " & m.TimeReq & If(IsBlank(m.DateRet), "", " &rarr; " & m.DateRet & " " & m.TimeRet) & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Services\"", "\"Services\"")} & "</td><td style=\'padding:4px 0;color:{C_INK}\'>" & {esc_html("Left(m.Services, 300)")} & If(Len(m.Services) > 300, "…", "") & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Se présenter à\"", "\"Report to\"")} & "</td><td style=\'padding:4px 0;color:{C_INK}\'>" & {esc_html("Trim(m.ReportTo & If(IsBlank(m.Location), \"\", \" · \" & m.Location))")} & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Montant (EIA)\"", "\"EIA amount\"")} & "</td><td style=\'padding:4px 0;color:{C_INK};font-weight:600;font-variant-numeric:tabular-nums\'>" & If(m.EIAAmt > 0, "$" & Text(m.EIAAmt, "#,##0.00", "en-US"), "–") & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Bloc du code FIN\"", "\"Fin code block\"")} & "</td><td style=\'padding:4px 0\'>" & If(m.FCFilled = 0, "<span style=\'color:{C_GREEN};font-weight:600\'>&#10003; " & {bi("\"Vide. Le FMC émettra le code.\"", "\"Empty. The FMC will issue the code.\"")} & "</span>", "<span style=\'color:{C_AMBER};font-weight:600\'>" & If(m.FCFilled < 7, {bi("\"Rempli en partie\"", "\"Partly filled\"")} & " (" & m.FCFilled & "/7)", {bi("\"Déjà rempli\"", "\"Already filled in\"")}) & ": " & {esc_html("m.FinCode")} & "<br>" & {bi("\"Le FMC le comparera au code émis.\"", "\"The FMC will check it against the code they issue.\"")} & "</span>") & "</td></tr>'
        f'<tr><td style=\'padding:4px 12px 4px 0;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Signatures\"", "\"Signatures\"")} & "</td><td style=\'padding:4px 0;color:{C_INK}\'>EIA: " & Switch(m.EIASigned, "yes", {bi("\"signé\"", "\"signed\"")}, "no", {bi("\"non signé\"", "\"not signed\"")}, "printed", {bi("\"timbre seulement\"", "\"stamp only\"")}, "–") & " &middot; " & {bi("\"Article 32\"", "\"Section 32\"")} & ": " & Switch(m.S32Signed, "yes", {bi("\"signé\"", "\"signed\"")}, "no", {bi("\"non signé\"", "\"not signed\"")}, "printed", {bi("\"timbre seulement\"", "\"stamp only\"")}, "–") & "</td></tr>'
        f'</table>" & If(m.EIASigned = "yes" || m.S32Signed = "yes", "<div style=\'margin-top:8px;padding:6px 10px;border-radius:8px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER};font-size:11.5px\'>&#9888; " & {bi("\"Ce formulaire est déjà signé. Le code FIN est normalement demandé avant la signature.\"", "\"This form is already signed. A fin code is normally asked for before it is signed.\"")} & "</div>", "") & "</div>") & "</div>")'
    )

    p_f_amt_lbl = style_field_lbl(c["hxNFFAmtLbl"]["Properties"])
    p_f_amt = strip_layout_width(style_input(c["hxNFFAmt"]["Properties"], height=38, radius=8))

    p_f_ok = strip_layout_width(c["hxNFFOK"]["Properties"])
    p_f_ok.update({
        "CheckboxBorderColor": f'=ColorValue("{C_TEAL}")',
        "CheckboxSize": "=20",
        "Color": f'=ColorValue("{C_INK}")',
        "FillPortions": "=1",
        "Height": "=38",
        "Size": "=10",
    })
    p_f_ok.pop("Visible", None)

    f_ok_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=If(hxNFFOK.Value, ColorValue("{C_GREEN_BDR}"), ColorValue("{C_TEAL_BDR}"))',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=If(hxNFFOK.Value, ColorValue("{C_GREEN_SOFT}"), ColorValue("{C_TEAL_SOFT}"))',
            "FillPortions": "=0",
            "Height": "=46",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=12",
            "PaddingRight": "=12",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
            "Visible": '=varNRStep = 2 && varNRPath = "645"',
        },
        variant="AutoLayout",
        children=[wrap("hxNFFOK", make_ctrl("Classic/CheckBox@2.1.0", p_f_ok))],
    )

    # --- STEP 2 (LPO / SOA / Invoice) ---
    q_head = sec_head(
        f'="<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK}\'>'
        f'<div style=\'font-size:18px;font-weight:700\'>" & If(varNRMode = "invoice", '
        f'{bi("\"Joindre et confirmer votre facture\"", "\"Attach and confirm your invoice\"")}, '
        f'{bi("\"Joindre et confirmer vos soumissions\"", "\"Attach and confirm your quotes\"")}) & "</div>'
        f'<div style=\'font-size:12.5px;color:{C_SUBTLE};margin-top:3px;line-height:1.5\'>" & If(varNRMode = "invoice", '
        f'{bi("\"Joignez le PDF ou la photo de la facture, vérifiez les montants lus par ROC, puis confirmez.\"", "\"Attach the invoice PDF or photo, verify the extracted vendor and totals, then Confirm invoice.\"")}, '
        f'varNRPath = "SOA", '
        f'{bi("\"Offre à commandes, jusqu’à 25 000 $ : le numéro d’OC et au moins 1 soumission du titulaire. Une à la fois.\"", "\"Standing offer, up to $25,000: the SOA number and at least 1 quote from the SOA holder. Add one quote at a time.\"")}, '
        f'{bi("\"Achat local, jusqu’à 5 000 $ : 1 soumission ≤ 1 000 $, 2 ≤ 2 500 $, 3 au-delà. Ajoutez une soumission à la fois.\"", "\"Local purchase, up to $5,000: 1 quote up to $1,000, 2 up to $2,500, 3 above that. Add one quote at a time.\"")}) & "</div></div>"',
        '=varNRStep = 2 && varNRPath <> "645"',
    )

    q_soa_lbl = make_ctrl(
        "Label@2.5.1",
        style_field_lbl({
            "Text": f'={bi("\"Numéro d’offre à commandes (OC) *\"", "\"Standing offer (SOA) number *\"")}',
            "Visible": '=varNRStep = 2 && varNRPath = "SOA"',
        }),
    )
    p_q_soa = strip_layout_width(style_input(c["hxNFQSOA"]["Properties"], height=38, radius=8))

    p_q_file = strip_layout_width(c["hxNFQFile"]["Properties"])
    p_q_file.update({"BorderColor": f'=ColorValue("{C_INPUT_BDR}")', "Height": "=144"})

    p_q_read_row = strip_layout_width(c["hxNFQReadRow"]["Properties"])
    p_q_read_row.pop("AlignInContainer", None)
    p_q_read_btn = style_teal_soft_btn(c["hxNFQRead"]["Properties"], height=34, radius=8)
    p_q_read_btn["Width"] = "=190"

    p_q_msg = strip_layout_width(c["hxNFQMsg"]["Properties"])
    p_q_msg["HtmlText"] = (
        f'=With({{m: varNRRead, has: hxNFvHas.Text = "1", isInv: varNRMode = "invoice", isSoa: varNRPath = "SOA"}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;font-size:12.5px;line-height:1.5\'>" & '
        f'If(varNRBusy, "<div style=\'padding:10px 14px;border-radius:10px;background:{C_BLUE_SOFT};border:1px solid {C_BLUE_BDR};color:{C_BLUE};font-weight:600\'>" & If(isInv, {bi("\"Lecture de la facture…\"", "\"Reading the invoice…\"")}, {bi("\"Lecture de la soumission…\"", "\"Reading the quote…\"")}) & "</div>", '
        f'!has, "", '
        f'!m.Ok, "<div style=\'padding:10px 14px;border-radius:10px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER}\'><b>" & If(m.Chars < 20, {bi("\"Aucun texte lisible (image numérisée).\"", "\"No readable text (scanned image).\"")}, {bi("\"Lecture impossible.\"", "\"Couldn’t read this file.\"")}) & "</b> <span style=\'color:{C_INK}\'>" & {bi("\"Entrez les détails à la main.\"", "\"Enter the details by hand.\"")} & "</span></div>", '
        f'm.Kind = "form", "<div style=\'padding:10px 14px;border-radius:10px;background:{C_RED_SOFT};border:1px solid {C_RED_BDR};color:{C_RED}\'><b>" & {bi("\"Ceci est un formulaire, pas une soumission\"", "\"This is a form, not a quote\"")} & If(IsBlank(m.FormNo), "", " (" & {esc_html("m.FormNo")} & ")") & ".</b> <span style=\'color:{C_INK}\'>" & {bi("\"Joignez la soumission ici. Un DND 645 suit son propre parcours (étape 1).\"", "\"Attach the quote here. A DND 645 goes on its own path (step 1).\"")} & "</span></div>", '
        f'"<div style=\'padding:10px 14px;border-radius:10px;background:{C_BLUE_SOFT};border:1px solid {C_BLUE_BDR};color:{C_INK}\'>'
        f'<div style=\'display:flex;align-items:center;gap:8px;flex-wrap:wrap\'>'
        f'<span style=\'font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:#DBEAFE;color:{C_BLUE}\'>" & If(m.Source = "ocr", "OCR", "PDF") & "</span>'
        f'<b style=\'color:{C_INK}\'>" & If(m.Source = "ocr", {bi("\"Lu par ROC.\"", "\"Read by OCR.\"")}, {bi("\"Lu dans le PDF.\"", "\"Read from the PDF.\"")}) & "</b>'
        f'</div>'
        f'<div style=\'font-size:12px;color:{C_MUTED};margin-top:4px\'>" & {bi("\"Vérifiez chaque champ et chaque ligne. Les cases en ambre demandent une attention particulière.\"", "\"Check each field and line against the document. Amber fields need a closer look.\"")} & "</div>" & '
        f'If(If(isInv, m.Kind in ["quote", "receipt", "packing_slip", "purchase_order", "statement", "credit_note", "order_confirmation", "email"], isSoa, m.Kind in ["invoice", "receipt", "packing_slip", "statement", "credit_note", "email"], m.Kind in ["invoice", "receipt", "packing_slip", "purchase_order", "statement", "credit_note", "order_confirmation", "email"]), '
        f'"<div style=\'margin-top:6px;padding:5px 9px;border-radius:7px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER};font-size:12px\'>&#9888; " & {bi("\"Ceci ressemble à\"", "\"This looks like\"")} & " " & Switch(m.Kind, "invoice", {bi("\"une facture\"", "\"an invoice\"")}, "quote", {bi("\"une soumission\"", "\"a quote\"")}, "receipt", {bi("\"un reçu\"", "\"a receipt\"")}, "packing_slip", {bi("\"un bordereau d’expédition\"", "\"a packing slip\"")}, "purchase_order", {bi("\"un bon de commande\"", "\"a purchase order\"")}, "email", {bi("\"un courriel\"", "\"an email\"")}, {bi("\"un autre type de document\"", "\"another kind of document\"")}) & ", " & If(isInv, {bi("\"pas à une facture.\"", "\"not an invoice.\"")}, {bi("\"pas à une soumission.\"", "\"not a quote.\"")}) & "</div>", "") & '
        f'If(isSoa && !IsBlank(m.SoaNo), "<div style=\'margin-top:6px;padding:5px 9px;border-radius:7px;background:{C_GREEN_SOFT};border:1px solid {C_GREEN_BDR};color:{C_GREEN};font-size:12px\'>&#10003; " & {bi("\"OC / Contrat : \"", "\"SOA / Contract: \"")} & "<b>" & {esc_html("m.SoaNo")} & "</b>" & If(IsBlank(m.CallUpNo), "", " &middot; " & {bi("\"Commande \"", "\"Call-up \"")} & {esc_html("m.CallUpNo")}) & If(IsBlank(m.SoaExpiry), "", " &middot; " & {bi("\"Expire \"", "\"Expires \"")} & m.SoaExpiry) & If(m.SoaCeiling > 0, " &middot; " & {bi("\"Plafond \"", "\"Ceiling \"")} & Text(m.SoaCeiling, "$#,##0.00", "en-US"), "") & "</div>", "") & '
        f'If(IsBlank(m.BadChecks), "", "<div style=\'margin-top:6px;padding:5px 9px;border-radius:7px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER};font-size:12px\'>&#9888; " & {esc_html("m.BadChecks")} & "</div>") & '
        f'If(m.Currency = "USD", "<div style=\'margin-top:6px;padding:5px 9px;border-radius:7px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER};font-size:12px\'>&#9888; " & {bi("\"Montants en dollars US.\"", "\"Amounts are in US dollars.\"")} & "</div>", "") & '
        f'If(m.DateAmb, "<div style=\'margin-top:6px;padding:5px 9px;border-radius:7px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER};font-size:12px\'>&#9888; " & {bi("\"Date ambiguë (jour ou mois) : vérifiez-la.\"", "\"The date could be read two ways (day or month): check it.\"")} & "</div>", "") & '
        f'If(m.ItemsN = 0, "<div style=\'margin-top:6px;font-size:11.5px;color:{C_SUBTLE}\'>" & {bi("\"Aucune ligne trouvée. Vous pouvez en ajouter ci-dessous.\"", "\"No line items were found on this quote. You can add them below.\"")} & "</div>", "") & '
        f'"</div>") & "</div>")'
    )

    p_q_lbl_a = strip_layout_width(c["hxNFQLblA"]["Properties"])
    p_q_lbl_a["HtmlText"] = (
        f'="<div style=\'display:flex;gap:8px;font-family:Segoe UI,sans-serif;font-size:11.5px;font-weight:600;color:{C_MUTED}\'>'
        f'<div style=\'flex:1\'>" & {bi("\"Fournisseur *\"", "\"Vendor *\"")} & "</div>'
        f'<div style=\'width:180px\'>" & If(varNRMode = "invoice", {bi("\"N° de facture\"", "\"Invoice #\"")}, {bi("\"N° de soumission\"", "\"Quote #\"")}) & "</div></div>"'
    )

    p_q_row_a = strip_layout_width(c["hxNFQRowA"]["Properties"])
    p_q_row_a.pop("AlignInContainer", None)
    p_q_row_a["Height"] = "=38"
    p_q_vendor = style_input(c["hxNFQVendor"]["Properties"], height=38, radius=8, keep_border=True)
    p_q_vendor.update({
        "BorderColor": f'=If(hxNFvHas.Text = "1" && varNRRead.Ok && varNRRead.VendorConf in ["low", "medium"], ColorValue("{C_AMBER}"), ColorValue("{C_INPUT_BDR}"))',
        "BorderThickness": '=If(hxNFvHas.Text = "1" && varNRRead.Ok && varNRRead.VendorConf in ["low", "medium"], 1.5, 1)',
        "Fill": f'=If(hxNFvHas.Text = "1" && varNRRead.Ok && varNRRead.VendorConf in ["low", "medium"], ColorValue("{C_AMBER_SOFT}"), ColorValue("{C_CARD}"))',
    })
    p_q_no = style_input(c["hxNFQNo"]["Properties"], height=38, radius=8)
    p_q_no["Width"] = "=180"

    p_q_lbl_b = strip_layout_width(c["hxNFQLblB"]["Properties"])
    p_q_lbl_b["HtmlText"] = (
        f'="<div style=\'display:flex;gap:8px;font-family:Segoe UI,sans-serif;font-size:11.5px;font-weight:600;color:{C_MUTED}\'>'
        f'<div style=\'width:148px\'>" & If(varNRMode = "invoice", {bi("\"Date\"", "\"Invoice date\"")}, {bi("\"Date\"", "\"Quote date\"")}) & "</div>'
        f'<div style=\'flex:1\'>" & {bi("\"Avant taxes\"", "\"Before tax\"")} & "</div>'
        f'<div style=\'flex:1\'>" & {bi("\"Taxes\"", "\"Tax\"")} & "</div>'
        f'<div style=\'flex:1\'>" & {bi("\"Total général *\"", "\"Grand total *\"")} & "</div></div>"'
    )

    p_q_row_b = strip_layout_width(c["hxNFQRowB"]["Properties"])
    p_q_row_b.pop("AlignInContainer", None)
    p_q_row_b["Height"] = "=38"
    p_q_date = dict(c["hxNFQDate"]["Properties"])
    p_q_date.update({
        "BorderColor": f'=If(hxNFvHas.Text = "1" && varNRRead.Ok && varNRRead.DateConf in ["low", "medium"], ColorValue("{C_AMBER}"), ColorValue("{C_INPUT_BDR}"))',
        "Color": f'=ColorValue("{C_INK}")',
        "Height": "=38",
        "IconBackground": f'=ColorValue("{C_TEAL}")',
        "Size": "=10",
        "Width": "=148",
    })
    p_q_sub = style_input(c["hxNFQSub"]["Properties"], height=38, radius=8)
    p_q_tax = style_input(c["hxNFQTax"]["Properties"], height=38, radius=8)
    p_q_total = style_input(c["hxNFQTotal"]["Properties"], height=38, radius=8, keep_border=True)
    p_q_total.update({
        "BorderColor": f'=If(hxNFvHas.Text = "1" && varNRRead.Ok && varNRRead.TotalConf in ["low", "medium"], ColorValue("{C_AMBER}"), ColorValue("{C_INPUT_BDR}"))',
        "BorderThickness": '=If(hxNFvHas.Text = "1" && varNRRead.Ok && varNRRead.TotalConf in ["low", "medium"], 1.5, 1)',
        "Fill": f'=If(hxNFvHas.Text = "1" && varNRRead.Ok && varNRRead.TotalConf in ["low", "medium"], ColorValue("{C_AMBER_SOFT}"), ColorValue("{C_CARD}"))',
    })

    # Line items header & gallery (widths stay aligned down to 492px narrow split!)
    p_l_head = strip_layout_width(c["hxNFLHead"]["Properties"])
    p_l_head["HtmlText"] = (
        f'="<div style=\'font-family:Segoe UI,sans-serif;padding-top:6px\'>'
        f'<div style=\'display:flex;align-items:center;justify-content:space-between\'>'
        f'<span style=\'font-size:12.5px;font-weight:700;color:{C_INK}\'>" & {bi("\"Lignes\"", "\"Line items\"")} & " <span style=\'display:inline-block;padding:1px 7px;border-radius:999px;background:{C_TRACK};color:{C_MUTED};font-size:11px;font-weight:600\'>" & CountRows(Filter(colNRLines, !Removed)) & "</span></span>'
        f'<span style=\'color:{C_SUBTLE};font-size:11px\'>" & {bi("\"Modifiez pour corriger · ✕ retire\"", "\"Edit to fix · ✕ removes\"")} & "</span>'
        f'</div>'
        f'<div style=\'display:flex;gap:4px;margin-top:6px;padding:6px 8px;background:{C_WELL};border:1px solid {C_BORDER};border-radius:8px;font-size:11px;font-weight:600;color:{C_SUBTLE}\'>'
        f'<div style=\'flex:1\'>" & {bi("\"Description\"", "\"Description\"")} & "</div>'
        f'<div style=\'width:56px;text-align:right\'>" & {bi("\"Qté\"", "\"Qty\"")} & "</div>'
        f'<div style=\'width:80px;text-align:right\'>" & {bi("\"Prix unit.\"", "\"Unit price\"")} & "</div>'
        f'<div style=\'width:86px;text-align:right\'>" & {bi("\"Montant\"", "\"Amount\"")} & "</div>'
        f'<div style=\'width:28px\'></div></div></div>"'
    )

    p_l_gal = strip_layout_width(c["hxNFLGal"]["Properties"])
    p_l_gal.pop("AlignInContainer", None)

    p_l_desc = style_input(c["hxNFLDesc"]["Properties"], height=32, radius=6)
    p_l_desc.update({"PaddingLeft": "=8", "PaddingRight": "=6", "Size": "=9.5", "Width": "=Max(120, Parent.TemplateWidth - 266)", "Y": "=3"})
    p_l_qty = style_input(c["hxNFLQty"]["Properties"], height=32, radius=6)
    p_l_qty.update({"PaddingLeft": "=4", "PaddingRight": "=6", "Size": "=9.5", "Width": "=56", "X": "=Parent.TemplateWidth - 262", "Y": "=3"})
    p_l_price = style_input(c["hxNFLPrice"]["Properties"], height=32, radius=6)
    p_l_price.update({"PaddingLeft": "=4", "PaddingRight": "=6", "Size": "=9.5", "Width": "=80", "X": "=Parent.TemplateWidth - 202", "Y": "=3"})
    p_l_amt = style_input(c["hxNFLAmt"]["Properties"], height=32, radius=6, keep_border=True)
    p_l_amt.update({
        "BorderColor": f'=If(!IsBlank(Value(hxNFLQty.Text)) && !IsBlank(Value(hxNFLPrice.Text)) && !IsBlank(Value(Self.Text)) && Abs(Value(hxNFLQty.Text) * Value(hxNFLPrice.Text) - Value(Self.Text)) > 0.015, ColorValue("{C_AMBER}"), ColorValue("{C_INPUT_BDR}"))',
        "Fill": f'=If(!IsBlank(Value(hxNFLQty.Text)) && !IsBlank(Value(hxNFLPrice.Text)) && !IsBlank(Value(Self.Text)) && Abs(Value(hxNFLQty.Text) * Value(hxNFLPrice.Text) - Value(Self.Text)) > 0.015, ColorValue("{C_AMBER_SOFT}"), ColorValue("{C_CARD}"))',
        "PaddingLeft": "=4",
        "PaddingRight": "=6",
        "Size": "=9.5",
        "Width": "=86",
        "X": "=Parent.TemplateWidth - 118",
        "Y": "=3",
    })
    p_l_del = dict(c["hxNFLDel"]["Properties"])
    p_l_del.update({
        "Color": f'=ColorValue("{C_FAINT}")',
        "HoverColor": f'=ColorValue("{C_RED}")',
        "HoverFill": f'=ColorValue("{C_RED_SOFT}")',
        "PressedColor": f'=ColorValue("{C_RED}")',
        "PressedFill": '=ColorValue("#FEE2E2")',
        "RadiusBottomLeft": "=6",
        "RadiusBottomRight": "=6",
        "RadiusTopLeft": "=6",
        "RadiusTopRight": "=6",
        "X": "=Parent.TemplateWidth - 28",
        "Y": "=3",
    })

    p_l_add_row = strip_layout_width(c["hxNFLAddRow"]["Properties"])
    p_l_add_row.pop("AlignInContainer", None)
    p_l_add = style_soft_btn(c["hxNFLAdd"]["Properties"], height=30, radius=7)
    p_l_add["Size"] = "=9.5"
    p_l_undo = style_soft_btn(c["hxNFLUndo"]["Properties"], height=30, radius=7)
    p_l_undo["Size"] = "=9.5"

    p_q_sums = strip_layout_width(c["hxNFQSums"]["Properties"])
    p_q_sums["HtmlText"] = (
        f'=With({{s: Coalesce(Value(hxNFQSub.Text), 0), t: Coalesce(Value(hxNFQTax.Text), 0), '
        f'g: Coalesce(Value(hxNFQTotal.Text), 0), n: CountRows(hxNFLGal.AllItems), ls: Sum(hxNFLGal.AllItems, Value(hxNFLAmt.Text))}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;font-size:12px;line-height:1.5;display:flex;flex-direction:column;gap:4px\'>" & '
        f'If(s > 0 && g > 0, If(Abs(s + t - g) < 0.015, '
        f'"<div style=\'padding:5px 10px;border-radius:8px;background:{C_GREEN_SOFT};border:1px solid {C_GREEN_BDR};color:{C_GREEN};font-weight:600\'>&#10003; " & {bi("\"Total avant taxes + taxes = total général\"", "\"Total before tax + tax = grand total\"")} & "</div>", '
        f'"<div style=\'padding:5px 10px;border-radius:8px;background:{C_RED_SOFT};border:1px solid {C_RED_BDR};color:{C_RED};font-weight:600\'>&#10007; " & {bi("\"Total avant taxes + taxes donne\"", "\"Total before tax + tax is\"")} & " " & Text(s + t, "$#,##0.00", "en-US") & ", " & {bi("\"pas le total général\"", "\"not the grand total\"")} & " (" & Text(g, "$#,##0.00", "en-US") & ")</div>"), "") & '
        f'If(n > 0 && s > 0, If(Abs(ls - s) < 0.015, '
        f'"<div style=\'padding:5px 10px;border-radius:8px;background:{C_GREEN_SOFT};border:1px solid {C_GREEN_BDR};color:{C_GREEN};font-weight:600\'>&#10003; " & {bi("\"Les lignes correspondent au total avant taxes\"", "\"The lines add up to the total before tax\"")} & "</div>", '
        f'"<div style=\'padding:5px 10px;border-radius:8px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER};font-weight:600\'>&#9888; " & {bi("\"Les lignes donnent\"", "\"The lines add up to\"")} & " " & Text(ls, "$#,##0.00", "en-US") & ", " & {bi("\"pas le total avant taxes.\"", "\"not the total before tax. Check the amounts.\"")} & "</div>"), "") & "</div>")'
    )

    p_q_ok = strip_layout_width(c["hxNFQOK"]["Properties"])
    p_q_ok.update({
        "CheckboxBorderColor": f'=ColorValue("{C_TEAL}")',
        "CheckboxSize": "=20",
        "Color": f'=ColorValue("{C_INK}")',
        "FillPortions": "=1",
        "Height": "=38",
        "Size": "=10",
    })
    p_q_ok.pop("Visible", None)

    q_ok_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=If(hxNFQOK.Value, ColorValue("{C_GREEN_BDR}"), ColorValue("{C_TEAL_BDR}"))',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=If(hxNFQOK.Value, ColorValue("{C_GREEN_SOFT}"), ColorValue("{C_TEAL_SOFT}"))',
            "FillPortions": "=0",
            "Height": "=46",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=12",
            "PaddingRight": "=12",
            "RadiusBottomLeft": "=10",
            "RadiusBottomRight": "=10",
            "RadiusTopLeft": "=10",
            "RadiusTopRight": "=10",
            "Visible": '=varNRStep = 2 && varNRPath <> "645" && hxNFQFile.AttachmentsCount = 1',
        },
        variant="AutoLayout",
        children=[wrap("hxNFQOK", make_ctrl("Classic/CheckBox@2.1.0", p_q_ok))],
    )

    p_q_btn_row = strip_layout_width(c["hxNFQBtnRow"]["Properties"])
    p_q_btn_row.pop("AlignInContainer", None)
    p_q_btn_row["Height"] = "=38"
    p_q_add = style_primary_btn(c["hxNFQAdd"]["Properties"], height=38, radius=8)
    p_q_add["Width"] = "=196"
    p_q_clear = style_danger_soft_btn(c["hxNFQClear"]["Properties"], height=38, radius=8)
    p_q_clear["Width"] = "=210"

    p_q_list = strip_layout_width(c["hxNFQList"]["Properties"])
    p_q_list["HtmlText"] = (
        f'=With({{n: CountRows(colNRQ), selN: Value(hxNFvSelN.Text), lowN: Value(hxNFvLowN.Text), '
        f'cost: Value(hxNFvCost.Text, "en-US"), mx: Value(hxNFvMax.Text), need: Value(hxNFvNeed.Text)}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_MUTED};border-top:1px solid {C_BORDER};padding-top:12px;margin-top:4px\'>'
        f'<div style=\'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px\'>'
        f'<b style=\'color:{C_INK};font-size:13px\'>" & If(varNRMode = "invoice", {bi("\"Factures confirmées\"", "\"Confirmed invoices\"")}, {bi("\"Soumissions confirmées\"", "\"Confirmed quotes\"")}) & " (" & n & ")</b>'
        f'</div>" & '
        f'If(n = 0, "<div style=\'padding:10px 12px;border-radius:8px;background:{C_WELL};border:1px dashed {C_INPUT_BDR};color:{C_SUBTLE};font-size:12px\'>" & If(varNRMode = "invoice", {bi("\"Aucune encore. Joignez une facture ci-dessus, vérifiez-la, puis confirmez.\"", "\"None yet. Attach an invoice above, verify it, then Confirm invoice.\"")}, {bi("\"Aucune encore. Joignez une soumission ci-dessus, vérifiez-la, puis confirmez.\"", "\"None yet. Attach a quote above, check it, then Confirm quote.\"")}) & "</div>", '
        f'Concat(Sort(colNRQ, Amount), '
        f'"<div style=\'padding:8px 12px;margin-bottom:6px;border-radius:10px;border:1px solid " & If(N = selN, "{C_TEAL_BDR}", "{C_BORDER}") & ";background:" & If(N = selN, "{C_TEAL_SOFT}", "{C_WELL}") & "\'>'
        f'<div style=\'display:flex;align-items:center;justify-content:space-between;gap:8px\'>'
        f'<span style=\'color:{C_INK};font-weight:700\'>" & If(N = selN, "&#10003; ", "") & {esc_html("Vendor")} & If(n > 1 && N = lowN, " <span style=\'font-size:10.5px;padding:1px 6px;border-radius:999px;background:{C_GREEN_SOFT};color:{C_GREEN};font-weight:600\'>" & {bi("\"plus basse\"", "\"lowest\"")} & "</span>", "") & "</span>'
        f'<span style=\'color:{C_INK};font-weight:700;font-variant-numeric:tabular-nums\'>" & Text(Amount, "$#,##0.00", "en-US") & "</span>'
        f'</div>'
        f'<div style=\'color:{C_SUBTLE};font-size:11.5px;margin-top:2px\'>" & If(IsBlank(QuoteNo), "", "# " & {esc_html("QuoteNo")} & " &middot; ") & If(IsBlank(QuoteDate), "", Text(QuoteDate, "yyyy-mm-dd") & " &middot; ") & {esc_html("FileName")} & " &middot; " & If(!HasRead, {bi("\"saisie à la main\"", "\"entered by hand\"")}, ReadEdited, {bi("\"confirmée avec corrections\"", "\"confirmed with corrections\"")}, {bi("\"confirmée telle que lue\"", "\"confirmed as read\"")}) & "</div></div>")) & '
        f'"<div style=\'margin-top:8px;display:flex;flex-direction:column;gap:4px;font-size:12px\'>" & '
        f'If(varNRMode = "invoice", "", "<div style=\'color:" & If(n >= need, "{C_GREEN}", "{C_RED}") & ";font-weight:600\'>" & If(n >= need, "&#10003; ", "&#10007; ") & {bi("\"Soumissions : \"", "\"Quotes: \"")} & n & {bi("\" sur \"", "\" of \"")} & need & If(varNRPath = "SOA", "", " (PAM)") & "</div>") & '
        f'If(n = 0 || varNRMode = "invoice", "", "<div style=\'color:" & If(cost <= mx, "{C_GREEN}", "{C_RED}") & ";font-weight:600\'>" & If(cost <= mx, "&#10003; ", "&#10007; ") & If(cost > mx, If(varNRPath = "SOA", {bi("\"Au-delà de la limite de l’unité (25 000 $). Communiquer avec G4/Approvisionnement.\"", "\"Over the unit limit ($25,000). Contact G4/Supply for a contract.\"")}, {bi("\"Au-delà de la limite BCL (5 000 $).\"", "\"Over the LPO limit ($5,000). Choose SOA or contact G4/Supply.\"")}), {bi("\"Dans la limite (\"", "\"Within the limit (\"")} & Text(mx, "$#,##0", "en-US") & ")") & "</div>") & '
        f'If(varNRPath = "SOA" && varNRMode <> "invoice", "<div style=\'color:" & If(!IsBlank(Trim(hxNFQSOA.Text)), "{C_GREEN}", "{C_RED}") & ";font-weight:600\'>" & If(!IsBlank(Trim(hxNFQSOA.Text)), "&#10003; ", "&#10007; ") & If(IsBlank(Trim(hxNFQSOA.Text)), {bi("\"Numéro d’OC requis\"", "\"SOA number required\"")}, {bi("\"OC \"", "\"SOA \"")} & {esc_html("Trim(hxNFQSOA.Text)")}) & "</div>", "") & '
        f'If(hxNFvNotLow.Text = "1", "<div style=\'color:" & If(!IsBlank(Trim(hxNFQWhy.Text)), "{C_GREEN}", "{C_RED}") & ";font-weight:600\'>" & If(!IsBlank(Trim(hxNFQWhy.Text)), "&#10003; ", "&#10007; ") & If(IsBlank(Trim(hxNFQWhy.Text)), {bi("\"Raison requise : la soumission retenue n’est pas la plus basse\"", "\"Reason required: the quote to use isn’t the lowest\"")}, {bi("\"Raison fournie pour ne pas retenir la plus basse\"", "\"Reason given for not using the lowest quote\"")}) & "</div>", "") & '
        f'If(hxNFQFile.AttachmentsCount = 1, "<div style=\'padding:5px 10px;border-radius:8px;background:{C_AMBER_SOFT};border:1px solid {C_AMBER_BDR};color:{C_AMBER};font-weight:600\'>&#9888; " & {bi("\"Le fichier joint n’est pas encore confirmé. Confirmez-le ou retirez-le.\"", "\"The attached file isn’t confirmed yet. Confirm it or remove it.\"")} & "</div>", "") & '
        f'"</div></div>")'
    )

    p_q_use_lbl = style_field_lbl(c["hxNFQUseLbl"]["Properties"])
    p_q_use = strip_layout_width(c["hxNFQUse"]["Properties"])
    p_q_use.update({
        "BorderColor": f'=ColorValue("{C_INPUT_BDR}")',
        "ChevronBackground": f'=ColorValue("{C_WELL}")',
        "ChevronFill": f'=ColorValue("{C_MUTED}")',
        "Color": f'=ColorValue("{C_INK}")',
        "Fill": f'=ColorValue("{C_CARD}")',
        "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
        "Font": "=Font.'Segoe UI'",
        "Height": "=38",
        "HoverBorderColor": f'=ColorValue("{C_SUBTLE}")',
        "SelectionColor": "=Color.White",
        "SelectionFill": f'=ColorValue("{C_TEAL}")',
        "Size": "=10",
    })
    p_q_why = strip_layout_width(style_input(c["hxNFQWhy"]["Properties"], height=38, radius=8))

    # --- STEP 3: About the Purchase ---
    a_head = sec_head(
        f'="<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK}\'>'
        f'<div style=\'font-size:18px;font-weight:700\'>" & {bi("\"À propos de l’achat\"", "\"About the purchase\"")} & "</div>'
        f'<div style=\'font-size:12.5px;color:{C_SUBTLE};margin-top:3px;line-height:1.5\'>" & {bi("\"Indiquez au FMC qui en a besoin, quoi, quand, où et pourquoi.\"", "\"Tell the FMC who needs it, what it is, when, where and why.\"")} & "</div>'
        f'</div>"',
        "=varNRStep = 3",
    )

    p_ci_lbl = style_field_lbl(c["hxNFCILbl"]["Properties"])
    p_ci_row = strip_layout_width(c["hxNFCIRow"]["Properties"])
    p_ci_row.pop("AlignInContainer", None)
    p_ci_row["Height"] = "=40"

    def style_ci_btn(props: dict, key: str) -> dict:
        p = strip_pos(props)
        sel = f'(varNRCI = "{key}")'
        p.update({
            "BorderColor": f'=If({sel}, ColorValue("{C_TEAL}"), ColorValue("{C_INPUT_BDR}"))',
            "BorderThickness": f"=If({sel}, 1.5, 1)",
            "Color": f'=If({sel}, Color.White, ColorValue("{C_MUTED}"))',
            "Fill": f'=If({sel}, ColorValue("{C_TEAL}"), ColorValue("{C_CARD}"))',
            "FillPortions": "=1",
            "FocusedBorderColor": f'=ColorValue("{C_TEAL}")',
            "FocusedBorderThickness": "=2",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": f"=If({sel}, FontWeight.Semibold, FontWeight.Normal)",
            "Height": "=38",
            "HoverBorderColor": f'=If({sel}, ColorValue("{C_TEAL_DARK}"), ColorValue("{C_SUBTLE}"))',
            "HoverColor": f'=If({sel}, Color.White, ColorValue("{C_INK}"))',
            "HoverFill": f'=If({sel}, ColorValue("{C_TEAL_DARK}"), ColorValue("{C_WELL}"))',
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PressedColor": f'=If({sel}, Color.White, ColorValue("{C_INK}"))',
            "PressedFill": f'=If({sel}, ColorValue("{C_TEAL_PRESSED}"), ColorValue("{C_TRACK}"))',
            "RadiusBottomLeft": "=8",
            "RadiusBottomRight": "=8",
            "RadiusTopLeft": "=8",
            "RadiusTopRight": "=8",
            "Size": "=10",
        })
        return p

    p_ci_om = style_ci_btn(c["hxNFCIOM"]["Properties"], "510")
    p_ci_pay = style_ci_btn(c["hxNFCIPay"]["Properties"], "512")

    who_when_lbl = make_ctrl(
        "HtmlViewer@2.1.0",
        {
            "AutoHeight": "=true",
            "HtmlText": (
                f'="<div style=\'display:flex;gap:10px;font-family:Segoe UI,sans-serif;font-size:11.5px;font-weight:600;color:{C_MUTED};padding-top:4px\'>'
                f'<div style=\'flex:1\'>" & FcrLabels.Who & " *</div>'
                f'<div style=\'width:190px\'>" & FcrLabels.When & " *</div></div>"'
            ),
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=0",
            "PaddingLeft": "=0",
            "PaddingRight": "=0",
            "PaddingTop": "=0",
            "Visible": "=varNRStep = 3",
        },
    )

    p_who = strip_layout_width(style_input(c["hxNFWho"]["Properties"], height=38, radius=8))
    p_who["FillPortions"] = "=1"
    p_who.pop("Visible", None)

    p_when = dict(c["hxNFWhen"]["Properties"])
    p_when.update({
        "BorderColor": f'=ColorValue("{C_INPUT_BDR}")',
        "Color": f'=ColorValue("{C_INK}")',
        "Height": "=38",
        "IconBackground": f'=ColorValue("{C_TEAL}")',
        "Size": "=10",
        "Width": "=190",
    })
    p_when.pop("Visible", None)

    who_when_row = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "FillPortions": "=0",
            "Height": "=38",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Visible": "=varNRStep = 3",
        },
        variant="AutoLayout",
        children=[
            wrap("hxNFWho", make_ctrl("Classic/TextInput@2.3.2", p_who)),
            wrap("hxNFWhen", make_ctrl("Classic/DatePicker@2.6.0", p_when)),
        ],
    )

    p_where_lbl = style_field_lbl(c["hxNFWhereLbl"]["Properties"])
    p_where = strip_layout_width(style_input(c["hxNFWhere"]["Properties"], height=38, radius=8))

    p_what_lbl = style_field_lbl(c["hxNFWhatLbl"]["Properties"])
    p_what = strip_layout_width(style_input(c["hxNFWhat"]["Properties"], height=76, radius=8))

    p_why_lbl = style_field_lbl(c["hxNFWhyLbl"]["Properties"])
    p_why = strip_layout_width(style_input(c["hxNFWhy"]["Properties"], height=76, radius=8))

    p_a_amt = strip_layout_width(c["hxNFAAmt"]["Properties"])
    p_a_amt["HtmlText"] = (
        f'=With({{cost: Value(hxNFvCost.Text, "en-US"), '
        f'avail: With({{io: fcrIO}}, If(!io.HasSplit, io.TotAvailable, varNRCI = "510", io.OMAvailable, io.PayAvailable))}}, '
        f'With({{over: !IsBlank(varNRCI) && !IsBlank(avail) && cost > avail}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;font-size:12.5px;border-radius:10px;padding:12px 14px;margin-top:4px;'
        f'background:" & If(over, "{C_RED_SOFT}", "{C_TEAL_SOFT}") & ";border:1px solid " & If(over, "{C_RED_BDR}", "{C_TEAL_BDR}") & ";color:{C_INK}\'>'
        f'<div style=\'display:flex;align-items:center;justify-content:space-between\'>'
        f'<span style=\'font-weight:600;color:" & If(over, "{C_RED}", "{C_TEAL_DARK}") & "\'>" & {bi("\"Montant demandé\"", "\"Amount requested\"")} & "</span>'
        f'<b style=\'font-size:16px;font-variant-numeric:tabular-nums;color:" & If(over, "{C_RED}", "{C_INK}") & "\'>" & Text(cost, "$#,##0.00", "en-US") & "</b>'
        f'</div>'
        f'<div style=\'color:{C_SUBTLE};font-size:11.5px;margin-top:2px\'>" & If(varNRPath = "645", {bi("\"De l’étape DND 645\"", "\"From the DND 645 step\"")}, {bi("\"Total général de la soumission retenue\"", "\"Grand total of the quote to use\"")}) & If(IsBlank(avail), "", " &middot; " & {bi("\"Disponible : \"", "\"Available: \"")} & Text(avail, "$#,##0.00", "en-US")) & "</div>" & '
        f'If(over, "<div style=\'color:{C_RED};font-size:12px;font-weight:600;margin-top:6px\'>&#9888; " & FcrLabels.Over & "</div>", "") & "</div>"))'
    )

    # --- STEP 4: Review & Send Executive Dossier ---
    r_head = sec_head(
        f'="<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK}\'>'
        f'<div style=\'font-size:18px;font-weight:700\'>" & {bi("\"Vérifier et envoyer\"", "\"Review and send\"")} & "</div>'
        f'<div style=\'font-size:12.5px;color:{C_SUBTLE};margin-top:3px;line-height:1.5\'>" & {bi("\"Vérifiez ce dossier récapitulatif une dernière fois avant de l’envoyer au FMC.\"", "\"Review this request summary once more before sending to the FMC.\"")} & "</div>'
        f'</div>"',
        "=varNRStep = 4",
    )

    p_rev = strip_layout_width(c["hxNFRev"]["Properties"])
    p_rev["HtmlText"] = (
        f'=With({{cost: Value(hxNFvCost.Text, "en-US"), '
        f'avail: With({{io: fcrIO}}, If(!io.HasSplit, io.TotAvailable, varNRCI = "510", io.OMAvailable, io.PayAvailable)), '
        f'f: fcrIOFMC, selN: Value(hxNFvSelN.Text), is645: varNRPath = "645"}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;font-size:12.5px;color:{C_INK}\'>'
        f'<div style=\'border:1px solid {C_BORDER};border-radius:12px;overflow:hidden;background:{C_CARD}\'>'
        f'<div style=\'background:{C_WELL};padding:12px 16px;border-bottom:1px solid {C_BORDER};display:flex;align-items:center;justify-content:space-between\'>'
        f'<div><div style=\'font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:{C_SUBTLE}\'>" & {bi("\"Dossier de demande\"", "\"Procurement dossier\"")} & "</div>'
        f'<div style=\'font-size:14px;font-weight:700;color:{C_INK};margin-top:2px\'>" & Switch(varNRPath, "645", {bi("\"DND 645 – demande de transport\"", "\"DND 645 – transport request\"")}, "SOA", {bi("\"OC – offre à commandes \"", "\"SOA – standing offer \"")} & {esc_html("Trim(hxNFQSOA.Text)")}, {bi("\"BCL – bon de commande local\"", "\"LPO – local purchase order\"")}) & "</div></div>'
        f'<div style=\'text-align:right\'><div style=\'font-size:11px;color:{C_SUBTLE};font-weight:600\'>" & {bi("\"Montant demandé\"", "\"Amount requested\"")} & "</div>'
        f'<div style=\'font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;color:{C_TEAL_DARK}\'>" & Text(cost, "$#,##0.00", "en-US") & "</div></div>'
        f'</div>'
        f'<table style=\'width:100%;border-collapse:collapse;font-size:12.5px\'>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top;width:140px\'>" & {bi("\"Documents\"", "\"Documents\"")} & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK}\'>" & If(is645, {esc_html("First(hxNFFFile.Attachments).DisplayName")} & If(hxNFvFHas.Text = "1", " &middot; " & {bi("\"bloc du code FIN \"", "\"fin code block \"")} & If(varNRForm.FCFilled = 0, {bi("\"vide\"", "\"empty\"")}, {bi("\"contient déjà des données\"", "\"already has entries\"")}), ""), Concat(Sort(colNRQ, Amount), If(N = selN, "<b>&#10003; ", "") & {esc_html("Vendor")} & " &middot; " & Text(Amount, "$#,##0.00", "en-US") & If(N = selN, "</b> <span style=\'color:{C_GREEN};font-weight:600\'>" & {bi("\"(retenue)\"", "\"(quote to use)\"")} & "</span>", "") & " <span style=\'color:{C_SUBTLE};font-size:11.5px\'>" & If(IsBlank(QuoteNo), "", "# " & {esc_html("QuoteNo")} & " &middot; ") & If(!HasRead, {bi("\"saisie à la main\"", "\"entered by hand\"")}, ReadEdited, {bi("\"confirmée avec corrections\"", "\"confirmed with corrections\"")}, {bi("\"confirmée telle que lue\"", "\"confirmed as read\"")}) & "</span>", "<br>") & If(hxNFvNotLow.Text = "1", "<br><span style=\'color:{C_AMBER}\'>" & {bi("\"Pas la plus basse : \"", "\"Not the lowest: \"")} & {esc_html("Trim(hxNFQWhy.Text)")} & "</span>", "")) & "</td></tr>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & FcrLabels.Who & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK};font-weight:500\'>" & {esc_html("Trim(hxNFWho.Text)")} & "</td></tr>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & FcrLabels.What & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK}\'>" & {esc_html("Trim(hxNFWhat.Text)")} & "</td></tr>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & FcrLabels.When & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK}\'>" & Text(hxNFWhen.SelectedDate, "yyyy-mm-dd") & "</td></tr>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & FcrLabels.Where & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK}\'>" & {esc_html("Trim(hxNFWhere.Text)")} & "</td></tr>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & FcrLabels.Why & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK}\'>" & {esc_html("Trim(hxNFWhy.Text)")} & "</td></tr>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Imputer à\"", "\"Charge to\"")} & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK};font-weight:600\'>" & Switch(varNRCI, "510", FcrLabels.CIOM, "512", FcrLabels.CIPay, "–") & "</td></tr>'
        f'<tr style=\'border-bottom:1px solid {C_TRACK}\'><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Solde du compte\"", "\"Account balance\"")} & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK}\'>" & If(IsBlank(avail), "–", Text(avail, "$#,##0.00", "en-US") & " &rarr; <b style=\'color:" & If(avail - cost < 0, "{C_RED}", "{C_GREEN}") & "\'>" & Text(avail - cost, "$#,##0.00", "en-US") & "</b> " & {bi("\"après cette demande\"", "\"after this request\"")}) & "</td></tr>'
        f'<tr><td style=\'padding:9px 16px;color:{C_SUBTLE};white-space:nowrap;vertical-align:top\'>" & {bi("\"Destinataire\"", "\"Goes to\"")} & "</td><td style=\'padding:9px 16px 9px 0;color:{C_INK}\'>" & If(IsBlank(f.PrimaryFMCEmail), "<span style=\'color:{C_RED};font-weight:600\'>" & FcrLabels.NoFMC & "</span>", {esc_html("If(tstOn, fcrMeName, f.PrimaryFMCName)")} & If(tstOn || IsBlank(f.BackupFMCName), "", " (" & FcrLabels.Backup & " " & {esc_html("f.BackupFMCName")} & ")")) & "</td></tr>'
        f'</table></div>'
        f'<div style=\'font-size:12px;color:{C_SUBTLE};margin-top:10px;padding:8px 12px;background:{C_WELL};border:1px solid {C_BORDER};border-radius:8px\'>&#128274;&nbsp; " & {bi("\"Rien n’est envoyé avant d’appuyer sur Envoyer au FMC. Utilisez Précédent ou les étapes ci-dessus pour modifier.\"", "\"Nothing is sent until you press Send to FMC. Use Back or the top step pills to change anything.\"")} & "</div></div>")'
    )

    # Line item gallery node
    gal_node = make_ctrl(
        "Gallery@2.15.0",
        p_l_gal,
        variant="Vertical",
        children=[
            wrap("hxNFLDesc", make_ctrl("Classic/TextInput@2.3.2", p_l_desc)),
            wrap("hxNFLQty", make_ctrl("Classic/TextInput@2.3.2", p_l_qty)),
            wrap("hxNFLPrice", make_ctrl("Classic/TextInput@2.3.2", p_l_price)),
            wrap("hxNFLAmt", make_ctrl("Classic/TextInput@2.3.2", p_l_amt)),
            wrap("hxNFLDel", make_ctrl("Classic/Button@2.2.0", p_l_del)),
        ],
    )

    form_card_children = [
        # Step 1
        wrap("hxNFS1Head", s1_head),
        wrap("hxNFC645", card_645),
        wrap("hxNFCLPO", card_lpo),
        wrap("hxNFCSOA", card_soa),
        wrap("hxNFS1Info", s1_info),
        # Step 2 (645)
        wrap("hxNFFHead", f_head),
        wrap("hxNFFFile", make_ctrl("ModernAttachments@1.4.0", p_f_file)),
        wrap(
            "hxNFFReadRow",
            make_ctrl(
                "GroupContainer@1.5.0",
                p_f_read_row,
                variant="AutoLayout",
                children=[wrap("hxNFFRead", make_ctrl("Classic/Button@2.2.0", p_f_read_btn))],
            ),
        ),
        wrap("hxNFFMsg", make_ctrl("HtmlViewer@2.1.0", p_f_msg)),
        wrap("hxNFFAmtLbl", make_ctrl("Label@2.5.1", p_f_amt_lbl)),
        wrap("hxNFFAmt", make_ctrl("Classic/TextInput@2.3.2", p_f_amt)),
        wrap("hxNFFOKCard", f_ok_card),
        # Step 2 (LPO / SOA / Invoice)
        wrap("hxNFQHead", q_head),
        wrap("hxNFQSOALbl", q_soa_lbl),
        wrap("hxNFQSOA", make_ctrl("Classic/TextInput@2.3.2", p_q_soa)),
        wrap("hxNFQFile", make_ctrl("ModernAttachments@1.4.0", p_q_file)),
        wrap(
            "hxNFQReadRow",
            make_ctrl(
                "GroupContainer@1.5.0",
                p_q_read_row,
                variant="AutoLayout",
                children=[wrap("hxNFQRead", make_ctrl("Classic/Button@2.2.0", p_q_read_btn))],
            ),
        ),
        wrap("hxNFQMsg", make_ctrl("HtmlViewer@2.1.0", p_q_msg)),
        wrap("hxNFQLblA", make_ctrl("HtmlViewer@2.1.0", p_q_lbl_a)),
        wrap(
            "hxNFQRowA",
            make_ctrl(
                "GroupContainer@1.5.0",
                p_q_row_a,
                variant="AutoLayout",
                children=[
                    wrap("hxNFQVendor", make_ctrl("Classic/TextInput@2.3.2", p_q_vendor)),
                    wrap("hxNFQNo", make_ctrl("Classic/TextInput@2.3.2", p_q_no)),
                ],
            ),
        ),
        wrap("hxNFQLblB", make_ctrl("HtmlViewer@2.1.0", p_q_lbl_b)),
        wrap(
            "hxNFQRowB",
            make_ctrl(
                "GroupContainer@1.5.0",
                p_q_row_b,
                variant="AutoLayout",
                children=[
                    wrap("hxNFQDate", make_ctrl("Classic/DatePicker@2.6.0", p_q_date)),
                    wrap("hxNFQSub", make_ctrl("Classic/TextInput@2.3.2", p_q_sub)),
                    wrap("hxNFQTax", make_ctrl("Classic/TextInput@2.3.2", p_q_tax)),
                    wrap("hxNFQTotal", make_ctrl("Classic/TextInput@2.3.2", p_q_total)),
                ],
            ),
        ),
        wrap("hxNFLHead", make_ctrl("HtmlViewer@2.1.0", p_l_head)),
        wrap("hxNFLGal", gal_node),
        wrap(
            "hxNFLAddRow",
            make_ctrl(
                "GroupContainer@1.5.0",
                p_l_add_row,
                variant="AutoLayout",
                children=[
                    wrap("hxNFLAdd", make_ctrl("Classic/Button@2.2.0", p_l_add)),
                    wrap("hxNFLUndo", make_ctrl("Classic/Button@2.2.0", p_l_undo)),
                ],
            ),
        ),
        wrap("hxNFQSums", make_ctrl("HtmlViewer@2.1.0", p_q_sums)),
        wrap("hxNFQOKCard", q_ok_card),
        wrap(
            "hxNFQBtnRow",
            make_ctrl(
                "GroupContainer@1.5.0",
                p_q_btn_row,
                variant="AutoLayout",
                children=[
                    wrap("hxNFQAdd", make_ctrl("Classic/Button@2.2.0", p_q_add)),
                    wrap("hxNFQClear", make_ctrl("Classic/Button@2.2.0", p_q_clear)),
                ],
            ),
        ),
        wrap("hxNFQList", make_ctrl("HtmlViewer@2.1.0", p_q_list)),
        wrap("hxNFQUseLbl", make_ctrl("Label@2.5.1", p_q_use_lbl)),
        wrap("hxNFQUse", make_ctrl("Classic/DropDown@2.3.1", p_q_use)),
        wrap("hxNFQWhy", make_ctrl("Classic/TextInput@2.3.2", p_q_why)),
        # Step 3
        wrap("hxNFAHead", a_head),
        wrap("hxNFCILbl", make_ctrl("Label@2.5.1", p_ci_lbl)),
        wrap(
            "hxNFCIRow",
            make_ctrl(
                "GroupContainer@1.5.0",
                p_ci_row,
                variant="AutoLayout",
                children=[
                    wrap("hxNFCIOM", make_ctrl("Classic/Button@2.2.0", p_ci_om)),
                    wrap("hxNFCIPay", make_ctrl("Classic/Button@2.2.0", p_ci_pay)),
                ],
            ),
        ),
        wrap("hxNFWhoWhenLbl", who_when_lbl),
        wrap("hxNFWhoWhenRow", who_when_row),
        wrap("hxNFWhereLbl", make_ctrl("Label@2.5.1", p_where_lbl)),
        wrap("hxNFWhere", make_ctrl("Classic/TextInput@2.3.2", p_where)),
        wrap("hxNFWhatLbl", make_ctrl("Label@2.5.1", p_what_lbl)),
        wrap("hxNFWhat", make_ctrl("Classic/TextInput@2.3.2", p_what)),
        wrap("hxNFWhyLbl", make_ctrl("Label@2.5.1", p_why_lbl)),
        wrap("hxNFWhy", make_ctrl("Classic/TextInput@2.3.2", p_why)),
        wrap("hxNFAAmt", make_ctrl("HtmlViewer@2.1.0", p_a_amt)),
        # Step 4
        wrap("hxNFRHead", r_head),
        wrap("hxNFRev", make_ctrl("HtmlViewer@2.1.0", p_rev)),
    ]

    # Preserve all 10 hidden helper labels verbatim
    for vname in [
        "hxNFvHas", "hxNFvFHas", "hxNFvRDate", "hxNFvLowN", "hxNFvSelN",
        "hxNFvCost", "hxNFvMax", "hxNFvNeed", "hxNFvNotLow", "hxNFvStepOK",
    ]:
        form_card_children.append(wrap(vname, make_ctrl("Label@2.5.1", c[vname]["Properties"])))

    form_card = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "BorderColor": f'=ColorValue("{C_BORDER}")',
            "BorderThickness": "=1",
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": f"=If({doc_open_expr}, 0, 1)",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Vertical",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "LayoutOverflowY": "=LayoutOverflow.Scroll",
            "PaddingBottom": "=24",
            "PaddingLeft": "=24",
            "PaddingRight": "=24",
            "PaddingTop": "=20",
            "RadiusBottomLeft": "=14",
            "RadiusBottomRight": "=14",
            "RadiusTopLeft": "=14",
            "RadiusTopRight": "=14",
            "Width": f"=If({doc_open_expr}, Max(540, Min(660, Parent.Width * 0.47)), Min(Parent.Width - 40, 860))",
        },
        variant="AutoLayout",
        children=form_card_children,
    )

    # ------------------------------------------------------------------
    # 4. Persistent Financial & Compliance Rail (hidden when Doc Stage is open)
    # ------------------------------------------------------------------
    rail_io_html = (
        f'=With({{r: fcrIO, f: fcrIOFMC, cost: Value(hxNFvCost.Text, "en-US"), '
        f'av: With({{io: fcrIO}}, If(!io.HasSplit, io.TotAvailable, varNRCI = "510", io.OMAvailable, io.PayAvailable))}}, '
        f'If(varNRMode = "invoice", '
        f'"<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK}\'>'
        f'<div style=\'font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{C_SUBTLE}\'>" & {bi("\"Facture pour demande\"", "\"Invoice for request\"")} & "</div>'
        f'<div style=\'font-size:15px;font-weight:700;margin-top:4px\'>" & {esc_html("varNRInv.'Request ID'")} & "</div>'
        f'<div style=\'font-size:12px;color:{C_MUTED};margin-top:4px\'>" & {esc_html("Coalesce(varNRInv.SelectedVendor, \"–\")")} & "</div>'
        f'<div style=\'margin-top:10px;padding:10px 12px;border-radius:10px;background:{C_WELL};border:1px solid {C_BORDER}\'>'
        f'<div style=\'display:flex;justify-content:space-between;font-size:12px\'><span style=\'color:{C_SUBTLE}\'>" & {bi("\"Coût estimé\"", "\"Est. cost\"")} & "</span><b style=\'font-variant-numeric:tabular-nums\'>" & Text(Coalesce(varNRInv.\'Estimated Cost\', 0), "$#,##0.00", "en-US") & "</b></div>'
        f'<div style=\'display:flex;justify-content:space-between;font-size:12px;margin-top:4px\'><span style=\'color:{C_SUBTLE}\'>IO</span><span>" & {esc_html("Coalesce(varNRInv.'IO Number', \"–\")")} & "</span></div>'
        f'</div></div>", '
        f'IsBlank(r.IONumber), '
        f'"<div style=\'font-family:Segoe UI,sans-serif;color:{C_MUTED}\'>'
        f'<div style=\'font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{C_SUBTLE}\'>" & {bi("\"Contexte budgétaire\"", "\"Budget context\"")} & "</div>'
        f'<div style=\'font-size:13px;font-weight:600;color:{C_INK};margin-top:4px\'>" & {bi("\"Aucun ordre interne sélectionné\"", "\"No internal order selected\"")} & "</div>'
        f'<div style=\'font-size:12px;color:{C_SUBTLE};margin-top:4px;line-height:1.45\'>" & {bi("\"Ouvrez cet écran depuis l’Aperçu sur un OI pour lier le solde disponible et le FMC.\"", "\"Open from an IO in Overview to bind live budget availability and FMC routing.\"")} & "</div>'
        f'</div>", '
        f'With({{rem: If(IsBlank(av), Blank(), av - cost), '
        f'pct: If(IsBlank(av) || av <= 0 || cost <= 0, 0, Min(100, Round(cost / av * 100, 0))), '
        f'over: !IsBlank(av) && cost > av}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK}\'>'
        f'<div style=\'display:flex;align-items:center;justify-content:space-between;gap:6px\'>'
        f'<span style=\'font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{C_SUBTLE}\'>" & {bi("\"Ordre interne\"", "\"Internal order\"")} & "</span>'
        f'<span style=\'font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:{C_TEAL_SOFT};color:{C_TEAL_DARK};border:1px solid {C_TEAL_BDR}\'>" & {esc_html("r.UnitKey")} & "</span>'
        f'</div>'
        f'<div style=\'font-size:16px;font-weight:700;margin-top:4px\'>" & {esc_html("r.IONumber")} & "</div>'
        f'<div style=\'font-size:12px;color:{C_MUTED};margin-top:2px;line-height:1.4\'>" & {esc_html("Coalesce(r.ActivityText, \"\")")} & "</div>'
        f'<div style=\'margin-top:12px;padding:10px 12px;border-radius:10px;background:" & If(over, "{C_RED_SOFT}", "{C_WELL}") & ";border:1px solid " & If(over, "{C_RED_BDR}", "{C_BORDER}") & "\'>'
        f'<div style=\'display:flex;justify-content:space-between;font-size:12px\'><span style=\'color:{C_SUBTLE}\'>" & AtlasLabels.Available & "</span><b style=\'font-variant-numeric:tabular-nums;color:" & If(Coalesce(av, 0) < 0, "{C_RED}", "{C_INK}") & "\'>" & If(IsBlank(av), AtlasLabels.Missing, Text(av, "$#,##0.00", "en-US")) & "</b></div>'
        f'<div style=\'display:flex;justify-content:space-between;font-size:12px;margin-top:4px\'><span style=\'color:{C_SUBTLE}\'>" & {bi("\"Cette demande\"", "\"This request\"")} & "</span><b style=\'font-variant-numeric:tabular-nums;color:{C_TEAL_DARK}\'>" & Text(cost, "$#,##0.00", "en-US") & "</b></div>'
        f'<div style=\'height:6px;border-radius:999px;background:{C_BORDER};margin:8px 0;overflow:hidden\'><div style=\'height:6px;border-radius:999px;width:" & pct & "%;background:" & If(over, "{C_RED}", "{C_TEAL}") & "\'></div></div>'
        f'<div style=\'display:flex;justify-content:space-between;font-size:12px\'><span style=\'color:{C_SUBTLE}\'>" & {bi("\"Solde après\"", "\"Remaining\"")} & "</span><b style=\'font-variant-numeric:tabular-nums;color:" & If(over, "{C_RED}", "{C_GREEN}") & "\'>" & If(IsBlank(rem), "–", Text(rem, "$#,##0.00", "en-US")) & "</b></div>'
        f'</div>" & '
        f'If(r.HasSplit, "<div style=\'display:flex;gap:6px;margin-top:8px\'>'
        f'<div style=\'flex:1;padding:6px 8px;border-radius:8px;background:" & If(varNRCI = "510", "{C_TEAL_SOFT}", "{C_WELL}") & ";border:1px solid " & If(varNRCI = "510", "{C_TEAL_BDR}", "{C_BORDER}") & ";font-size:11px\'><div style=\'color:{C_SUBTLE}\'>" & FcrLabels.CIOMShort & " (510)</div><b style=\'font-variant-numeric:tabular-nums\'>" & Text(r.OMAvailable, "$#,##0.00", "en-US") & "</b></div>'
        f'<div style=\'flex:1;padding:6px 8px;border-radius:8px;background:" & If(varNRCI = "512", "{C_TEAL_SOFT}", "{C_WELL}") & ";border:1px solid " & If(varNRCI = "512", "{C_TEAL_BDR}", "{C_BORDER}") & ";font-size:11px\'><div style=\'color:{C_SUBTLE}\'>" & FcrLabels.CIPayShort & " (512)</div><b style=\'font-variant-numeric:tabular-nums\'>" & Text(r.PayAvailable, "$#,##0.00", "en-US") & "</b></div>'
        f'</div>", "") & '
        f'"<div style=\'margin-top:10px;padding-top:10px;border-top:1px solid {C_TRACK};font-size:12px\'>'
        f'<span style=\'color:{C_SUBTLE}\'>" & FcrLabels.GoesTo & ": </span>" & '
        f'If(IsBlank(f.PrimaryFMCEmail), "<b style=\'color:{C_RED}\'>" & FcrLabels.NoFMC & "</b>", "<b style=\'color:{C_INK}\'>" & {esc_html("If(tstOn, fcrMeName, f.PrimaryFMCName)")} & "</b>") & '
        f'"</div></div>")))'
    )

    rail_check_html = (
        f'=With({{n: CountRows(colNRQ), need: Value(hxNFvNeed.Text), cost: Value(hxNFvCost.Text, "en-US"), mx: Value(hxNFvMax.Text), '
        f's1: !IsBlank(varNRPath), '
        f's2: If(varNRPath = "645", hxNFFFile.AttachmentsCount = 1 && Coalesce(Value(hxNFFAmt.Text), 0) > 0 && hxNFFOK.Value && !varNRBusy, '
        f'CountRows(colNRQ) >= Value(hxNFvNeed.Text) && Value(hxNFvCost.Text, "en-US") > 0 && Value(hxNFvCost.Text, "en-US") <= Value(hxNFvMax.Text) && (varNRPath <> "SOA" || !IsBlank(Trim(hxNFQSOA.Text))) && (hxNFvNotLow.Text <> "1" || !IsBlank(Trim(hxNFQWhy.Text)))), '
        f's3cnt: If(!IsBlank(varNRCI), 1, 0) + If(!IsBlank(Trim(hxNFWho.Text)), 1, 0) + If(!IsBlank(Trim(hxNFWhat.Text)), 1, 0) + If(!IsBlank(hxNFWhen.SelectedDate), 1, 0) + If(!IsBlank(Trim(hxNFWhere.Text)), 1, 0) + If(!IsBlank(Trim(hxNFWhy.Text)), 1, 0), '
        f's4: !IsBlank(fcrIOFMC.PrimaryFMCEmail) && !IsBlank(fcrIO.AllocationID)}}, '
        f'"<div style=\'font-family:Segoe UI,sans-serif;color:{C_INK}\'>'
        f'<div style=\'font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{C_SUBTLE};margin-bottom:8px\'>" & {bi("\"Liste de contrôle\"", "\"Readiness checklist\"")} & "</div>'
        f'<div style=\'display:flex;flex-direction:column;gap:6px;font-size:12px\'>'
        f'<div style=\'display:flex;justify-content:space-between;align-items:center\'><span><span style=\'color:" & If(s1, "{C_GREEN}", "{C_FAINT}") & ";font-weight:700\'>" & If(s1, "&#10003; ", "&#9675; ") & "</span>" & {bi("\"1. Type de demande\"", "\"1. Request path\"")} & "</span><b style=\'color:{C_MUTED}\'>" & Coalesce(varNRPath, "–") & "</b></div>'
        f'<div style=\'display:flex;justify-content:space-between;align-items:center\'><span><span style=\'color:" & If(s2, "{C_GREEN}", "{C_FAINT}") & ";font-weight:700\'>" & If(s2, "&#10003; ", "&#9675; ") & "</span>" & {bi("\"2. Documents\"", "\"2. Documents\"")} & "</span><b style=\'color:" & If(s2, "{C_GREEN}", "{C_MUTED}") & "\'>" & If(varNRPath = "645", If(hxNFFFile.AttachmentsCount = 1, "DND 645", "0/1"), IsBlank(varNRPath), "–", n & "/" & need) & "</b></div>'
        f'<div style=\'display:flex;justify-content:space-between;align-items:center\'><span><span style=\'color:" & If(s3cnt = 6, "{C_GREEN}", "{C_FAINT}") & ";font-weight:700\'>" & If(s3cnt = 6, "&#10003; ", "&#9675; ") & "</span>" & {bi("\"3. Détails\"", "\"3. Details\"")} & "</span><b style=\'color:" & If(s3cnt = 6, "{C_GREEN}", "{C_MUTED}") & "\'>" & s3cnt & "/6</b></div>'
        f'<div style=\'display:flex;justify-content:space-between;align-items:center\'><span><span style=\'color:" & If(s4, "{C_GREEN}", "{C_AMBER}") & ";font-weight:700\'>" & If(s4, "&#10003; ", "&#9888; ") & "</span>" & {bi("\"4. Routage FMC\"", "\"4. FMC routing\"")} & "</span><b style=\'color:" & If(s4, "{C_GREEN}", "{C_AMBER}") & "\'>" & If(s4, {bi("\"Prêt\"", "\"Ready\"")}, {bi("\"Incomplet\"", "\"Missing\"")}) & "</b></div>'
        f'</div>" & '
        f'If(n > 0, "<div style=\'margin-top:10px;padding-top:10px;border-top:1px solid {C_TRACK}\'><div style=\'font-size:11px;font-weight:700;color:{C_SUBTLE};margin-bottom:4px\'>" & {bi("\"Confirmées\"", "\"Confirmed\"")} & " (" & n & ")</div>" & '
        f'Concat(Sort(colNRQ, Amount), "<div style=\'display:flex;justify-content:space-between;font-size:11.5px;padding:2px 0;color:{C_MUTED}\'><span style=\'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px\'>" & {esc_html("Vendor")} & "</span><b style=\'color:{C_INK};font-variant-numeric:tabular-nums\'>" & Text(Amount, "$#,##0.00", "en-US") & "</b></div>") & "</div>", "") & '
        f'"</div>")'
    )

    rail = make_ctrl(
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
            "Visible": f"=!({doc_open_expr}) && Parent.Width >= 1080",
            "Width": "=330",
        },
        variant="AutoLayout",
        children=[
            wrap(
                "hxNFRailIOCard",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "BorderColor": f'=ColorValue("{C_BORDER}")',
                        "BorderThickness": "=1",
                        "DropShadow": "=DropShadow.None",
                        "Fill": f'=ColorValue("{C_CARD}")',
                        "FillPortions": "=0",
                        "Height": "=232",
                        "LayoutAlignItems": "=LayoutAlignItems.Stretch",
                        "LayoutDirection": "=LayoutDirection.Vertical",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "LayoutOverflowY": "=LayoutOverflow.Scroll",
                        "PaddingBottom": "=14",
                        "PaddingLeft": "=16",
                        "PaddingRight": "=16",
                        "PaddingTop": "=14",
                        "RadiusBottomLeft": "=14",
                        "RadiusBottomRight": "=14",
                        "RadiusTopLeft": "=14",
                        "RadiusTopRight": "=14",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxNFRailIOHtml",
                            make_ctrl(
                                "HtmlViewer@2.1.0",
                                {
                                    "AutoHeight": "=true",
                                    "HtmlText": rail_io_html,
                                    "LayoutMinHeight": "=0",
                                    "LayoutMinWidth": "=0",
                                    "PaddingBottom": "=0",
                                    "PaddingLeft": "=0",
                                    "PaddingRight": "=0",
                                    "PaddingTop": "=0",
                                },
                            ),
                        )
                    ],
                ),
            ),
            wrap(
                "hxNFRailCheckCard",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    {
                        "BorderColor": f'=ColorValue("{C_BORDER}")',
                        "BorderThickness": "=1",
                        "DropShadow": "=DropShadow.None",
                        "Fill": f'=ColorValue("{C_CARD}")',
                        "FillPortions": "=1",
                        "LayoutAlignItems": "=LayoutAlignItems.Stretch",
                        "LayoutDirection": "=LayoutDirection.Vertical",
                        "LayoutMinHeight": "=0",
                        "LayoutMinWidth": "=0",
                        "LayoutOverflowY": "=LayoutOverflow.Scroll",
                        "PaddingBottom": "=14",
                        "PaddingLeft": "=16",
                        "PaddingRight": "=16",
                        "PaddingTop": "=14",
                        "RadiusBottomLeft": "=14",
                        "RadiusBottomRight": "=14",
                        "RadiusTopLeft": "=14",
                        "RadiusTopRight": "=14",
                    },
                    variant="AutoLayout",
                    children=[
                        wrap(
                            "hxNFRailCheckHtml",
                            make_ctrl(
                                "HtmlViewer@2.1.0",
                                {
                                    "AutoHeight": "=true",
                                    "HtmlText": rail_check_html,
                                    "LayoutMinHeight": "=0",
                                    "LayoutMinWidth": "=0",
                                    "PaddingBottom": "=0",
                                    "PaddingLeft": "=0",
                                    "PaddingRight": "=0",
                                    "PaddingTop": "=0",
                                },
                            ),
                        )
                    ],
                ),
            ),
        ],
    )

    mid_container = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_BG}")',
            "FillPortions": "=1",
            "LayoutAlignItems": "=LayoutAlignItems.Stretch",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=16",
            "LayoutJustifyContent": "=LayoutJustifyContent.Center",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingBottom": "=If(tstOn, 36, 16)",
            "PaddingLeft": "=20",
            "PaddingRight": "=20",
            "PaddingTop": "=16",
        },
        variant="AutoLayout",
        children=[
            wrap("hxNFDocCard", doc_card),
            wrap("hxNFCard", form_card),
            wrap("hxNFRail", rail),
        ],
    )

    # ------------------------------------------------------------------
    # 5. Footer Bar (Cancel | Live Readiness Hint | Back | Next/Send)
    # ------------------------------------------------------------------
    p_cancel = style_soft_btn(c["hxNFCancel"]["Properties"], height=38, radius=8)
    p_cancel["Width"] = "=104"
    p_cancel["Size"] = "=10"

    foot_hint = make_ctrl(
        "Label@2.5.1",
        {
            "Color": f'=If(If(varNRMode = "invoice", CountRows(colNRQ) >= 1, hxNFvStepOK.Text = "1"), ColorValue("{C_GREEN}"), ColorValue("{C_SUBTLE}"))',
            "FillPortions": "=1",
            "Font": "=Font.'Segoe UI'",
            "FontWeight": f'=If(If(varNRMode = "invoice", CountRows(colNRQ) >= 1, hxNFvStepOK.Text = "1"), FontWeight.Semibold, FontWeight.Normal)',
            "Height": "=36",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "Size": "=9.5",
            "Text": (
                f'=If(varNRMode = "invoice", '
                f'If(CountRows(colNRQ) >= 1, {bi("\"Prêt à enregistrer la facture\"", "\"Ready to save invoice\"")}, {bi("\"Joignez et confirmez au moins 1 facture\"", "\"Attach and confirm at least 1 invoice\"")}), '
                f'Switch(varNRStep, '
                f'1, If(IsBlank(varNRPath), {bi("\"Choisissez DND 645, BCL ou OC pour continuer\"", "\"Choose DND 645, LPO, or SOA to continue\"")}, {bi("\"Parcours sélectionné : \"", "\"Selected path: \"")} & varNRPath), '
                f'2, If(hxNFvStepOK.Text = "1", {bi("\"Documents vérifiés — prêt pour les détails\"", "\"Documents verified — ready for purchase details\"")}, varNRPath = "645", {bi("\"Joignez le DND 645, entrez le montant et cochez la vérification\"", "\"Attach DND 645, enter amount, and check verification\"")}, {bi("\"Confirmez les soumissions requises pour activer Suivant\"", "\"Confirm the required quote(s) above to enable Next\"")}), '
                f'3, If(hxNFvStepOK.Text = "1", {bi("\"Tous les champs requis sont remplis\"", "\"All required purchase details are complete\"")}, {bi("\"Remplissez Qui, Quoi, Quand, Où et Pourquoi\"", "\"Complete Who, What, When, Where, and Why\"")}), '
                f'If(hxNFvStepOK.Text = "1", {bi("\"Prêt pour l’envoi au FMC\"", "\"Ready to send to FMC\"")}, {bi("\"Complétez les éléments requis avant l’envoi\"", "\"Complete missing required items before sending\"")})))'
            ),
        },
    )

    p_prev = style_soft_btn(c["hxNFPrev"]["Properties"], height=38, radius=8)
    p_prev["Width"] = "=112"
    p_prev["Size"] = "=10"

    p_next = style_primary_btn(c["hxNFNext"]["Properties"], height=38, radius=8)
    p_next["Width"] = "=196"
    p_next["Size"] = "=10"

    foot_bar = make_ctrl(
        "GroupContainer@1.5.0",
        {
            "DropShadow": "=DropShadow.None",
            "Fill": f'=ColorValue("{C_CARD}")',
            "FillPortions": "=0",
            "Height": "=64",
            "LayoutAlignItems": "=LayoutAlignItems.Center",
            "LayoutDirection": "=LayoutDirection.Horizontal",
            "LayoutGap": "=10",
            "LayoutMinHeight": "=0",
            "LayoutMinWidth": "=0",
            "PaddingLeft": "=If(tstOn, If(App.Width >= 1200, 218, 194), 24)",
            "PaddingRight": "=24",
        },
        variant="AutoLayout",
        children=[
            wrap("hxNFCancel", make_ctrl("Classic/Button@2.2.0", p_cancel)),
            wrap("hxNFFootHint", foot_hint),
            wrap("hxNFPrev", make_ctrl("Classic/Button@2.2.0", p_prev)),
            wrap("hxNFNext", make_ctrl("Classic/Button@2.2.0", p_next)),
        ],
    )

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
            wrap("hxNFTop", top_bar),
            wrap("hxNFTopRule", make_rule(C_BORDER)),
            wrap("hxNFMid", mid_container),
            wrap("hxNFFootRule", make_rule(C_BORDER)),
            wrap("hxNFFoot", foot_bar),
        ],
    )

    # ------------------------------------------------------------------
    # 6. Top-level Docked PDFViewer + Floating Test Role Switcher
    # ------------------------------------------------------------------
    pdf_viewer = make_ctrl(
        "PDFViewer@2.5.0",
        {
            "Document": f'=If({is_pdf_expr}, Coalesce(varNRPrev, ""), "")',
            "Height": "=Max(200, Parent.Height - 61 - 65 - If(tstOn, 52, 32) - 49)",
            "Visible": f"={top_doc_open} && {is_pdf_expr}",
            "Width": "=Max(260, Parent.Width - 40 - 16 - Max(540, Min(660, Parent.Width * 0.47)) - 2)",
            "X": "=21",
            "Y": "=125",
        },
    )

    tst_bar = make_ctrl(
        "GroupContainer@1.5.0",
        c["hxNFTstBar"]["Properties"],
        variant="AutoLayout",
        children=[
            wrap("hxNFTstInfo", make_ctrl("HtmlViewer@2.1.0", c["hxNFTstInfo"]["Properties"])),
            wrap(
                "hxNFTstBtns",
                make_ctrl(
                    "GroupContainer@1.5.0",
                    c["hxNFTstBtns"]["Properties"],
                    variant="AutoLayout",
                    children=[
                        wrap("hxNFTstChange", make_ctrl("Classic/Button@2.2.0", c["hxNFTstChange"]["Properties"])),
                        wrap("hxNFTstFb", make_ctrl("Classic/Button@2.2.0", c["hxNFTstFb"]["Properties"])),
                    ],
                ),
            ),
        ],
    )

    return {
        "Screens": {
            "scrFCRNewTest": {
                "Properties": {
                    "Fill": f'=ColorValue("{C_BG}")',
                    "OnVisible": new_on_visible,
                },
                "Children": [
                    wrap("hxNFRoot", root_container),
                    wrap("hxNFPdf", pdf_viewer),
                    wrap("hxNFTstBar", tst_bar),
                ],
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
    redesigned = build_screen(orig)
    yaml_text = "\n".join(dump_pa_yaml(redesigned)) + "\n"
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_YAML.write_text(yaml_text, encoding="utf-8")
    OUT_JSON.write_text(json.dumps(redesigned, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {OUT_YAML} ({len(yaml_text)} bytes, {len(yaml_text.splitlines())} lines)")


if __name__ == "__main__":
    main()

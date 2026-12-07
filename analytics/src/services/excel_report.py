"""Template-styled Excel (.xlsx) report generator with native charts via openpyxl."""

from __future__ import annotations

from collections import Counter
import io
from typing import Any

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

_FILL_DARK = PatternFill("solid", fgColor="202125")
_FILL_YELLOW = PatternFill("solid", fgColor="FFD33D")
_FILL_SUBHEAD = PatternFill("solid", fgColor="F5F6F8")
_FILL_ZEBRA = PatternFill("solid", fgColor="FAFBFC")
_FILL_GOOD = PatternFill("solid", fgColor="DCFCE7")
_FILL_WARN = PatternFill("solid", fgColor="FEF3C7")
_FILL_CRIT = PatternFill("solid", fgColor="FEE2E2")

_FONT_BANNER = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
_FONT_SUB = Font(name="Calibri", size=10, italic=True, color="D1D5DB")
_FONT_SECTION = Font(name="Calibri", size=11, bold=True, color="202125")
_FONT_TH = Font(name="Calibri", size=10, bold=True, color="202125")
_FONT_TD = Font(name="Calibri", size=10, bold=False, color="1F2937")
_FONT_TD_BOLD = Font(name="Calibri", size=10, bold=True, color="111827")

_THIN = Side(border_style="thin", color="D1D5DB")
_BORDER_CELL = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)


def _style_banner(ws: Any, title: str, subtitle: str, max_col: int) -> None:
    end_col = get_column_letter(max(2, max_col))
    ws.merge_cells(f"A1:{end_col}1")
    ws.merge_cells(f"A2:{end_col}2")
    ws["A1"] = title
    ws["A1"].font = _FONT_BANNER
    ws["A1"].fill = _FILL_DARK
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 28

    ws["A2"] = subtitle
    ws["A2"].font = _FONT_SUB
    ws["A2"].fill = _FILL_DARK
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 18


def _style_table_header(ws: Any, row_idx: int, headers: list[str]) -> None:
    ws.row_dimensions[row_idx].height = 22
    for c_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=row_idx, column=c_idx, value=h)
        cell.font = _FONT_TH
        cell.fill = _FILL_YELLOW
        cell.border = _BORDER_CELL
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


def _write_data_rows(
    ws: Any,
    start_row: int,
    rows: list[list[Any]],
    *,
    numeric_formats: dict[int, str] | None = None,
) -> int:
    row_idx = start_row
    for r_i, row_vals in enumerate(rows):
        ws.row_dimensions[row_idx].height = 19
        fill = _FILL_ZEBRA if r_i % 2 == 1 else PatternFill(fill_type=None)
        for c_idx, val in enumerate(row_vals, start=1):
            cell = ws.cell(row=row_idx, column=c_idx, value=val)
            cell.font = _FONT_TD
            if fill.fill_type:
                cell.fill = fill
            cell.border = _BORDER_CELL
            is_num = isinstance(val, (int, float)) and not isinstance(val, bool)
            cell.alignment = Alignment(
                horizontal="right" if is_num else "left",
                vertical="center",
                wrap_text=True,
            )
            if numeric_formats and c_idx in numeric_formats and is_num:
                cell.number_format = numeric_formats[c_idx]
        row_idx += 1
    return row_idx


def _autofit_columns(ws: Any, min_width: int = 12, max_width: int = 38) -> None:
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        longest = 0
        for cell in col:
            if cell.row in (1, 2):
                continue
            val = str(cell.value or "")
            longest = max(longest, len(val))
        ws.column_dimensions[col_letter].width = max(min_width, min(max_width, longest + 4))


def build_excel_report_bytes(payload: dict[str, Any]) -> bytes:
    """Build a Restovision template-styled .xlsx workbook with native charts."""
    wb = Workbook()
    ws_summary = wb.active
    ws_summary.title = "Сводка и графики"
    ws_summary.views.sheetView[0].showGridLines = True

    meta = payload.get("meta", {})
    venue_label = str(meta.get("venueName") or "Вся сеть")
    period_label = str(meta.get("periodLabel") or "Неделя")
    generated_at = str(meta.get("generatedAt") or "")
    module_label = str(meta.get("moduleLabel") or "Все направления")
    metrics_flags = payload.get("metrics") or {}

    include_tables = bool(metrics_flags.get("tables", True))
    include_service = bool(metrics_flags.get("service", True))
    include_occupancy = bool(metrics_flags.get("occupancy", True))
    include_staff = bool(metrics_flags.get("staff", True))
    include_events = bool(metrics_flags.get("events", True))
    include_forecast = bool(metrics_flags.get("forecast", False))

    tables = list(payload.get("tables") or [])
    hourly = list(payload.get("hourlyOccupancy") or [])
    heatmap = list(payload.get("heatmap") or [])
    staff_posts = list(payload.get("staffPosts") or [])
    events = list(payload.get("events") or [])
    kpis = list(payload.get("kpis") or [])
    forecast_rows = list(payload.get("forecastHours") or [])

    _style_banner(
        ws_summary,
        f"Restovision — Аналитический отчёт ({venue_label})",
        f"Период: {period_label} · Направление: {module_label} · Сформирован: {generated_at}",
        max_col=10,
    )

    # Left block: Parameters + KPIs
    ws_summary["A4"] = "Параметры отчёта"
    ws_summary["A4"].font = _FONT_SECTION
    _style_table_header(ws_summary, 5, ["Параметр", "Значение"])
    param_rows = [
        ["Филиал / охват", venue_label],
        ["Отчётный период", period_label],
        ["Направление", module_label],
        ["Источник данных", str(meta.get("sourceLabel") or "PostgreSQL + CV-аналитика")],
    ]
    next_r = _write_data_rows(ws_summary, 6, param_rows)

    ws_summary.cell(row=next_r + 1, column=1, value="Ключевые показатели (KPI)").font = _FONT_SECTION
    _style_table_header(ws_summary, next_r + 2, ["Показатель", "Значение"])
    kpi_rows = [[str(k.get("label", "")), k.get("value", "—")] for k in kpis]
    if not kpi_rows:
        occ_cnt = sum(1 for t in tables if t.get("state") == "occupied")
        tot_guests = sum(int(t.get("guests", 0)) for t in tables)
        kpi_rows = [
            ["Занято столов", f"{occ_cnt} / {len(tables)}"],
            ["Гостей за столами", tot_guests],
            ["Событий за период", len(events)],
        ]
    kpi_end_r = _write_data_rows(ws_summary, next_r + 3, kpi_rows)

    # Chart data staging columns D..H on summary sheet so native Excel charts work cleanly
    # Table A (D5:F..): Hourly occupancy
    ws_summary["D4"] = "Почасовая загрузка (данные для графика)"
    ws_summary["D4"].font = _FONT_SECTION
    ws_summary["D5"] = "Час"
    ws_summary["E5"] = "Макс. гостей"
    ws_summary["F5"] = "Ср. гостей"
    for col_i in (4, 5, 6):
        c = ws_summary.cell(row=5, column=col_i)
        c.font = _FONT_TH
        c.fill = _FILL_YELLOW
        c.border = _BORDER_CELL
    hr_start = 6
    hr_row = hr_start
    for pt in hourly:
        ws_summary.cell(row=hr_row, column=4, value=str(pt.get("label", ""))).border = _BORDER_CELL
        ws_summary.cell(row=hr_row, column=5, value=int(pt.get("maxGuests", 0))).border = _BORDER_CELL
        ws_summary.cell(row=hr_row, column=6, value=float(pt.get("avgGuests", 0.0))).border = _BORDER_CELL
        hr_row += 1
    if hr_row == hr_start:
        ws_summary.cell(row=hr_row, column=4, value="Нет данных").border = _BORDER_CELL
        ws_summary.cell(row=hr_row, column=5, value=0).border = _BORDER_CELL
        ws_summary.cell(row=hr_row, column=6, value=0).border = _BORDER_CELL
        hr_row += 1

    # Table B (H5:I..): Event types breakdown
    ws_summary["H4"] = "События по типам (данные для графика)"
    ws_summary["H4"].font = _FONT_SECTION
    ws_summary["H5"] = "Тип события"
    ws_summary["I5"] = "Количество"
    for col_i in (8, 9):
        c = ws_summary.cell(row=5, column=col_i)
        c.font = _FONT_TH
        c.fill = _FILL_YELLOW
        c.border = _BORDER_CELL
    ev_counts = Counter(str(e.get("type") or "Событие") for e in events)
    ev_start = 6
    ev_row = ev_start
    for etype, cnt in ev_counts.most_common(10):
        ws_summary.cell(row=ev_row, column=8, value=etype).border = _BORDER_CELL
        ws_summary.cell(row=ev_row, column=9, value=int(cnt)).border = _BORDER_CELL
        ev_row += 1
    if ev_row == ev_start:
        ws_summary.cell(row=ev_row, column=8, value="Нет событий").border = _BORDER_CELL
        ws_summary.cell(row=ev_row, column=9, value=0).border = _BORDER_CELL
        ev_row += 1

    # Native Chart 1: Hourly Occupancy Bar/Line
    chart_hourly = BarChart()
    chart_hourly.type = "col"
    chart_hourly.style = 10
    chart_hourly.title = "Почасовая загрузка зала (гости)"
    chart_hourly.y_axis.title = "Гостей"
    chart_hourly.x_axis.title = "Час"
    data_ref = Reference(ws_summary, min_col=5, min_row=5, max_col=6, max_row=hr_row - 1)
    cats_ref = Reference(ws_summary, min_col=4, min_row=6, max_row=hr_row - 1)
    chart_hourly.add_data(data_ref, titles_from_data=True)
    chart_hourly.set_categories(cats_ref)
    chart_hourly.width = 16
    chart_hourly.height = 9
    chart_anchor_row = max(kpi_end_r + 2, hr_row + 2, ev_row + 2)
    ws_summary.add_chart(chart_hourly, f"A{chart_anchor_row}")

    # Native Chart 2: Events Breakdown
    chart_events = BarChart()
    chart_events.type = "bar"
    chart_events.style = 11
    chart_events.title = "Распределение событий по типам"
    chart_events.x_axis.title = "Количество"
    ev_data_ref = Reference(ws_summary, min_col=9, min_row=5, max_row=ev_row - 1)
    ev_cats_ref = Reference(ws_summary, min_col=8, min_row=6, max_row=ev_row - 1)
    chart_events.add_data(ev_data_ref, titles_from_data=True)
    chart_events.set_categories(ev_cats_ref)
    chart_events.legend = None
    chart_events.width = 15
    chart_events.height = 9
    ws_summary.add_chart(chart_events, f"F{chart_anchor_row}")

    # Sheet 2: Tables & Service
    if include_tables or include_service:
        ws_tbl = wb.create_sheet("Столы и обслуживание")
        _style_banner(ws_tbl, "Статус столов и обслуживание гостей", f"{venue_label} · {period_label}", 9)
        headers = [
            "Ресторан",
            "Камера",
            "Стол",
            "Состояние",
            "Гостей",
            "Мест",
            "В состоянии, мин",
            "Первый подход, сек",
            "Посуда",
        ]
        _style_table_header(ws_tbl, 4, headers)
        t_rows = [
            [
                t.get("venueName", ""),
                t.get("camera", ""),
                t.get("code", ""),
                t.get("stateLabel", ""),
                int(t.get("guests", 0)),
                int(t.get("capacity", 0)),
                float(t.get("elapsedMinutes", 0)),
                t.get("firstContactSeconds") if t.get("firstContactSeconds") is not None else "",
                "Да" if t.get("dishesDetected") else "Нет",
            ]
            for t in tables
        ]
        _write_data_rows(ws_tbl, 5, t_rows, numeric_formats={7: "0.0", 8: "0.0"})
        ws_tbl.freeze_panes = "A5"
        _autofit_columns(ws_tbl)

    # Sheet 3: Occupancy & 7-Day Heatmap + Weekly Chart
    if include_occupancy:
        ws_occ = wb.create_sheet("Загрузка по дням")
        _style_banner(ws_occ, "Загрузка зала по часам и дням недели", f"{venue_label} · {period_label}", 15)
        ws_occ["A4"] = "Средняя и пиковая загрузка по дням недели"
        ws_occ["A4"].font = _FONT_SECTION
        _style_table_header(ws_occ, 5, ["Дата", "День", "Вместимость", "Макс. гостей", "Ср. гостей", "Загрузка, %"])
        day_rows: list[list[Any]] = []
        for row in heatmap:
            hrs = [h for h in (row.get("hours") or []) if h.get("hasData")]
            cap = int(row.get("totalCapacity") or 1)
            mx = max([int(h.get("maxGuests", 0)) for h in hrs], default=0)
            avg_g = round(sum(float(h.get("avgGuests", 0)) for h in hrs) / len(hrs), 1) if hrs else 0.0
            pct = int(round((mx / max(1, cap)) * 100)) if hrs else 0
            day_rows.append([row.get("date", ""), row.get("dayLabel", ""), cap, mx, avg_g, pct])
        day_end = _write_data_rows(ws_occ, 6, day_rows, numeric_formats={5: "0.0"})

        if day_rows:
            chart_week = LineChart()
            chart_week.style = 10
            chart_week.title = "Динамика загрузки за неделю (%)"
            chart_week.y_axis.title = "Загрузка, %"
            w_data = Reference(ws_occ, min_col=6, min_row=5, max_row=day_end - 1)
            w_cats = Reference(ws_occ, min_col=2, min_row=6, max_row=day_end - 1)
            chart_week.add_data(w_data, titles_from_data=True)
            chart_week.set_categories(w_cats)
            chart_week.width = 16
            chart_week.height = 8
            ws_occ.add_chart(chart_week, f"H4")

        # Heatmap matrix below
        hm_title_r = max(day_end + 2, 22)
        ws_occ.cell(row=hm_title_r, column=1, value="Тепловая карта по часам (гостей)").font = _FONT_SECTION
        hour_cols = [f"{h:02d}:00" for h in range(10, 23)]
        _style_table_header(ws_occ, hm_title_r + 1, ["День"] + hour_cols)
        hm_rows: list[list[Any]] = []
        for row in heatmap:
            by_h = {int(h.get("hour", -1)): h for h in (row.get("hours") or [])}
            hm_rows.append(
                [row.get("dayLabel", "")]
                + [int(by_h[hr].get("maxGuests", 0)) if hr in by_h and by_h[hr].get("hasData") else 0 for hr in range(10, 23)]
            )
        _write_data_rows(ws_occ, hm_title_r + 2, hm_rows)
        ws_occ.freeze_panes = "A6"
        _autofit_columns(ws_occ, min_width=10)

    # Sheet 4: Staff posts
    if include_staff:
        ws_staff = wb.create_sheet("Персонал и посты")
        _style_banner(ws_staff, "Работа персонала: посты и зоны отдыха", f"{venue_label} · {period_label}", 8)
        _style_table_header(
            ws_staff,
            4,
            ["Филиал", "Зона / Пост", "Тип", "Роль", "Статус", "Присутствие, %", "На посту, сек", "Эпизоды телефона"],
        )
        s_rows = [
            [
                p.get("venueName", ""),
                p.get("zoneName", ""),
                "Зона отдыха" if p.get("zoneType") == "rest_zone" else "Рабочий пост",
                p.get("role", ""),
                "На посту" if p.get("presentNow") else "Пустует",
                float(p.get("presencePct", 0)),
                float(p.get("presentSeconds", 0)),
                int(p.get("phoneIncidents", 0)),
            ]
            for p in staff_posts
        ]
        _write_data_rows(ws_staff, 5, s_rows, numeric_formats={6: "0.0", 7: "0.0"})
        ws_staff.freeze_panes = "A5"
        _autofit_columns(ws_staff)

    # Sheet 5: Events
    if include_events:
        ws_ev = wb.create_sheet("События")
        _style_banner(ws_ev, "Журнал событий и решений управляющего", f"{venue_label} · {period_label}", 10)
        _style_table_header(
            ws_ev,
            4,
            ["Дата", "Время", "Ресторан", "Направление", "Событие", "Объект", "Факт", "Норматив", "Единица", "Статус"],
        )
        e_rows = [
            [
                e.get("date", ""),
                e.get("time", ""),
                e.get("venueName", ""),
                e.get("moduleName", ""),
                e.get("title", ""),
                e.get("subject", ""),
                e.get("actual", ""),
                e.get("norm", ""),
                e.get("unitLabel", ""),
                e.get("reviewStatus", "Новое"),
            ]
            for e in events
        ]
        _write_data_rows(ws_ev, 5, e_rows)
        ws_ev.freeze_panes = "A5"
        _autofit_columns(ws_ev)

    # Sheet 6: Forecast
    if include_forecast and forecast_rows:
        ws_fc = wb.create_sheet("План смены")
        _style_banner(ws_fc, "Прогноз и план вывода смен", f"{venue_label} · {period_label}", 7)
        _style_table_header(
            ws_fc,
            4,
            ["Час", "Ожид. ср. гостей", "Ожид. пик", "Загрузка, %", "Официанты", "Хостес", "Бармены"],
        )
        f_rows = [
            [
                r.get("label", ""),
                float(r.get("expectedAvgGuests", 0)),
                int(r.get("expectedPeakGuests", 0)),
                int(r.get("expectedOccupancyPct", 0)),
                int(r.get("waiters", 0)),
                int(r.get("hostess", 0)),
                int(r.get("bartenders", 0)),
            ]
            for r in forecast_rows
        ]
        _write_data_rows(ws_fc, 5, f_rows, numeric_formats={2: "0.0"})
        ws_fc.freeze_panes = "A5"
        _autofit_columns(ws_fc)

    _autofit_columns(ws_summary)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()

"""Builds spreadsheets/model-results.xlsx: the release models against R0v8, and the en_ugl v0.2 gloss check.

Reads llm-eval-results/model-results.json (from scripts/model-results/report.js). Run from the repo folder:

    scripts/model-results/report.js
    llmTraining/.venv/bin/python llmTraining/model_results_sheet.py [TABLE_JSON] [OUT_XLSX]

Cells of runs not finished yet (e.g. the R0v8 4B while it trains) are left empty.
"""
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

OCEAN, INSPIRE, CULTIVATE, KINDLE, LIGHT = '014263', '31ADE3', '70C9CC', 'E59D33', 'EAF6FB'
HEADER_FILL = PatternFill('solid', fgColor=OCEAN)
BAND_FILL = PatternFill('solid', fgColor=LIGHT)
HEADER_FONT = Font(bold=True, color='FFFFFF')
TITLE_FONT = Font(bold=True, size=16, color=OCEAN)
NOTE_FONT = Font(italic=True, color='555555')
THIN = Side(style='thin', color='BBBBBB')
PCT = '0.0%'


def header(ws, row, values):
    for i, value in enumerate(values, start=1):
        cell = ws.cell(row=row, column=i, value=value)
        cell.fill, cell.font = HEADER_FILL, HEADER_FONT
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        cell.border = Border(bottom=THIN)
    ws.row_dimensions[row].height = 32


def title(ws, text, note=None):
    ws['A1'] = text
    ws['A1'].font = TITLE_FONT
    if note:
        ws['A2'] = note
        ws['A2'].font = NOTE_FONT


def widths(ws, values):
    for i, w in enumerate(values, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w


def main():
    table_path = Path(sys.argv[1] if len(sys.argv) > 1 else 'llm-eval-results/model-results.json')
    out = Path(sys.argv[2] if len(sys.argv) > 2 else 'spreadsheets/model-results.xlsx')
    table = json.loads(table_path.read_text())
    wb = Workbook()

    # Release vs R0v8
    ws = wb.active
    ws.title = 'Release vs R0v8'
    title(ws, 'Release models against R0v8',
          'Top-1 as the app shows it, on the same checks and the same prompt for both models. '
          'Bold change: significant (p < 0.05); blue a gain, orange a loss.')
    header(ws, 4, ['Test set', 'History', 'Model', 'Release', 'Checks', 'Release top-1', 'R0v8 top-1',
                   'Change (points)', 'Right only with release', 'Right only with R0v8', 'p',
                   'Release wrong at 80+', 'R0v8 wrong at 80+'])
    for i, r in enumerate(table['rows']):
        row = 5 + i
        change = round(100 * (r['candidateTop1'] - r['releaseTop1']), 1) \
            if 'candidateTop1' in r and 'releaseTop1' in r else None
        values = [r['set'], r['history'], r['size'], r['release'], r['checks'], r.get('releaseTop1'),
                  r.get('candidateTop1'), change, r.get('onlyRelease'), r.get('onlyCandidate'), r.get('p'),
                  r.get('releaseWrong80'), r.get('candidateWrong80')]
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=row, column=c, value=value)
            if c in (6, 7, 12, 13):
                cell.number_format = PCT
            if c == 11:
                cell.number_format = '0.0000'
            if c == 5:
                cell.number_format = '#,##0'
            if (i // 3) % 2:
                cell.fill = BAND_FILL
        if r.get('p') is not None and r['p'] < 0.05:
            ws.cell(row=row, column=8).font = Font(bold=True, color=OCEAN if change > 0 else KINDLE)
    last = 4 + len(table['rows'])
    widths(ws, [38, 13, 7, 8, 8, 11, 11, 10, 12, 12, 9, 11, 11])
    ws.freeze_panes = 'C5'

    # chart: release vs R0v8 top-1 per set and model
    chart = BarChart()
    chart.type = 'col'
    chart.title = 'Top-1: release (light) and R0v8 (dark)'
    chart.y_axis.number_format = '0%'
    chart.y_axis.scaling.min = 0
    chart.y_axis.scaling.max = 1
    chart.height, chart.width = 10, 30
    labels_col = 15
    ws.cell(row=4, column=labels_col, value='Label')
    for i, r in enumerate(table['rows']):
        short = r['set'].split(' (')[0]
        ws.cell(row=5 + i, column=labels_col, value=f"{short}, {r['history']}, {r['size']}")
    ws.column_dimensions[get_column_letter(labels_col)].hidden = True
    chart.add_data(Reference(ws, min_col=6, max_col=7, min_row=4, max_row=last), titles_from_data=True)
    chart.set_categories(Reference(ws, min_col=labels_col, min_row=5, max_row=last))
    for series, color in zip(chart.series, [CULTIVATE, OCEAN]):
        series.graphicalProperties.solidFill = color
        series.graphicalProperties.line.solidFill = color
    chart.legend.position = 'b'
    chart.visible_cells_only = False  # the label column is hidden
    ws.add_chart(chart, f'A{last + 3}')

    # Lexicon check
    ws = wb.create_sheet('Lexicon v0.2 check')
    title(ws, 'en_ugl v0 against v0.2 (brief_modern)',
          'Only no-history checks show glosses (the ORIGINAL WORDS line). These are the 106 benchmark and Tamil '
          'no-history checks whose line changes; the OT set (Hebrew, uhl) does not change.')
    header(ws, 4, ['Model', 'Checks', 'Right with v0', 'Right with v0.2', 'Difference', 'Answers that changed'])
    for i, g in enumerate(table.get('gloss', [])):
        values = [g['model'], g['checks'], g['rightV0'], g['rightV02'], g['rightV02'] - g['rightV0'], g['changed']]
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=5 + i, column=c, value=value)
            if i % 2:
                cell.fill = BAND_FILL
    widths(ws, [14, 9, 13, 14, 11, 18])

    # Notes
    ws = wb.create_sheet('Notes')
    title(ws, 'Notes')
    notes = [
        'Release models: 0.6B R0v7, 1.7B and 4B R0v6. R0v8 (2026-12-01/02): R0v7\'s recipe on the data of 2026-12-01 '
        '(nine new projects, 33% Old Testament; histories without same-verse answers), holding out the test sets '
        'below. GGUF builds through llama-server, temperature 0.1, seed 42, one request per call, the app\'s prompt.',
        'Benchmark: the first 835 TEST checks plus Arabic Luke, with history updated for the same-verse change '
        '(bench-test-sv, 3,447 checks; no-history 3,479). Tamil: five books in no training project (tamil-test-sv, '
        '4,369; no-history 4,404). Old Testament: ar_avd_1sa and vi_glt_rut, held out from R0v8 (1,434).',
        'Top-1: the first suggestion is the words the translator aligned; when the model gives nothing the '
        'algorithm\'s answer counts, as in the app. p: exact McNemar test on the checks right with one model only.',
        'Same prompt on both sides: the release 1.7B and 4B no-history runs on the benchmark and Tamil are the '
        'ones with the ORIGINAL WORDS line (their earlier runs predate it).',
        'Built by scripts/model-results/report.js and llmTraining/model_results_sheet.py in checking-tool-wrapper.',
    ]
    for i, note in enumerate(notes):
        cell = ws.cell(row=3 + i, column=1, value=note)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
        ws.row_dimensions[3 + i].height = max(30, 15 * (len(note) // 110 + 1))
    ws.column_dimensions['A'].width = 120

    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    print(f'wrote {out}')


if __name__ == '__main__':
    main()

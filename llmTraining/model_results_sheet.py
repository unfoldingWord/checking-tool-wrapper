"""Builds spreadsheets/model-results.xlsx: the release models against R0v8, and the en_ugl v0.2 gloss check.

Reads llm-eval-results/model-results.json (from scripts/model-results/report.js). Run from the repo folder:

    scripts/model-results/report.js
    llmTraining/.venv/bin/python llmTraining/model_results_sheet.py [TABLE_JSON] [OUT_XLSX] [CIPHER_JSON]

The 'Cipher language' sheet comes from llmTrainingData/cipher/report.json (scripts/cipher-report.js), when
it exists. The venv may lack openpyxl; any python3 with openpyxl works.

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
LIGHT_GREY = 'A6A6A6'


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


CIPHER_MODELS = [('uw-tw-qwen3-0.6b', '0.6B R0v8'), ('uw-tw-qwen3-1.7b', '1.7B R0v6'), ('uw-tw-qwen3-4b', '4B R0v8'),
                 ('qwen3-4b-2507-stock', '4B stock')]
CIPHER_LANGS = [('all', 'All languages'), ('ta', 'Tamil'), ('ar', 'Arabic'), ('ne', 'Nepali'), ('en', 'English'),
                ('vi', 'Vietnamese'), ('bn', 'Bengali'), ('es-419', 'Spanish')]
CIPHER_VERSIONS = ('code', 'cipher', 'cipher2')

# the fields of a scripts/cipher-report.js row for each scoring (plain is A in every row)
APP_FIELDS = {'checks': 'cases', 'algorithm': 'algorithmTop', 'plain': 'aTop', 'top': 'bTop', 'plainWrong': 'aWrong80',
              'wrong': 'bWrong80', 'plainEmpty': None, 'empty': None, 'p': 'p'}
AI_FIELDS = {'checks': 'aiChecks', 'algorithm': 'aiAlgorithmTop', 'plain': 'aiTopA', 'top': 'aiTopB',
             'plainWrong': 'aiWrong80A', 'wrong': 'aiWrong80B', 'plainEmpty': 'aiEmptyA', 'empty': 'aiEmptyB', 'p': 'aiP'}


def cipher_rows(report, fields):
    """One row per model, history and language, scored by `fields` (APP_FIELDS or AI_FIELDS); pooled rows first."""
    by_key = {(r['model'], r['hist'], r['lang'], r['version']): r for r in report}
    rows = []
    for lang, lang_label in CIPHER_LANGS:
        for model, model_label in CIPHER_MODELS:
            for hist in (True, False):
                versions = {v: by_key.get((model, hist, lang, v)) for v in CIPHER_VERSIONS}
                base = versions['code'] or versions['cipher']
                if not base or fields['checks'] not in base:
                    continue
                checks = base[fields['checks']]
                get = lambda v, key: versions[v][fields[key]] if versions[v] and fields[key] else None
                share = lambda v: get(v, 'top') / checks if checks and versions[v] else None
                p = get('cipher', 'p')
                rows.append({
                    'model': model_label, 'history': 'with history' if hist else 'no history', 'lang': lang_label,
                    'checks': checks,
                    'algorithm': base[fields['algorithm']] / checks if hist and checks else None,
                    'plain': base[fields['plain']] / checks if checks else None,
                    'code': share('code'), 'cipher': share('cipher'), 'cipher2': share('cipher2'),
                    'p': float(p) if p is not None else None,
                    'plainWrong': base[fields['plainWrong']], 'cipherWrong': get('cipher', 'wrong'),
                    'cipher2Wrong': get('cipher2', 'wrong'),
                    'plainEmpty': base[fields['plainEmpty']] if fields['plainEmpty'] else None,
                    'cipherEmpty': get('cipher', 'empty'), 'cipher2Empty': get('cipher2', 'empty'),
                })
    # pooled rows, then by language with the models and histories together
    pooled = [r for r in rows if r['lang'] == 'All languages']
    others = [r for r in rows if r['lang'] != 'All languages']
    others.sort(key=lambda r: (r['model'], r['history'] != 'with history'))
    return pooled, others


def cipher_table(ws, row, heading, explain, fields, report, with_empty):
    """Writes one scoring of the cipher runs from `row`, with a chart of the pooled rows; returns the next free row."""
    ws.cell(row=row, column=1, value=heading).font = Font(bold=True, size=13, color=OCEAN)
    ws.cell(row=row + 1, column=1, value=explain).font = NOTE_FONT
    row += 2
    cols = ['Model', 'History', 'Language', 'Checks', 'Algorithm top-1', 'Plain top-1', 'Code only top-1',
            'Cipher top-1', 'Cipher, 2nd key top-1', 'Cipher − plain (points)', 'p (cipher vs plain)',
            'Plain wrong at 80+', 'Cipher wrong at 80+', 'Cipher, 2nd key wrong at 80+']
    if with_empty:
        cols += ['Plain, no answer', 'Cipher, no answer', 'Cipher, 2nd key, no answer']
    header(ws, row, cols)
    head_row = row
    row += 1
    pooled, others = cipher_rows(report, fields)
    for i, r in enumerate(pooled + others):
        if i == len(pooled):
            row += 1
            ws.cell(row=row, column=1, value='By source language').font = Font(bold=True, color=OCEAN)
            row += 1
        change = round(100 * (r['cipher'] - r['plain']), 1) if r['cipher'] is not None else None
        values = [r['model'], r['history'], r['lang'], r['checks'], r['algorithm'], r['plain'], r['code'], r['cipher'],
                  r['cipher2'], change, r['p'], r['plainWrong'], r['cipherWrong'], r['cipher2Wrong']]
        if with_empty:
            values += [r['plainEmpty'], r['cipherEmpty'], r['cipher2Empty']]
        group = i if i < len(pooled) else (i - len(pooled)) // (len(CIPHER_LANGS) - 1)
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=row, column=c, value=value)
            if c in (5, 6, 7, 8, 9):
                cell.number_format = PCT
            elif c == 11:
                cell.number_format = '0.0E+00'
            elif c in (4, 12, 13, 14, 15, 16, 17):
                cell.number_format = '#,##0'
            if group % 2:
                cell.fill = BAND_FILL
        if r['algorithm'] is not None and r['cipher'] is not None and r['cipher'] <= r['algorithm'] + 0.02:
            ws.cell(row=row, column=8).font = Font(bold=True, color=KINDLE)
        row += 1

    # chart of the pooled rows: algorithm, plain and cipher (labels in a hidden column)
    labels_col = 20
    for i, r in enumerate(pooled):
        ws.cell(row=head_row + 1 + i, column=labels_col, value=f"{r['model']}, {r['history']}")
    chart = BarChart()
    chart.type = 'col'
    chart.title = f'{heading}: all languages'
    chart.y_axis.number_format = '0%'
    chart.y_axis.scaling.min = 0
    chart.y_axis.scaling.max = 1
    chart.height, chart.width = 8, 18
    for col, color in ((5, LIGHT_GREY), (6, OCEAN), (8, KINDLE)):
        chart.add_data(Reference(ws, min_col=col, min_row=head_row, max_row=head_row + len(pooled)),
                       titles_from_data=True)
        chart.series[-1].graphicalProperties.solidFill = color
        chart.series[-1].graphicalProperties.line.solidFill = color
    chart.set_categories(Reference(ws, min_col=labels_col, min_row=head_row + 1, max_row=head_row + len(pooled)))
    chart.legend.position = 'b'
    chart.visible_cells_only = False  # the label column is hidden
    ws.add_chart(chart, f'{get_column_letter(len(cols) + 2)}{head_row}')
    return row + 2


def cipher_sheet(wb, report):
    ws = wb.create_sheet('Cipher language')
    title(ws, 'A language the model has never seen (cipher test)',
          'Cipher: the target letters swapped by a fixed key, with a private-use code; code only: real text, '
          'private-use code. p: exact McNemar, cipher against plain. Without history the algorithm gives no answers. '
          'Bold orange: the cipher is no better than the algorithm (within 2 points).')
    row = cipher_table(
        ws, 4, 'AI model only',
        'The checks sent to the AI: the ones the algorithm answered first (confidence 95 or more) are left out. '
        'No algorithm fallback: no answer counts as wrong. Algorithm: its top-1 on the same checks.',
        AI_FIELDS, report, with_empty=True)
    cipher_table(
        ws, row, 'Algorithm plus AI',
        'As the app shows it, on every check: the algorithm\'s answer at confidence 95 or more, else the AI\'s, '
        'else the algorithm\'s (fallback). Algorithm: the algorithm alone on every check.',
        APP_FIELDS, report, with_empty=False)
    ws.column_dimensions[get_column_letter(20)].hidden = True
    widths(ws, [11, 13, 14, 8, 11, 10, 11, 10, 11, 11, 11, 11, 11, 12, 10, 10, 11])
    ws.freeze_panes = 'D4'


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

    cipher_path = Path(sys.argv[3] if len(sys.argv) > 3 else 'llmTrainingData/cipher/report.json')
    if cipher_path.exists():
        cipher_sheet(wb, json.loads(cipher_path.read_text()))
    else:
        print(f'no {cipher_path}, so no cipher sheet')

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
        'Cipher language (plans/cipher-language.md, 2026-12-04): 2,978 held-out checks of 7 languages, with the letters '
        'of the target text swapped by a fixed key and a private-use language code, so the model has never seen the '
        'language. Code only: the real text with the private-use code. Read by scripts/cipher-report.js '
        '(llmTrainingData/cipher/report.json). 4B stock: Qwen3-4B-Instruct-2507, the base of the 4B fine-tune, '
        'at the release\'s quantization (Q5_K_M), with the app\'s prompt.',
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

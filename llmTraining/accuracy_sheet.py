"""Builds the accuracy history spreadsheet (plans/accuracy-history-spreadsheet.md, Step 5).

Reads llm-eval-results/accuracy-sweeps/table.json (from scripts/accuracy-sweep/report.js) and writes
llm-eval-results/accuracy-sweeps/accuracy-history.xlsx. Run from the repo folder:

    scripts/accuracy-sweep/report.js
    llmTraining/.venv/bin/python llmTraining/accuracy_sheet.py [TABLE_JSON] [OUT_XLSX]

Sheets: Summary (AI with algorithm and algorithm alone on held-out checks, with charts), By method,
Changes (each sweep against the previous one), Sweeps, Data (the long table) and Notes. Cells of runs
not finished yet are left empty.
"""
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import LineChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

# unfoldingWord brand colors
OCEAN = '014263'
INSPIRE = '31ADE3'
CULTIVATE = '70C9CC'
TECH = '231F20'
KINDLE = 'E59D33'
LIGHT = 'EAF6FB'

SETS = ['known-hist', 'known-nohist', 'tamil-hist', 'tamil-nohist']
SUBSETS = {
    'known-hist': 'Known languages, with history',
    'known-nohist': 'Known languages, no history',
    'tamil-hist': 'Tamil (untrained language), with history',
    'tamil-nohist': 'Tamil (untrained language), no history',
}
SIZES = ['0.6b', '1.7b', '4b']
SIZE_LABELS = {'0.6b': '0.6B', '1.7b': '1.7B', '4b': '4B'}
GREEN = '2E9E44'  # the 4B's line (the author asked for green: the brand's Ocean was too close to the algorithm's near-black)
SIZE_COLORS = {'0.6b': KINDLE, '1.7b': INSPIRE, '4b': GREEN}
# the Summary's columns per subset: the algorithm, then each model alone and with the algorithm
SUMMARY_COLUMNS = [('Algorithm', 'Algorithm', '')] + [
    (label, method, size) for size in SIZES
    for label, method in ((f'{SIZE_LABELS[size]} AI only', 'AI only'), (f'{SIZE_LABELS[size]} AI with algorithm', 'AI with algorithm'))]
PCT = '0.0%'

HEADER_FILL = PatternFill('solid', fgColor=OCEAN)
GROUP_FILL = PatternFill('solid', fgColor=CULTIVATE)
BAND_FILL = PatternFill('solid', fgColor=LIGHT)
HEADER_FONT = Font(bold=True, color='FFFFFF')
TITLE_FONT = Font(bold=True, size=16, color=OCEAN)
NOTE_FONT = Font(italic=True, color='555555')
THIN = Side(style='thin', color='BBBBBB')


def header(ws, row, values, fill=HEADER_FILL, font=HEADER_FONT, start=1):
    for i, value in enumerate(values):
        cell = ws.cell(row=row, column=start + i, value=value)
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        cell.border = Border(bottom=THIN)


def set_widths(ws, widths):
    for i, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width


def title(ws, text, note=None):
    ws['A1'] = text
    ws['A1'].font = TITLE_FONT
    if note:
        ws['A2'] = note
        ws['A2'].font = NOTE_FONT


def main():
    table_path = Path(sys.argv[1] if len(sys.argv) > 1 else 'llm-eval-results/accuracy-sweeps/table.json')
    out_path = Path(sys.argv[2] if len(sys.argv) > 2 else 'llm-eval-results/accuracy-sweeps/accuracy-history.xlsx')
    table = json.loads(table_path.read_text())
    rows = table['rows']
    sweeps = table['sweeps']
    index = {(r['sweep'], r['set'], r['split'], r['method'], r['size']): r for r in rows}

    def top1(sweep, s, split, method, size=''):
        r = index.get((sweep, s, split, method, size))
        return r['top1'] / r['cases'] if r and r['cases'] else None

    wb = Workbook()

    # Summary
    ws = wb.active
    ws.title = 'Summary'
    title(ws, 'translationWords suggestions: accuracy over time',
          'Top-1 accuracy (the first suggestion is the words the translator aligned) on checks no released '
          'fine-tune trained on. "AI only": the model alone; "AI with algorithm": what translationCore showed at each point.')
    first_col = 4
    group_row, head_row = 4, 5
    header(ws, head_row, ['Sweep', 'Date', 'What changed'])
    width = len(SUMMARY_COLUMNS)
    for g, s in enumerate(SETS):
        col = first_col + g * width
        ws.merge_cells(start_row=group_row, start_column=col, end_row=group_row, end_column=col + width - 1)
        header(ws, group_row, [SUBSETS[s]], fill=GROUP_FILL, font=Font(bold=True, color=OCEAN), start=col)
        header(ws, head_row, [label for label, _, _ in SUMMARY_COLUMNS], start=col)
    for i, sweep in enumerate(sweeps):
        r = head_row + 1 + i
        ws.cell(row=r, column=1, value=sweep['id']).font = Font(bold=True)
        ws.cell(row=r, column=2, value=sweep['date'])
        ws.cell(row=r, column=3, value=sweep['change']).alignment = Alignment(wrap_text=True, vertical='top')
        for g, s in enumerate(SETS):
            col = first_col + g * width
            values = [top1(sweep['id'], s, 'held out', method, size) for _, method, size in SUMMARY_COLUMNS]
            for j, value in enumerate(values):
                cell = ws.cell(row=r, column=col + j, value=value)
                cell.number_format = PCT
                if i % 2:
                    cell.fill = BAND_FILL
    last_row = head_row + len(sweeps)
    n_note = head_row + len(sweeps) + 2
    held = [r for r in rows if r['split'] == 'held out' and r['method'] == 'Algorithm' and r['sweep'] == sweeps[0]['id']]
    counts = ', '.join(f"{SUBSETS[r['set']]}: {r['cases']:,}" for r in held)
    ws.cell(row=n_note, column=1, value=f'Checks per column: {counts}. Empty cells: runs not finished yet.').font = NOTE_FONT
    ws.row_dimensions[head_row].height = 45
    set_widths(ws, [7, 11, 46] + [11] * (width * len(SETS)))
    ws.freeze_panes = ws.cell(row=head_row + 1, column=first_col)
    for r in range(head_row + 1, last_row + 1):
        ws.row_dimensions[r].height = 30

    # one chart per subset
    for g, s in enumerate(SETS):
        chart = LineChart()
        chart.title = SUBSETS[s]
        chart.y_axis.title = 'Top-1'
        chart.y_axis.number_format = '0%'
        chart.y_axis.scaling.min = 0
        chart.y_axis.scaling.max = 1
        chart.height, chart.width = 15, 18
        chart.legend.position = 'b'
        col = first_col + g * width
        data = Reference(ws, min_col=col, max_col=col + width - 1, min_row=head_row, max_row=last_row)
        chart.add_data(data, titles_from_data=True)
        chart.set_categories(Reference(ws, min_col=1, min_row=head_row + 1, max_row=last_row))
        # each model's colour: dashed alone, solid with the algorithm
        for series, (_, method, size) in zip(chart.series, SUMMARY_COLUMNS):
            color = SIZE_COLORS.get(size, TECH)
            series.graphicalProperties.line.solidFill = color
            series.graphicalProperties.line.width = 28000
            if method == 'AI only':
                series.graphicalProperties.line.dashStyle = 'dash'
            series.marker.symbol = 'circle'
            series.marker.graphicalProperties.solidFill = color
            series.marker.graphicalProperties.line.solidFill = color
            series.smooth = False
        anchor_row = n_note + 2 + (g // 2) * 30
        anchor_col = 1 if g % 2 == 0 else 7
        ws.add_chart(chart, f'{get_column_letter(anchor_col)}{anchor_row}')

    # By method
    ws = wb.create_sheet('By method')
    title(ws, 'Every method, by sweep, subset and split',
          '"AI only": the model alone, no answer counts as wrong. "AI with algorithm": what the app showed. '
          '"Held out": checks no released fine-tune trained on; "trained on": the rest.')
    cols = ['Subset', 'Split', 'Sweep', 'Checks', 'Algorithm']
    for size in SIZES:
        cols += [f'{SIZE_LABELS[size]} AI only', f'{SIZE_LABELS[size]} AI with algorithm']
    header(ws, 4, cols)
    r = 5
    for s in SETS:
        splits = ['held out'] if s.startswith('tamil') else ['held out', 'trained on', 'all']
        for split in splits:
            for sweep in sweeps:
                base = index.get((sweep['id'], s, split, 'Algorithm', ''))
                values = [SUBSETS[s], split, sweep['id'], base['cases'] if base else None,
                          top1(sweep['id'], s, split, 'Algorithm')]
                for size in SIZES:
                    values += [top1(sweep['id'], s, split, 'AI only', size),
                               top1(sweep['id'], s, split, 'AI with algorithm', size)]
                for c, value in enumerate(values, start=1):
                    cell = ws.cell(row=r, column=c, value=value)
                    if c >= 5:
                        cell.number_format = PCT
                r += 1
            r += 1
    set_widths(ws, [38, 11, 7, 9, 11] + [13] * 6)
    ws.freeze_panes = 'D5'

    # Changes
    ws = wb.create_sheet('Changes')
    title(ws, 'Each sweep against the previous one',
          'The same checks in every sweep. "Right only before/after": checks one sweep got right and the other did not; '
          'p is an exact McNemar test (below 0.05: unlikely to be chance).')
    header(ws, 4, ['Subset', 'Split', 'Method', 'Model size', 'From', 'To', 'Before', 'After', 'Change (points)',
                   'Right only before', 'Right only after', 'p', 'Below 0.05'])
    r = 5
    for row in rows:
        if 'previousSweep' not in row or row['split'] == 'trained on':
            continue
        before = top1(row['previousSweep'], row['set'], row['split'], row['method'], row['size'])
        after = row['top1'] / row['cases']
        values = [row['subset'], row['split'], row['method'], SIZE_LABELS.get(row['size'], ''),
                  row['previousSweep'], row['sweep'], before, after,
                  round(100 * (after - before), 1) if before is not None else None,
                  row['onlyBefore'], row['onlyAfter'], row['p'], 'yes' if row['p'] < 0.05 else '']
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=r, column=c, value=value)
            if c in (7, 8):
                cell.number_format = PCT
            if c == 12:
                cell.number_format = '0.0000'
        if row['p'] < 0.05 and row['onlyAfter'] > row['onlyBefore']:
            ws.cell(row=r, column=9).font = Font(bold=True, color=OCEAN)
        elif row['p'] < 0.05:
            ws.cell(row=r, column=9).font = Font(bold=True, color=KINDLE)
        r += 1
    set_widths(ws, [38, 10, 18, 10, 6, 6, 9, 9, 10, 11, 11, 9, 9])
    ws.freeze_panes = 'A5'
    ws.auto_filter.ref = f'A4:M{r - 1}'

    # Sweeps
    ws = wb.create_sheet('Sweeps')
    title(ws, 'What each sweep is', 'Each sweep runs the code of its commit, from its own git worktree.')
    header(ws, 4, ['Sweep', 'Date', 'Commit', 'What changed', 'Plan', 'Algorithm answers alone at',
                   '0.6B model', '1.7B model', '4B model'])
    for i, sweep in enumerate(sweeps):
        values = [sweep['id'], sweep['date'], sweep['commit'], sweep['change'], sweep.get('plan', ''),
                  sweep['cutoff'] if sweep['cutoff'] is not None else 'never (AI asked for every check)'] + \
            [Path(sweep['models'][size]).stem for size in SIZES]
        for c, value in enumerate(values, start=1):
            ws.cell(row=5 + i, column=c, value=value).alignment = Alignment(wrap_text=True, vertical='top')
    set_widths(ws, [7, 11, 9, 50, 34, 16, 28, 28, 28])

    # Data
    ws = wb.create_sheet('Data')
    title(ws, 'Every measurement', 'One row per sweep, subset, split, method and model.')
    cols = ['Sweep', 'Date', 'Subset', 'Split', 'Method', 'Model size', 'Model', 'Checks', 'Right', 'Top-1',
            'Wrong at confidence 80+', 'No answer', 'Previous sweep', 'Right only before', 'Right only after', 'p']
    header(ws, 4, cols)
    for i, row in enumerate(rows):
        values = [row['sweep'], row['date'], row['subset'], row['split'], row['method'],
                  SIZE_LABELS.get(row['size'], ''), row['model'], row['cases'], row['top1'],
                  row['top1'] / row['cases'], row['wrong80'], row['noAnswer'], row.get('previousSweep'),
                  row.get('onlyBefore'), row.get('onlyAfter'), row.get('p')]
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=5 + i, column=c, value=value)
            if c == 10:
                cell.number_format = PCT
            if c == 16:
                cell.number_format = '0.0000'
    set_widths(ws, [7, 11, 38, 10, 18, 10, 34, 8, 8, 8, 12, 10, 10, 11, 11, 9])
    ws.freeze_panes = 'A5'
    ws.auto_filter.ref = f'A4:P{4 + len(rows)}'

    # Notes
    ws = wb.create_sheet('Notes')
    title(ws, 'How this was measured')
    held_files = table['sample']['heldOutFiles']
    notes = [
        f"Checks: a fixed sample of {table['sample']['checks']:,} translationWords checks from the case files in "
        'llmTrainingData (at most 300 per file, seed 20261130; every Tamil check). Each is measured with its history and '
        'again with no history. Every method and sweep uses the same checks.',
        'Answers: each check\'s expected answer is the target words the translator aligned to the check\'s original-language '
        'quote. The history is the aligned answers of earlier checks in the same group, standing in for saved selections. '
        'No request gets the extra history translationCore adds from word alignments when "Use word alignments" is on.',
        'Top-1: the first suggestion is exactly one of the expected answers (punctuation and case ignored).',
        'Algorithm: the matching algorithm alone. With no history it gives no answer, so it scores 0%.',
        'AI only: the model\'s first answer for every check; no answer counts as wrong.',
        'AI with algorithm: what translationCore showed at that point: the algorithm answers alone when its confidence '
        'reaches the sweep\'s cutoff (none before 2026-11-10, 100, then 95 from 2026-11-21), otherwise the model, and the '
        'algorithm when the model gives nothing.',
        f"Held out: the {len(held_files)} case files no released fine-tune (D3, R0v2, R0v6, R0v7) trained on: "
        + ', '.join(held_files) + '. Tamil is in no training project. "Trained on" checks are training examples for the '
        'fine-tunes, so their scores there measure memory as much as skill; compare models on held-out checks.',
        'Sweeps: each runs its own commit\'s code (prompt, temperature, parsing, algorithm), compiled from a git worktree, '
        'with the models current then, through llama-server (GGUF builds, seed 42, one request per call). A caching proxy '
        'answered requests already asked, so sweeps that send the same requests share the model\'s answers.',
        'Known languages: the target languages of the training projects (Arabic, Bengali, English, Spanish, Farsi, '
        'Gujarati, Hindi, Indonesian, Nepali, Odia, Russian, Telugu, Tajik, Vietnamese). Tamil: 5 books under the Arabic GL.',
        'Plan: plans/accuracy-history-spreadsheet.md in checking-tool-wrapper. Built from '
        f"table.json of {table['createdAt'][:16].replace('T', ' ')} UTC.",
    ]
    if table['missing']:
        notes.append('Not finished when built: ' + ', '.join(table['missing']) + '.')
    for i, note in enumerate(notes):
        cell = ws.cell(row=3 + i, column=1, value=note)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
        ws.row_dimensions[3 + i].height = max(30, 15 * (len(note) // 110 + 1))
    ws.column_dimensions['A'].width = 120

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)
    print(f'wrote {out_path}')


if __name__ == '__main__':
    main()

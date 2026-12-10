"""Builds a spreadsheet of the training and test data: spreadsheets/training-data.xlsx.

Reads every case file in llmTrainingData/*.json (one translationCore project under one gateway
language each; a check is one case) and the fine-tune manifest of the run whose split it reports
(default R0v8: llmTrainingData/finetune-r0v8/manifest.json, its `options.testProjects` and
`byProject` example counts). Run from the repo folder:

    llmTraining/.venv/bin/python llmTraining/training_data_sheet.py [FINETUNE_DIR] [OUT_XLSX]

Sheets: Summary, Case files (one row per file), Projects (with the run's example counts), By target
language, By gateway language, Notes.
"""
import json
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

OCEAN, INSPIRE, CULTIVATE, KINDLE, LIGHT = '014263', '31ADE3', '70C9CC', 'E59D33', 'EAF6FB'
HEADER_FILL = PatternFill('solid', fgColor=OCEAN)
TEST_FILL = PatternFill('solid', fgColor='FCEBD3')
BAND_FILL = PatternFill('solid', fgColor=LIGHT)
HEADER_FONT = Font(bold=True, color='FFFFFF')
TITLE_FONT = Font(bold=True, size=16, color=OCEAN)
NOTE_FONT = Font(italic=True, color='555555')
THIN = Side(style='thin', color='BBBBBB')

LANGUAGES = {
    'ar': 'Arabic', 'bn': 'Bengali', 'en': 'English', 'es-419': 'Spanish (Latin America)', 'fa': 'Persian (Farsi)',
    'gu': 'Gujarati', 'hi': 'Hindi', 'id': 'Indonesian', 'ne': 'Nepali', 'or': 'Odia', 'ru': 'Russian',
    'ta': 'Tamil', 'te': 'Telugu', 'tg': 'Tajik', 'vi': 'Vietnamese',
}
BOOKS = {
    'gen': 'Genesis', 'exo': 'Exodus', 'jos': 'Joshua', 'rut': 'Ruth', '1sa': '1 Samuel', 'neh': 'Nehemiah',
    'est': 'Esther', 'psa': 'Psalms', 'isa': 'Isaiah', 'jon': 'Jonah', 'oba': 'Obadiah',
    'mat': 'Matthew', 'mrk': 'Mark', 'luk': 'Luke', 'jhn': 'John', 'act': 'Acts', 'rom': 'Romans',
    '1co': '1 Corinthians', '2co': '2 Corinthians', 'gal': 'Galatians', 'eph': 'Ephesians', 'php': 'Philippians',
    'col': 'Colossians', '1th': '1 Thessalonians', '2th': '2 Thessalonians', '1ti': '1 Timothy', '2ti': '2 Timothy',
    'tit': 'Titus', 'phm': 'Philemon', 'heb': 'Hebrews', 'jas': 'James', '1pe': '1 Peter', '2pe': '2 Peter',
    '1jn': '1 John', '2jn': '2 John', '3jn': '3 John', 'jud': 'Jude', 'rev': 'Revelation',
}
NT = {'mat', 'mrk', 'luk', 'jhn', 'act', 'rom', '1co', '2co', 'gal', 'eph', 'php', 'col', '1th', '2th', '1ti', '2ti',
      'tit', 'phm', 'heb', 'jas', '1pe', '2pe', '1jn', '2jn', '3jn', 'jud', 'rev'}


def header(ws, row, values, start=1):
    for i, value in enumerate(values):
        cell = ws.cell(row=row, column=start + i, value=value)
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


def write_rows(ws, start_row, rows, test_col=None, number_cols=()):
    for r, values in enumerate(rows):
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=start_row + r, column=c, value=value)
            if c in number_cols:
                cell.number_format = '#,##0'
            if test_col and values[test_col - 1] == 'test':
                cell.fill = TEST_FILL
            elif r % 2:
                cell.fill = BAND_FILL


def main():
    finetune = Path(sys.argv[1] if len(sys.argv) > 1 else 'llmTrainingData/finetune-r0v8')
    out = Path(sys.argv[2] if len(sys.argv) > 2 else 'spreadsheets/training-data.xlsx')
    manifest = json.loads((finetune / 'manifest.json').read_text())
    name = finetune.name.replace('finetune-', '')
    run = name[:1].upper() + name[1:]  # e.g. R0v8
    test_projects = manifest['options']['testProjects']
    by_project = manifest['byProject']

    files = []
    for path in sorted(Path('llmTrainingData').glob('*.json')):
        cases = json.loads(path.read_text())
        if not cases:
            continue
        first = cases[0]
        book = first['contextId']['reference']['bookId']
        project = path.stem.split('_book_')[0]
        gl_part = path.stem.split('_book_')[1]
        source = first.get('source', '')
        gl_bible = source.split(' GL ')[1].split(' ')[1] if ' GL ' in source else ''
        split = 'test' if any(path.stem.startswith(p + '_') for p in test_projects) else 'training'
        files.append({
            'file': path.stem, 'project': project, 'book': book, 'bookName': BOOKS.get(book, book),
            'testament': 'NT' if book in NT else 'OT', 'target': first['targetLang'], 'gl': first['glLang'],
            'glOwner': gl_part.rsplit('_', 1)[0], 'glBible': gl_bible, 'checks': len(cases), 'split': split,
        })

    wb = Workbook()

    # Summary
    ws = wb.active
    ws.title = 'Summary'
    title(ws, 'translationWords AI training and test data',
          f'From llmTrainingData on {date.today().isoformat()}; split as fine-tune {run} uses it '
          f'(test projects are never trained on).')
    header(ws, 4, ['Split', 'Case files', 'Projects', 'Target languages', 'OT checks', 'NT checks', 'All checks',
                   f'{run} examples'])
    rows = []
    for split in ['training', 'test']:
        part = [f for f in files if f['split'] == split]
        examples = sum(manifest['counts'].get(k, 0) for k in (['train', 'valid'] if split == 'training' else ['test']))
        rows.append([split, len(part), len({f['project'] for f in part}), len({f['target'] for f in part}),
                     sum(f['checks'] for f in part if f['testament'] == 'OT'),
                     sum(f['checks'] for f in part if f['testament'] == 'NT'), sum(f['checks'] for f in part), examples])
    rows.append(['all', len(files), len({f['project'] for f in files}), len({f['target'] for f in files}),
                 sum(r[4] for r in rows), sum(r[5] for r in rows), sum(r[6] for r in rows), sum(r[7] for r in rows)])
    write_rows(ws, 5, rows, number_cols=(2, 3, 4, 5, 6, 7, 8))
    for c in range(1, 9):
        ws.cell(row=7, column=c).font = Font(bold=True)
    ws.cell(row=9, column=1, value=f'{run} examples: training and validation examples (training row) and test '
            f'examples (test row) after the exporter\'s filtering: {manifest["counts"]["train"]:,} train, '
            f'{manifest["counts"]["valid"]:,} validation, {manifest["counts"]["test"]:,} test.').font = NOTE_FONT
    ws.cell(row=10, column=1, value=f'Test projects ({len(test_projects)}): ' + ', '.join(test_projects)).font = NOTE_FONT
    widths(ws, [12, 12, 11, 12, 12, 12, 12, 14])

    # Case files
    ws = wb.create_sheet('Case files')
    title(ws, 'Case files', 'One row per file: a translationCore project checked under one gateway language. '
          'Test rows are shaded.')
    header(ws, 4, ['File', 'Project', 'Book', 'Testament', 'Target language', 'Target code', 'Gateway language',
                   'GL code', 'GL owner', 'GL bible', 'Checks', f'{run} split'])
    write_rows(ws, 5, [[f['file'], f['project'], f['bookName'], f['testament'], LANGUAGES.get(f['target'], f['target']),
                        f['target'], LANGUAGES.get(f['gl'], f['gl']), f['gl'], f['glOwner'], f['glBible'], f['checks'],
                        f['split']] for f in files], test_col=12, number_cols=(11,))
    widths(ws, [42, 16, 15, 10, 22, 10, 22, 9, 15, 9, 9, 11])
    ws.freeze_panes = 'B5'
    ws.auto_filter.ref = f'A4:L{4 + len(files)}'

    # Projects
    ws = wb.create_sheet('Projects')
    title(ws, 'Projects', f'A project can be checked under several gateway languages (one case file each). '
          f'{run} examples: what the fine-tune used from the project after filtering.')
    projects = defaultdict(list)
    for f in files:
        projects[f['project']].append(f)
    header(ws, 4, ['Project', 'Book', 'Testament', 'Target language', 'Gateway languages', 'Checks', f'{run} split',
                   f'{run} train examples', f'{run} validation examples', f'{run} test examples'])
    prow = []
    for project, part in sorted(projects.items()):
        f = part[0]
        prow.append([project, f['bookName'], f['testament'], LANGUAGES.get(f['target'], f['target']),
                     ', '.join(sorted(LANGUAGES.get(p['gl'], p['gl']) for p in part)), sum(p['checks'] for p in part),
                     f['split'], by_project.get('train', {}).get(project, 0), by_project.get('valid', {}).get(project, 0),
                     by_project.get('test', {}).get(project, 0)])
    write_rows(ws, 5, prow, test_col=7, number_cols=(6, 8, 9, 10))
    widths(ws, [16, 15, 10, 22, 40, 9, 11, 12, 12, 12])
    ws.freeze_panes = 'B5'
    ws.auto_filter.ref = f'A4:J{4 + len(prow)}'

    # By target / gateway language
    for sheet, key in [('By target language', 'target'), ('By gateway language', 'gl')]:
        ws = wb.create_sheet(sheet)
        title(ws, sheet)
        header(ws, 4, ['Language', 'Code', 'Projects', 'Case files', 'OT checks', 'NT checks', 'Training checks',
                       'Test checks', 'All checks'])
        groups = defaultdict(list)
        for f in files:
            groups[f[key]].append(f)
        lrow = []
        for code, part in sorted(groups.items(), key=lambda kv: -sum(p['checks'] for p in kv[1])):
            lrow.append([LANGUAGES.get(code, code), code, len({p['project'] for p in part}), len(part),
                         sum(p['checks'] for p in part if p['testament'] == 'OT'),
                         sum(p['checks'] for p in part if p['testament'] == 'NT'),
                         sum(p['checks'] for p in part if p['split'] == 'training'),
                         sum(p['checks'] for p in part if p['split'] == 'test'), sum(p['checks'] for p in part)])
        total = ['All', '', len({f['project'] for f in files}), len(files)] + \
            [sum(r[i] for r in lrow) for i in range(4, 9)]
        write_rows(ws, 5, lrow, number_cols=(3, 4, 5, 6, 7, 8, 9))
        # sort and filter the language rows; the total sits below a blank row, outside the filter
        ws.auto_filter.ref = f'A4:I{4 + len(lrow)}'
        total_row = 6 + len(lrow)
        write_rows(ws, total_row, [total], number_cols=(3, 4, 5, 6, 7, 8, 9))
        for c in range(1, 10):
            ws.cell(row=total_row, column=c).font = Font(bold=True)
        ws.freeze_panes = 'B5'
        widths(ws, [24, 8, 10, 11, 11, 11, 14, 11, 11])

    # Notes
    ws = wb.create_sheet('Notes')
    title(ws, 'Notes')
    notes = [
        'A check is one translationWords check of a project, in llmTrainingData/<file>.json. Its expected answer is the '
        'target words the translator aligned to the check\'s original-language quote; its history is the aligned '
        'answers of earlier checks in the same group, leaving out checks in the same verse (since 2026-12-01). '
        'A check with an empty history is not saved, so the counts are the checks with history.',
        'Testament: Old Testament books are Hebrew (uhb) and New Testament books Greek (ugnt).',
        f'Split: the test projects of fine-tune {run} (manifest options.testProjects); a project\'s every case file '
        'is on the same side. Test projects are never trained on.',
        f'{run} examples come from llmTrainingData/{finetune.name}/manifest.json (byProject): the exporter drops checks '
        'the algorithm already answers with certainty and others that would not help, and adds no-history copies of '
        'some, so they differ from the check counts.',
        'GL bible: the gateway-language bible the GL phrases were taken from (Arabic-GL files use avd).',
        'Built by llmTraining/training_data_sheet.py in checking-tool-wrapper.',
    ]
    for i, note in enumerate(notes):
        cell = ws.cell(row=3 + i, column=1, value=note)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
        ws.row_dimensions[3 + i].height = max(30, 15 * (len(note) // 110 + 1))
    ws.column_dimensions['A'].width = 120

    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    print(f'wrote {out}: {len(files)} case files, {len(projects)} projects, {sum(f["checks"] for f in files):,} checks')


if __name__ == '__main__':
    main()

"""Executes an acceptance notebook's code cells outside Colab or Kaggle, in a scratch folder.

Every switch stays off except RUN_PLAN, which only edits text, so nothing is rendered or synthesised. The engine is
cloned from this repository at its current commit. Usage: python3 run-notebook.py <notebook.ipynb> <empty folder>
"""
import json
import os
import subprocess
import sys
import types

notebook, scratch = sys.argv[1], os.path.abspath(sys.argv[2])
repo = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
os.environ['DRISHYAFORGE_REPO'] = 'file://' + repo.replace(os.sep, '/')
os.environ['DRISHYAFORGE_REF'] = subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=repo, capture_output=True, text=True, check=True).stdout.strip()
os.makedirs(scratch, exist_ok=True)

# The download helpers exist only inside Colab.
google, colab = types.ModuleType('google'), types.ModuleType('google.colab')
colab.files = types.SimpleNamespace(download=lambda path: print('download', os.path.basename(path)))
colab.drive = types.SimpleNamespace(mount=lambda path: None)
google.colab = colab
sys.modules.update({'google': google, 'google.colab': colab})

with open(notebook, encoding='utf-8') as handle:
    cells = json.load(handle)['cells']
names = {}
for index, cell in enumerate(cells):
    if cell['cell_type'] != 'code':
        continue
    source = ''.join(cell['source'])
    source = source.replace('/content', scratch).replace('/kaggle/working', scratch).replace('RUN_PLAN = False', 'RUN_PLAN = True')
    print(f'--- cell {index}', flush=True)
    exec(compile(source, f'{notebook}#cell{index}', 'exec'), names)
print('every cell ran')

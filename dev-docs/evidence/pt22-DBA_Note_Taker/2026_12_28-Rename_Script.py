#!/usr/bin/env python3
# Source: written on 28.12.2026 for the rename Behrad asked for ("change the name", "no trace of yogurt").
# Part: dev-docs/2026_12_22-READY4QA-pt22-DBA_Note_Taker.md
"""
Renames the upstream desktop app (Yogurt, by Frigade, MIT) to Daybound inside a checkout:
the text of every text file first, then every folder and file name.

- LICENSE files are left alone: the MIT licence needs the upstream copyright line.
- Hosts are mapped to names under daybound.co, never to a host nobody owns (an unowned host could be registered by
  someone else and would then receive shared notes or serve updates).
- Only files git does not ignore are rewritten; ignored content inside a renamed folder moves with the folder.

Run it again on a fresh upstream checkout to bring a newer upstream version to the same names.
usage: python3 -I 2026_12_28-Rename_Script.py /path/to/checkout
"""
import os, re, subprocess, sys

root = os.path.abspath(sys.argv[1])
OWNER_REPO = 'behradm/daybound-desktop'
W = r'(?![A-Za-z0-9_])'          # not followed by more of a word: window.yogurt.sounds is not the host yogurt.so
B = r'(?<![A-Za-z0-9_])'
RULES = [(re.compile(p), r) for p, r in [
    # hosts first, every one to a name under daybound.co
    (r'https://yogurtdownloads\.blob\.core\.windows\.net/releases', 'https://daybound.co/desktop/releases'),
    (r'yogurtdownloads\.blob\.core\.windows\.net', 'daybound.co'),
    (r'share-api\.yogurt\.so' + W, 'share-api.daybound.co'),
    (B + r'yogurt\.so' + W, 'daybound.co'),
    (B + r'yogurt\\\.so' + W, r'daybound\\.co'),   # the same host inside a regular expression in a test
    # the repository and the app ids
    (r'io\.github\.FrigadeHQ/yogurt', 'io.github.' + OWNER_REPO),
    (r'FrigadeHQ/yogurt', OWNER_REPO),
    (B + r'so\.yogurt' + W, 'co.daybound'),
    # the name itself, in its 3 spellings
    (r'Yogurt', 'Daybound'), (r'yogurt', 'daybound'), (r'YOGURT', 'DAYBOUND'),
]]
NAME = [(re.compile(p), r) for p, r in [(r'Yogurt', 'Daybound'), (r'yogurt', 'daybound'), (r'YOGURT', 'DAYBOUND')]]
LEFT = re.compile(r'yogurt', re.I)

def files():
    out = subprocess.run(['git', '-C', root, 'ls-files', '-z', '-co', '--exclude-standard'], check=True, capture_output=True).stdout
    return [f for f in out.decode().split('\0') if f and os.path.lexists(os.path.join(root, f))]

def keep(path):  # licence files stay as they are
    return os.path.basename(path).upper().startswith('LICENSE')

def rename(text, rules):
    for pattern, to in rules:
        text = pattern.sub(to, text)
    return text

changed, binary = 0, []
for f in files():
    full = os.path.join(root, f)
    if keep(f) or os.path.islink(full) or not os.path.isfile(full):
        continue
    data = open(full, 'rb').read()
    if not LEFT.search(data.decode('latin-1')):
        continue
    try:
        if b'\0' in data: raise UnicodeDecodeError('', b'', 0, 0, '')
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        binary.append(f); continue
    new = rename(text, RULES)
    if new != text:
        open(full, 'w', encoding='utf-8', newline='').write(new); changed += 1

# folders, deepest first, so a parent's old path is still valid while its children are renamed
dirs = set()
for f in files():
    d = os.path.dirname(f)
    while d:
        dirs.add(d); d = os.path.dirname(d)
moved = 0
for d in sorted(dirs, key=lambda p: -p.count('/')):
    base = os.path.basename(d)
    if LEFT.search(base):
        os.rename(os.path.join(root, d), os.path.join(root, os.path.dirname(d), rename(base, NAME))); moved += 1
for f in files():
    base = os.path.basename(f)
    if LEFT.search(base) and not keep(f):
        os.rename(os.path.join(root, f), os.path.join(root, os.path.dirname(f), rename(base, NAME))); moved += 1

print(f'{changed} files rewritten, {moved} folders and files renamed')
if binary: print('binary files that hold the old name (not rewritten):', *binary, sep='\n  ')
left = [f for f in files() if not keep(f) and (LEFT.search(f) or (os.path.isfile(os.path.join(root, f)) and LEFT.search(open(os.path.join(root, f), 'rb').read().decode('latin-1'))))]
print(f'{len(left)} files still hold the old name', *left[:40], sep='\n  ')

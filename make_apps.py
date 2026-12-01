#!/usr/bin/env python3
"""apps.js 의 앱마다 knu1/<path>/index.html 과 manifest.webmanifest 를 만든다.
목록에서 빠진 옛 앱 폴더(.apps 에 기록된 것)는 지운다. 사용: python3 make_apps.py"""
import json, os, re, shutil

ROOT = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(ROOT, 'apps.js'), encoding='utf-8').read()
apps = []
for m in re.finditer(r"\{([^{}]*path:[^{}]*)\}", src):
    body = m.group(1)
    get = lambda k: (re.search(k + r":\s*'([^']*)'", body) or [None, None])[1]
    apps.append({'path': get('path'), 'name': get('name'), 'desc': get('desc')})
assert apps and all(a['path'] and a['name'] for a in apps), apps

tpl = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
man = json.load(open(os.path.join(ROOT, 'manifest.webmanifest'), encoding='utf-8'))
esc = lambda s: s.replace('&', '&amp;').replace('<', '&lt;').replace('"', '&quot;')

made = []
for a in apps:
    base = '../' * len(a['path'].split('/'))
    html = tpl
    html = html.replace('<title>본과 1학년</title>', f"<title>{esc(a['name'])}</title>")
    html = html.replace('content="본과 1학년"', f'content="{esc(a["name"])}"')
    html = re.sub(r'(href|src)="(icons/|config\.js|apps\.js|shell\.js)', lambda m: f'{m.group(1)}="{base}{m.group(2)}', html)
    html = html.replace('<p class="eyebrow">경북대학교 의과대학</p>', '<p class="eyebrow">경북대학교 의과대학 · 본과 1학년</p>')
    html = html.replace('<h1>본과 1학년</h1>', f"<h1>{esc(a['name'])}</h1>")
    html = html.replace(f'<script src="{base}config.js"></script>',
                        f'<script>window.APP_PATH={json.dumps(a["path"], ensure_ascii=False)};</script>\n<script src="{base}config.js"></script>')
    assert 'window.APP_PATH' in html and f'src="{base}shell.js"' in html
    d = os.path.join(ROOT, a['path']); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(html)
    m = dict(man, name=a['name'], short_name=a['name'], description=a['desc'] or a['name'],
             id='./', start_url='./', scope='./',
             icons=[dict(i, src=base + i['src']) for i in man['icons']])
    json.dump(m, open(os.path.join(d, 'manifest.webmanifest'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    made.append(a['path'])

rec = os.path.join(ROOT, '.apps')
old = open(rec, encoding='utf-8').read().split() if os.path.exists(rec) else []
for p in sorted(set(old) - set(made), key=len, reverse=True):
    d = os.path.join(ROOT, p)
    if os.path.isdir(d) and not any(q.startswith(p + '/') for q in made):
        shutil.rmtree(d); print('지움', p)
    elif os.path.exists(os.path.join(d, 'index.html')):
        os.remove(os.path.join(d, 'index.html')); os.remove(os.path.join(d, 'manifest.webmanifest')); print('지움', p)
open(rec, 'w', encoding='utf-8').write('\n'.join(made) + '\n')
print('만듦', ', '.join(made))

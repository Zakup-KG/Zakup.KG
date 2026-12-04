# Переносит иконки из макета MVP (mockups/mvp.html, <symbol id="i-...">) в приложение: lib/icons_mvp.dart.
# Запуск из папки mobile: python3 tool/gen_icons.py
import re

src = open('../mockups/mvp.html', encoding='utf-8').read()
out = ['// Создано tool/gen_icons.py из макета MVP (mockups/mvp.html). Не править руками.',
       '// Иконки линейные 24×24: обводка цветом иконки, толщина 2, скруглённые концы — как в макете.',
       '',
       'const Map<String, String> mvpIcons = {']
for m in re.finditer(r'<symbol id="i-([a-z0-9-]+)" viewBox="0 0 24 24">(.*?)</symbol>', src, re.S):
    name, body = m.group(1), ' '.join(m.group(2).split())
    body = body.replace('fill="currentColor"', 'fill="currentColor" stroke="none"')
    body = body.replace("'", "\\'").replace('$', '\\$')
    out.append(f"  '{name}': '{body}',")
out.append('};')
open('lib/icons_mvp.dart', 'w', encoding='utf-8').write('\n'.join(out) + '\n')
print(len(out) - 5, 'иконок')

#!/bin/bash
# نور البحر — تشغيل المنظومة كلها بدوسة واحدة (ماك / لينكس)
# الملف ده مجرد بوابة: كل المنطق في launcher.cjs — مصدر واحد للحقيقة (مفيش أي أسرار هنا)
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' "Node.js مش متسطّب. نزّل Node 20 أو أحدث من https://nodejs.org وبعدها شغّل الملف ده تاني."
  read -r -p "دوس Enter للخروج..." _; exit 1
fi
exec node launcher.cjs

#!/bin/bash
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)'; then
  echo "请先安装 Node.js 22 或更高版本。"
  read -r -p "按回车关闭"
  exit 1
fi
[ -x node_modules/.bin/electron ] || npm ci --no-audit --no-fund
if [ -z "${PLAYSPELL_CODEX_BIN:-}" ] && [ -x "$HOME/.local/bin/codex" ]; then
  export PLAYSPELL_CODEX_BIN="$HOME/.local/bin/codex"
fi
LOG="$(mktemp "${TMPDIR:-/tmp}/playspell-build.XXXXXX")"
echo "正在构建 PlaySpell 游诀……"
if ! npm run build >"$LOG" 2>&1; then
  echo "构建失败，日志保存在 $LOG"
  tail -20 "$LOG"
  read -r -p "按回车关闭"
  exit 1
fi
echo "首次使用可登录 ChatGPT，或在「设置 → 模型服务」接入外部 API。关闭这个窗口即可退出。"
exec node scripts/desktop-runtime.mjs .

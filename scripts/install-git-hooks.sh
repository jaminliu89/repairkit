#!/usr/bin/env bash
# 装 pre-push 判据闸门：推送前必须全链路验证通过（fail-closed）
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOOK="$ROOT/.git/hooks/pre-push"

cat > "$HOOK" <<'HOOKBODY'
#!/usr/bin/env bash
# RepairKit pre-push gate —— 判据不通过不许推
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
echo "[pre-push] 运行 npm run verify（sync → build → check → smoke）…"
if ! npm run verify >/tmp/repairkit-verify.log 2>&1; then
  echo "[pre-push] ❌ 验证失败，禁止推送。日志：/tmp/repairkit-verify.log"
  tail -25 /tmp/repairkit-verify.log
  exit 1
fi
echo "[pre-push] ✅ 全部判据通过"
HOOKBODY

chmod +x "$HOOK"
echo "已安装: $HOOK"

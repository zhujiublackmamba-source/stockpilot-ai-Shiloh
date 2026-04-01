#!/bin/bash
# StockPilot AI — 一键启动脚本

set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_BIN="$HOME/Downloads/node-v24.14.0-darwin-arm64/bin"

echo "🚀 启动 StockPilot AI..."
echo ""

# ── Backend ─────────────────────────────────────────────────────────────────
echo "📦 准备后端依赖..."
cd "$SCRIPT_DIR/backend"

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "⚠️  已创建 .env 文件，请填写 API 密钥后重新运行"
  echo "   文件位置: $SCRIPT_DIR/backend/.env"
fi

if [ ! -d "venv" ]; then
  echo "创建 Python 虚拟环境..."
  python3 -m venv venv
fi

source venv/bin/activate
pip install -q -r requirements.txt

mkdir -p data

echo "✅ 后端依赖就绪"
echo ""

# Start backend in background
echo "🔧 启动 FastAPI 后端 (端口 8000)..."
uvicorn main:app --host 0.0.0.0 --port 8000 --reload &
BACKEND_PID=$!
echo "   后端 PID: $BACKEND_PID"

# ── Frontend ─────────────────────────────────────────────────────────────────
echo ""
echo "📦 准备前端依赖..."
cd "$SCRIPT_DIR/frontend"

export PATH="$NODE_BIN:$PATH"

if [ ! -d "node_modules" ]; then
  echo "安装 npm 依赖 (首次需要几分钟)..."
  npm install
fi

echo "✅ 前端依赖就绪"
echo ""

echo "🎨 启动 React 前端 (端口 3000)..."
npm run dev &
FRONTEND_PID=$!
echo "   前端 PID: $FRONTEND_PID"

echo ""
echo "═══════════════════════════════════════════════"
echo "  ✅ StockPilot AI 已启动！"
echo ""
echo "  🌐 前端:  http://localhost:3000"
echo "  🔌 后端:  http://localhost:8000"
echo "  📚 API文档: http://localhost:8000/docs"
echo "═══════════════════════════════════════════════"
echo ""
echo "按 Ctrl+C 停止所有服务"

# Wait and cleanup on exit
trap "echo '停止服务...'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit 0" INT TERM
wait

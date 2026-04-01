#!/bin/bash
# ═══════════════════════════════════════════════════════════════
# StockPilot AI — One-Click Deploy Script
# ═══════════════════════════════════════════════════════════════
set -e

echo "╔═══════════════════════════════════════╗"
echo "║     StockPilot AI — Deploy            ║"
echo "╚═══════════════════════════════════════╝"

# ── Step 1: Build frontend ──
echo ""
echo "📦 Building frontend..."
cd "$(dirname "$0")/frontend"
npm ci --silent 2>/dev/null || npm install --silent
npm run build
echo "✅ Frontend built → dist/"

# ── Step 2: Copy to backend/static ──
echo ""
echo "📋 Copying to backend/static..."
rm -rf ../backend/static
cp -r dist ../backend/static
echo "✅ Static files ready"

# ── Step 3: Check .env ──
echo ""
if [ ! -f ../backend/.env ]; then
    echo "⚠️  No .env found! Copy .env.example and fill in your API keys:"
    echo "    cp backend/.env.example backend/.env"
    exit 1
fi
echo "✅ .env found"

# ── Step 4: Show deploy options ──
echo ""
echo "═══════════════════════════════════════"
echo "Choose deployment method:"
echo ""
echo "  1) Docker (recommended)"
echo "     cd $(dirname "$0") && docker compose up -d --build"
echo ""
echo "  2) Direct (no Docker)"
echo "     cd $(dirname "$0")/backend"
echo "     pip install -r requirements.txt"
echo "     uvicorn main:app --host 0.0.0.0 --port 8000"
echo ""
echo "  3) Railway (one-click cloud)"
echo "     railway login && railway up"
echo ""
echo "  4) Render / Fly.io"
echo "     See render.yaml or fly.toml"
echo ""
echo "After deploy, visit: http://YOUR_IP:8000"
echo "═══════════════════════════════════════"

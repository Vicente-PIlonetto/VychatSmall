#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_MAJOR="${NODE_MAJOR:-22}"
SERVICE_USER="${SERVICE_USER:-$USER}"

echo "Atualizando pacotes do Ubuntu..."
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg build-essential

if ! command -v node >/dev/null 2>&1; then
  echo "Instalando Node.js LTS..."
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | sudo -E bash -
  sudo apt-get install -y nodejs
else
  echo "Node.js já instalado: $(node --version)"
fi

echo "Instalando dependências..."
npm install --prefix "$PROJECT_DIR/backend"
npm install --prefix "$PROJECT_DIR/frontend"

echo "Preparando diretórios..."
mkdir -p "$PROJECT_DIR/uploads" "$PROJECT_DIR/backend/data"
chmod 750 "$PROJECT_DIR/uploads" "$PROJECT_DIR/backend/data"
chmod +x "$PROJECT_DIR/scripts/start.sh" "$PROJECT_DIR/scripts/install.sh" "$PROJECT_DIR/scripts/funnel.sh"

if id "$SERVICE_USER" >/dev/null 2>&1; then
  sudo chown -R "$SERVICE_USER:$SERVICE_USER" "$PROJECT_DIR/uploads" "$PROJECT_DIR/backend/data"
fi

if [ ! -f "$PROJECT_DIR/.env" ]; then
  cp "$PROJECT_DIR/.env.example" "$PROJECT_DIR/.env"
  echo "Arquivo .env criado a partir de .env.example. Edite JWT_SECRET e ADMIN_PASSWORD antes de produção."
fi

echo "Gerando build React..."
npm run build --prefix "$PROJECT_DIR/frontend"

echo "Ambiente preparado em $PROJECT_DIR"

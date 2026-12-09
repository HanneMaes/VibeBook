#!/usr/bin/env bash
set -euo pipefail

# VibeBook launcher (NixOS & Linux/WSL): pulls the latest GitHub code, starts the server, and opens the URL.
# Usage:
#   ./pull-and-launch.sh                              # Pull latest, run dev server, & open browser
#   ./pull-and-launch.sh --prod                       # Pull latest, build production bundle, & open browser
#   ./pull-and-launch.sh <github-url> [target-dir]    # Clone/link GitHub repo, pull latest, run, & open browser
#   REPO_URL=<github-url> ./pull-and-launch.sh        # Same as above via environment variable

MODE="dev"
OPEN_BROWSER="1"
TARGET_DIR=""
ARG_REPO_URL=""

for arg in "$@"; do
  case "$arg" in
    --prod|--production)
      MODE="prod"
      ;;
    --no-open)
      OPEN_BROWSER="0"
      ;;
    -h|--help)
      echo "Usage: $0 [--prod] [--no-open] [github-url] [repo-dir]"
      echo "  --prod      Build and run in production mode"
      echo "  --no-open   Start server without opening the browser automatically"
      echo "  github-url  Optional GitHub repo URL (or set REPO_URL=...)"
      exit 0
      ;;
    http://*|https://*|git@*|ssh://*)
      ARG_REPO_URL="$arg"
      ;;
    *)
      TARGET_DIR="$arg"
      ;;
  esac
done

REPO_URL="${ARG_REPO_URL:-${REPO_URL:-}}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${TARGET_DIR:-$SCRIPT_DIR}"

# Enter a Nix shell automatically on NixOS if not already inside one
if [ -z "${VIBEBOOK_IN_NIX_SHELL:-}" ]; then
  if [ -e /etc/NIXOS ] || ! command -v node >/dev/null 2>&1 || ! command -v git >/dev/null 2>&1; then
    ARGS_ESCAPED=""
    if [ "$#" -gt 0 ]; then
      ARGS_ESCAPED="$(printf ' %q' "$@")"
    fi
    if command -v nix-shell >/dev/null 2>&1 && nix-instantiate --find-file nixpkgs >/dev/null 2>&1; then
      export VIBEBOOK_IN_NIX_SHELL=1
      exec nix-shell -p git nodejs_22 gcc stdenv.cc.cc.lib lsof --run "bash $(printf '%q' "$0")${ARGS_ESCAPED}"
    elif command -v nix >/dev/null 2>&1; then
      export VIBEBOOK_IN_NIX_SHELL=1
      exec nix --extra-experimental-features "nix-command flakes" shell \
        nixpkgs#git nixpkgs#nodejs_22 nixpkgs#gcc nixpkgs#stdenv.cc.cc.lib nixpkgs#lsof \
        --command bash "$0" "$@"
    fi
  fi
fi

# Ensure libstdc++.so.6 is discoverable for sharp's prebuilt Linux native binary on NixOS
if command -v cc >/dev/null 2>&1; then
  LIBSTDCPP_PATH="$(cc -print-file-name=libstdc++.so.6 2>/dev/null || true)"
  if [ -n "$LIBSTDCPP_PATH" ] && [ "$LIBSTDCPP_PATH" != "libstdc++.so.6" ]; then
    LIBSTDCPP_DIR="$(dirname -- "$LIBSTDCPP_PATH")"
    export LD_LIBRARY_PATH="${LIBSTDCPP_DIR}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  fi
fi

# Clone repository if TARGET_DIR doesn't exist yet and REPO_URL is provided
if [ ! -d "$APP_DIR" ]; then
  if [ -n "$REPO_URL" ]; then
    echo "Cloning $REPO_URL into $APP_DIR..."
    git clone "$REPO_URL" "$APP_DIR"
  else
    echo "Error: Directory '$APP_DIR' does not exist. Pass a GitHub URL to clone it automatically." >&2
    exit 1
  fi
fi

cd "$APP_DIR"

# Link an unzipped directory to GitHub on first run if a repo URL was provided
if [ ! -d .git ] && [ -n "$REPO_URL" ]; then
  echo "Linking folder to $REPO_URL and fetching latest code..."
  git init
  git remote add origin "$REPO_URL"
  git fetch origin
  DEFAULT_BRANCH="$(git remote show origin 2>/dev/null | sed -n 's/.*HEAD branch: //p' | head -n1)"
  DEFAULT_BRANCH="${DEFAULT_BRANCH:-main}"
  git checkout -f -B "$DEFAULT_BRANCH" "origin/$DEFAULT_BRANCH"
  git branch --set-upstream-to="origin/$DEFAULT_BRANCH" "$DEFAULT_BRANCH" >/dev/null 2>&1 || true
elif [ -d .git ]; then
  echo "Pulling latest code..."
  if git rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1; then
    git pull --ff-only
  elif git remote get-url origin >/dev/null 2>&1; then
    CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
    git pull --ff-only origin "$CURRENT_BRANCH"
  else
    echo "No git remote configured; skipping git pull."
  fi
else
  echo "Not a git repository ($APP_DIR); pass your GitHub repo URL once to link it."
fi

echo "Installing dependencies..."
npm install

export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-3000}"
APP_URL="http://${HOST}:${PORT}"

stop_existing_on_port() {
  local port="$1"
  local pids=""
  if command -v lsof >/dev/null 2>&1; then
    pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  elif command -v fuser >/dev/null 2>&1; then
    fuser -k "${port}/tcp" >/dev/null 2>&1 || true
  fi
  if [ -n "$pids" ]; then
    echo "Stopping previous server on port ${port}..."
    kill $pids >/dev/null 2>&1 || true
    sleep 0.6
    # Force-kill any stragglers still holding the port
    if command -v lsof >/dev/null 2>&1; then
      pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
      if [ -n "$pids" ]; then
        kill -9 $pids >/dev/null 2>&1 || true
      fi
    fi
  fi
  pkill -f "tsx server.ts" >/dev/null 2>&1 || true

  # Wait until port is free
  for _ in $(seq 1 20); do
    if ! node -e "const net=require('net');const s=net.createConnection({host:'${HOST}',port:${port}});s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.25
  done
}

open_browser() {
  local url="$1"
  if [ "$OPEN_BROWSER" != "1" ]; then
    return 0
  fi

  # Wait briefly until OUR new local server responds
  for _ in $(seq 1 60); do
    if [ -n "$SERVER_PID" ] && ! kill -0 "$SERVER_PID" 2>/dev/null; then
      return 1
    fi
    if node -e "fetch('${url}/api/library').then(() => process.exit(0)).catch(() => process.exit(1))" >/dev/null 2>&1; then
      break
    fi
    sleep 0.4
  done

  echo "Opening ${url}..."
  if command -v wslview >/dev/null 2>&1; then
    wslview "$url" >/dev/null 2>&1 &
  elif [ -n "${WSL_DISTRO_NAME:-}" ] && command -v cmd.exe >/dev/null 2>&1; then
    cmd.exe /c start "" "$url" >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 &
  else
    echo "Open ${url} in your browser."
  fi
}

SERVER_PID=""
cleanup() {
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    pkill -P "$SERVER_PID" >/dev/null 2>&1 || true
    kill "$SERVER_PID" 2>/dev/null || true
  fi
  if command -v lsof >/dev/null 2>&1; then
    local leftover
    leftover="$(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
    if [ -n "$leftover" ]; then
      kill $leftover >/dev/null 2>&1 || true
    fi
  fi
}
trap cleanup EXIT INT TERM

stop_existing_on_port "$PORT"

if [ "$MODE" = "prod" ]; then
  echo "Building VibeBook..."
  npm run build
  echo "Starting VibeBook at ${APP_URL}"
  NODE_ENV=production npm start &
  SERVER_PID=$!
else
  echo "Starting VibeBook at ${APP_URL}"
  npm run dev &
  SERVER_PID=$!
fi

open_browser "$APP_URL"
wait "$SERVER_PID"

#!/usr/bin/env bash
set -euo pipefail

# VibeBook launcher (NixOS & Linux/WSL): pulls the latest GitHub code, clears stale instances, starts the server, and opens the URL.
# Usage:
#   ./pull-and-launch.sh                              # Pull latest, run dev server, & open browser
#   ./pull-and-launch.sh --prod                       # Pull latest, build production bundle, & open browser
#   ./pull-and-launch.sh <github-url> [target-dir]    # Clone/link GitHub repo, pull latest, run, & open browser
#   REPO_URL=<github-url> ./pull-and-launch.sh        # Same as above via environment variable

ORIG_ARGS=("$@")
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
SCRIPT_PATH="${SCRIPT_DIR}/$(basename -- "${BASH_SOURCE[0]}")"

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

SCRIPT_SIG_BEFORE=""
if [ -f "$SCRIPT_PATH" ] && command -v cksum >/dev/null 2>&1; then
  SCRIPT_SIG_BEFORE="$(cksum "$SCRIPT_PATH" 2>/dev/null || true)"
fi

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

# If git pull updated this launcher script, immediately re-exec the new version
if [ -z "${VIBEBOOK_REEXECED:-}" ] && [ -n "$SCRIPT_SIG_BEFORE" ] && [ -f "$SCRIPT_PATH" ] && command -v cksum >/dev/null 2>&1; then
  SCRIPT_SIG_AFTER="$(cksum "$SCRIPT_PATH" 2>/dev/null || true)"
  if [ "$SCRIPT_SIG_BEFORE" != "$SCRIPT_SIG_AFTER" ]; then
    echo "Launcher updated; restarting with latest launcher..."
    export VIBEBOOK_REEXECED=1
    exec bash "$SCRIPT_PATH" "${ORIG_ARGS[@]}"
  fi
fi

echo "Installing dependencies..."
npm install

export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-3000}"

is_port_in_use() {
  local port="$1"
  node -e "
    const net = require('net');
    let settled = false;
    const done = (busy) => { if (!settled) { settled = true; process.exit(busy ? 0 : 1); } };
    for (const host of ['127.0.0.1', '::1']) {
      const s = net.createConnection({ host, port: ${port} });
      s.setTimeout(300);
      s.on('connect', () => { s.destroy(); done(true); });
      s.on('timeout', () => { s.destroy(); });
      s.on('error', () => { s.destroy(); });
    }
    setTimeout(() => done(false), 350);
  " >/dev/null 2>&1
}

stop_existing_on_port() {
  local port="$1"

  # 1. Pure Node.js Linux /proc listener & stale VibeBook server killer (works without lsof/pkill)
  node -e "
    const fs = require('fs');
    const path = require('path');
    const targetPort = ${port};
    const hexPort = targetPort.toString(16).toUpperCase().padStart(4, '0');
    const inodes = new Set();

    for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
      try {
        const lines = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1);
        for (const line of lines) {
          const cols = line.trim().split(/\s+/);
          const localAddr = cols[1] || '';
          const state = cols[3] || '';
          const inode = cols[9] || '';
          if (state === '0A' && localAddr.endsWith(':' + hexPort) && inode) {
            inodes.add('socket:[' + inode + ']');
          }
        }
      } catch {}
    }

    const pids = new Set();
    try {
      for (const entry of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(entry)) continue;
        const pid = Number(entry);
        if (pid === process.pid) continue;

        try {
          const cmd = fs.readFileSync('/proc/' + entry + '/cmdline', 'utf8').replace(/\0/g, ' ');
          if (cmd.includes('tsx') && cmd.includes('server.ts')) {
            pids.add(pid);
          }
        } catch {}

        if (inodes.size > 0) {
          try {
            const fdDir = '/proc/' + entry + '/fd';
            for (const fd of fs.readdirSync(fdDir)) {
              try {
                const target = fs.readlinkSync(path.join(fdDir, fd));
                if (inodes.has(target)) {
                  pids.add(pid);
                  break;
                }
              } catch {}
            }
          } catch {}
        }
      }
    } catch {}

    for (const pid of pids) {
      try { process.kill(pid, 'SIGTERM'); } catch {}
    }
    if (pids.size > 0) {
      console.log('Stopped previous VibeBook process(es) on port ' + targetPort + ': ' + Array.from(pids).join(', '));
    }
  " 2>/dev/null || true

  # 2. Additional fallback helpers if present
  if command -v lsof >/dev/null 2>&1; then
    local lsof_pids
    lsof_pids="$(lsof -t -i :"$port" 2>/dev/null || true)"
    if [ -n "$lsof_pids" ]; then
      kill $lsof_pids >/dev/null 2>&1 || true
    fi
  fi
  if command -v fuser >/dev/null 2>&1; then
    fuser -k "${port}/tcp" >/dev/null 2>&1 || true
  fi
  pkill -f "tsx server.ts" >/dev/null 2>&1 || true

  # Wait up to 3s for graceful exit
  for _ in $(seq 1 12); do
    if ! is_port_in_use "$port"; then
      return 0
    fi
    sleep 0.25
  done

  # Force-kill if anything still holds the port
  node -e "
    const fs = require('fs');
    const path = require('path');
    const hexPort = (${port}).toString(16).toUpperCase().padStart(4, '0');
    const inodes = new Set();
    for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
      try {
        for (const line of fs.readFileSync(file, 'utf8').trim().split('\n').slice(1)) {
          const cols = line.trim().split(/\s+/);
          if (cols[3] === '0A' && (cols[1] || '').endsWith(':' + hexPort) && cols[9]) {
            inodes.add('socket:[' + cols[9] + ']');
          }
        }
      } catch {}
    }
    for (const entry of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number(entry);
      if (pid === process.pid) continue;
      try {
        for (const fd of fs.readdirSync('/proc/' + entry + '/fd')) {
          try {
            if (inodes.has(fs.readlinkSync(path.join('/proc/' + entry + '/fd', fd)))) {
              process.kill(pid, 'SIGKILL');
              break;
            }
          } catch {}
        }
      } catch {}
    }
  " 2>/dev/null || true

  sleep 0.4
}

stop_existing_on_port "$PORT"

# If port is STILL held (for instance by a root/system service), choose the next free port cleanly
if is_port_in_use "$PORT"; then
  ORIG_PORT="$PORT"
  for candidate in $(seq $((PORT + 1)) $((PORT + 20))); do
    if ! is_port_in_use "$candidate"; then
      export PORT="$candidate"
      break
    fi
  done
  if [ "$PORT" != "$ORIG_PORT" ]; then
    echo "Port ${ORIG_PORT} is busy with another process; using free port ${PORT} instead."
  fi
fi

APP_URL="http://${HOST}:${PORT}"

open_browser() {
  local url="$1"
  if [ "$OPEN_BROWSER" != "1" ]; then
    return 0
  fi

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
  stop_existing_on_port "$PORT" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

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

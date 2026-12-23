#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="/Users/thaneeshprakash/.gemini/antigravity/scratch/dodge-it-web"
PORT="${PORT:-3099}"
PID_FILE="$PROJECT_DIR/data/server.pid"
LOG_FILE="$PROJECT_DIR/data/server.log"

find_pids() {
  local pids=""
  if [[ -f "$PID_FILE" ]]; then
    local saved
    saved="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -n "$saved" ]] && kill -0 "$saved" 2>/dev/null; then
      pids="$saved"
    fi
  fi
  local port_pids
  port_pids="$(lsof -ti :"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$port_pids" ]]; then
    pids="$(printf "%s\n%s\n" "$pids" "$port_pids" | awk 'NF && !seen[$0]++')"
  fi
  echo "$pids"
}

cmd_stop() {
  local pids
  pids="$(find_pids)"
  if [[ -z "$pids" ]]; then
    rm -f "$PID_FILE"
    echo "DODGE IT server is not running on port $PORT."
    return 0
  fi

  for pid in $pids; do
    kill -TERM "$pid" 2>/dev/null || true
  done

  # Wait up to 3s for graceful shutdown (flushes JSON store)
  for _ in {1..15}; do
    local alive=""
    for pid in $pids; do
      if kill -0 "$pid" 2>/dev/null; then
        alive="$alive $pid"
      fi
    done
    if [[ -z "$alive" ]]; then
      break
    fi
    sleep 0.2
  done

  for pid in $pids; do
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL "$pid" 2>/dev/null || true
    fi
  done

  rm -f "$PID_FILE"
  echo "Stopped DODGE IT server (port $PORT)."
}

cmd_start() {
  local pids
  pids="$(find_pids)"
  if [[ -n "$pids" ]]; then
    echo "DODGE IT server is already running on http://localhost:$PORT (PID: $(echo "$pids" | tr '\n' ' '))"
    return 0
  fi

  mkdir -p "$PROJECT_DIR/data"
  cd "$PROJECT_DIR"
  nohup env PORT="$PORT" node "$PROJECT_DIR/dist/server/index.cjs" >"$LOG_FILE" 2>&1 &
  local new_pid=$!
  echo "$new_pid" >"$PID_FILE"
  sleep 0.5
  if kill -0 "$new_pid" 2>/dev/null; then
    echo "DODGE IT server started on http://localhost:$PORT (PID: $new_pid)"
  else
    echo "Failed to start DODGE IT server. Check $LOG_FILE"
    return 1
  fi
}

cmd_status() {
  local pids
  pids="$(find_pids)"
  if [[ -n "$pids" ]]; then
    echo "DODGE IT server is RUNNING on http://localhost:$PORT (PID: $(echo "$pids" | tr '\n' ' '))"
  else
    echo "DODGE IT server is STOPPED (port $PORT)."
  fi
}

usage() {
  cat <<EOF
Usage:
  dodge server stop      Stop the DODGE IT standalone server
  dodge server start     Start the DODGE IT standalone server (port $PORT)
  dodge server restart   Restart the DODGE IT standalone server
  dodge server status    Show server status
EOF
}

if [[ "${1:-}" == "server" ]]; then
  case "${2:-}" in
    stop) cmd_stop ;;
    start) cmd_start ;;
    restart) cmd_stop && cmd_start ;;
    status) cmd_status ;;
    *) usage; exit 1 ;;
  esac
else
  usage
  exit 1
fi

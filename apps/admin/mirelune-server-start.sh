#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$SCRIPT_DIR/logs"
mkdir -p "$LOG_DIR"
TIMESTAMP="$(date +"%Y%m%d-%H%M%S")"
LOG_FILE="$LOG_DIR/mirelune-server-$TIMESTAMP.log"
LATEST_LOG="$LOG_DIR/latest.log"

REBUILD=0
NO_BUILD=0
ACTION="up"

for arg in "$@"; do
  case "$arg" in
    --rebuild) REBUILD=1 ;;
    --no-build) NO_BUILD=1 ;;
    --down) ACTION="down" ;;
    --status) ACTION="status" ;;
    --logs) ACTION="logs" ;;
    --no-pause) ;;
    *) echo "[WARN] Unknown option: $arg" ;;
  esac
done

if [[ -t 1 ]]; then
  C_RESET=$'\033[0m'
  C_DIM=$'\033[90m'
  C_INFO=$'\033[36m'
  C_STEP=$'\033[1;34m'
  C_KIRI=$'\033[35m'
  C_DRIVE=$'\033[94m'
  C_FIX=$'\033[33m'
  C_RETRY=$'\033[93m'
  C_HEALTH=$'\033[96m'
  C_OK=$'\033[32m'
  C_WARN=$'\033[33m'
  C_ERROR=$'\033[31m'
else
  C_RESET="" C_DIM="" C_INFO="" C_STEP="" C_KIRI="" C_DRIVE=""
  C_FIX="" C_RETRY="" C_HEALTH="" C_OK="" C_WARN="" C_ERROR=""
fi

log() {
  local tag="${1^^}"
  shift
  local msg="$*"
  local now
  now="$(date +"%Y-%m-%d %H:%M:%S")"
  local padded
  printf -v padded "[%s]" "$tag"
  padded="$(printf "%-9s" "$padded")"

  local color="$C_INFO"
  case "$tag" in
    STEP) color="$C_STEP" ;;
    KIRI) color="$C_KIRI" ;;
    DRIVE) color="$C_DRIVE" ;;
    FIX) color="$C_FIX" ;;
    RETRY) color="$C_RETRY" ;;
    HEALTH) color="$C_HEALTH" ;;
    OK) color="$C_OK" ;;
    WARN) color="$C_WARN" ;;
    ERROR) color="$C_ERROR" ;;
  esac

  printf "%s%s%s %s%s%s %s\n" "$C_DIM" "$now" "$C_RESET" "$color" "$padded" "$C_RESET" "$msg"
  printf "%s %s %s\n" "$now" "$padded" "$msg" >> "$LOG_FILE"
}

cleanup() {
  local exit_code=$?
  cp "$LOG_FILE" "$LATEST_LOG" 2>/dev/null || true
  if [[ $exit_code -ne 0 ]]; then
    log ERROR "Launcher exited with code $exit_code. Log saved at: $LOG_FILE"
  fi
}
trap cleanup EXIT
trap 'log ERROR "Unexpected error at line $LINENO (command: $BASH_COMMAND)"' ERR

retry_with_fix() {
  local label="$1"
  local max_attempts="$2"
  local fix_fn="$3"
  shift 3
  local attempt=1
  while true; do
    if "$@"; then
      return 0
    fi
    if (( attempt >= max_attempts )); then
      log ERROR "$label failed after $max_attempts attempts."
      return 1
    fi
    log RETRY "$label attempt $attempt/$max_attempts failed."
    if [[ -n "$fix_fn" ]]; then
      "$fix_fn" "$attempt" || true
    fi
    local wait_sec=$(( attempt * 3 ))
    log INFO "Retrying in ${wait_sec}s..."
    sleep "$wait_sec"
    attempt=$(( attempt + 1 ))
  done
}

ensure_env() {
  if [[ ! -f "$SCRIPT_DIR/.env" ]]; then
    if [[ -f "$SCRIPT_DIR/.env.example" ]]; then
      cp "$SCRIPT_DIR/.env.example" "$SCRIPT_DIR/.env"
      log FIX "Created missing .env from .env.example"
    else
      log ERROR "Missing .env and .env.example in $SCRIPT_DIR"
      return 1
    fi
  fi
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
  export COMPOSE_CONVERT_WINDOWS_PATHS=1
  export COMPOSE_BAKE=false
  export KIRI_NATIVE_BUILD="${KIRI_NATIVE_BUILD:-1}"
  export ADMIN_PORT="${ADMIN_PORT:-38466}"
  export FASTAPI_PORT="${FASTAPI_PORT:-38468}"
  export POSTGRES_PORT="${POSTGRES_PORT:-5067}"
  export REDIS_PORT="${REDIS_PORT:-6367}"
}

ensure_kiri() {
  if ! command -v kiri >/dev/null 2>&1 && [[ -d "${HOME:-}/.local/bin" ]]; then
    export PATH="${HOME}/.local/bin:$PATH"
  fi
  if ! command -v kiri >/dev/null 2>&1; then
    log ERROR "kiri CLI not found in PATH. Install Kiri from https://docs.runkiri.com/"
    return 1
  fi
  if ! command -v docker >/dev/null 2>&1; then
    log ERROR "docker CLI not found in PATH."
    return 1
  fi

  log KIRI "Checking Kiri engine status..."
  if ! kiri engine status --json >/dev/null 2>&1; then
    log FIX "Kiri engine not ready. Starting Kiri..."
    kiri start >/dev/null 2>&1 || kiri engine start >/dev/null 2>&1 || true
    local i
    for i in $(seq 1 15); do
      if kiri engine status --json >/dev/null 2>&1; then
        log OK "Kiri engine ready on check $i"
        break
      fi
      sleep 2
    done
  fi

  local ctx
  ctx="$(docker context show 2>/dev/null || true)"
  if [[ "$ctx" != "kiri" ]]; then
    log FIX "Docker context is '$ctx'. Switching to 'kiri'..."
    kiri setup --use >/dev/null 2>&1 || docker context use kiri >/dev/null 2>&1
    log OK "Docker context set to 'kiri'"
  fi
}

discover_and_generate_drives() {
  log DRIVE "Discovering all physically attached drives..."
  local override_file="$SCRIPT_DIR/compose.override.yaml"
  local -a mounts=()
  local uname_s
  uname_s="$(uname -s)"

  if [[ "$uname_s" == MINGW* || "$uname_s" == MSYS* || "$uname_s" == CYGWIN* ]] || grep -qi microsoft /proc/version 2>/dev/null; then
    if command -v powershell.exe >/dev/null 2>&1; then
      local ps_drives
      ps_drives="$(powershell.exe -NoProfile -Command "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2 OR DriveType=3' | Sort-Object DeviceID | ForEach-Object { \$d = \$_.DeviceID.TrimEnd(':'); try { if ([System.IO.DriveInfo]::new(\$d).IsReady) { \$d } } catch {} }" | tr -d '\r')"
      local distro="Ubuntu"
      local setup_json=""
      if command -v wslpath >/dev/null 2>&1 && [[ -n "${LOCALAPPDATA:-}" ]]; then
        setup_json="$(wslpath "${LOCALAPPDATA}")/Kiri/setup.json"
      fi
      if [[ -n "$setup_json" && -f "$setup_json" ]]; then
        distro="$(grep -o '"distro"[[:space:]]*:[[:space:]]*"[^"]*"' "$setup_json" | head -n1 | sed 's/.*"distro"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/' || echo "Ubuntu")"
      fi

      while IFS= read -r letter; do
        [[ -z "$letter" ]] && continue
        local upper="${letter^^}"
        local lower="${letter,,}"
        log DRIVE "Detected Windows drive ${upper}:\\ -> /drives/${lower}"
        if command -v wsl.exe >/dev/null 2>&1; then
          if ! wsl.exe -d "$distro" -u root -- sh -c "mountpoint -q /mnt/$lower && ls /mnt/$lower >/dev/null 2>&1" 2>/dev/null; then
            log FIX "Mounting ${upper}: into WSL2 ($distro) at /mnt/$lower..."
            wsl.exe -d "$distro" -u root -- sh -c "umount -l /mnt/$lower 2>/dev/null || true; mkdir -p /mnt/$lower && mount -t drvfs ${upper}: /mnt/$lower -o uid=1000,gid=1000" 2>/dev/null || true
          fi
        fi
        mounts+=("${upper}:/:/drives/${lower}:rw")
      done <<< "$ps_drives"
    fi
  elif [[ "$uname_s" == "Darwin" ]]; then
    if [[ -d /Volumes ]]; then
      for vol in /Volumes/*; do
        [[ -d "$vol" ]] || continue
        local base
        base="$(basename "$vol" | tr '[:upper:] ' '[:lower:]_' | tr -cd 'a-z0-9_-')"
        mounts+=("${vol}:/drives/${base}:rw")
        log DRIVE "Detected macOS volume $vol -> /drives/$base"
      done
    fi
    if [[ -d "$HOME" ]]; then
      mounts+=("${HOME}:/drives/home:rw")
      log DRIVE "Detected home directory $HOME -> /drives/home"
    fi
  else
    # Native Linux: map physical block mounts and root media directories
    while IFS= read -r target; do
      [[ -z "$target" ]] && continue
      local key
      if [[ "$target" == "/" ]]; then
        key="root"
      else
        key="$(basename "$target" | tr '[:upper:] ' '[:lower:]_' | tr -cd 'a-z0-9_-')"
      fi
      mounts+=("${target}:/drives/${key}:rw")
      log DRIVE "Detected Linux mount $target -> /drives/$key"
    done < <(findmnt -rn -o TARGET -t ext4,xfs,btrfs,ntfs,ntfs3,exfat,vfat,fuseblk 2>/dev/null | sort -u || true)
    if [[ ${#mounts[@]} -eq 0 ]]; then
      mounts+=("/:/drives/root:rw")
    fi
  fi

  if [[ ${#mounts[@]} -eq 0 ]]; then
    log ERROR "No physical drives could be discovered to mount."
    return 1
  fi

  {
    printf "# Auto-generated by mirelune-server-start.sh on %s\n" "$(date -Iseconds)"
    printf "services:\n"
    printf "  api:\n"
    printf "    volumes:\n"
    for m in "${mounts[@]}"; do
      printf "      - '%s'\n" "$m"
    done
    printf "  worker:\n"
    printf "    volumes:\n"
    for m in "${mounts[@]}"; do
      printf "      - '%s'\n" "$m"
    done
  } > "$override_file"
  log OK "Wrote compose.override.yaml with ${#mounts[@]} drive mount(s)"
}

build_images() {
  if (( NO_BUILD == 1 )) && kiri image inspect mirelune-admin-backend:local >/dev/null 2>&1 && kiri image inspect mirelune-admin-web:local >/dev/null 2>&1; then
    log INFO "Using existing local Mirelune images (--no-build)"
    return 0
  fi

  local builder_mode="forge"
  [[ "${KIRI_NATIVE_BUILD:-1}" == "0" ]] && builder_mode="buildkit"

  local -a extra_flags=()
  (( REBUILD == 1 )) && extra_flags+=(--no-cache)

  local repo_root
  repo_root="$(cd "$SCRIPT_DIR/../.." && pwd)"

  log STEP "Building mirelune-admin-backend:local with Kiri ($builder_mode)..."
  kiri build --builder "$builder_mode" "${extra_flags[@]}" -t mirelune-admin-backend:local "$SCRIPT_DIR/backend" 2>&1 | tee -a "$LOG_FILE"

  log STEP "Building mirelune-admin-web:local with Kiri ($builder_mode)..."
  kiri build --builder "$builder_mode" "${extra_flags[@]}" -t mirelune-admin-web:local -f "$SCRIPT_DIR/Dockerfile" "$repo_root" 2>&1 | tee -a "$LOG_FILE"
}

compose_up_cmd() {
  build_images
  docker --context kiri compose -f "$SCRIPT_DIR/compose.yaml" -f "$SCRIPT_DIR/compose.override.yaml" up -d --no-build --remove-orphans 2>&1 | tee -a "$LOG_FILE"
}

auto_fix_compose() {
  local attempt="$1"
  log FIX "Running automatic Compose recovery (attempt $attempt)..."
  docker --context kiri compose -f "$SCRIPT_DIR/compose.yaml" logs --tail=30 2>&1 | tee -a "$LOG_FILE" || true
  docker --context kiri compose -f "$SCRIPT_DIR/compose.yaml" down --remove-orphans >/dev/null 2>&1 || true
  ensure_kiri
}

wait_for_health() {
  log HEALTH "Verifying health of internal Postgres/Redis/Dramatiq and exposed FastAPI ($FASTAPI_PORT) + Admin ($ADMIN_PORT)..."
  local deadline=$(( SECONDS + 180 ))
  while (( SECONDS < deadline )); do
    if curl --noproxy "*" -fsS "http://127.0.0.1:${FASTAPI_PORT}/health" >/dev/null 2>&1 \
      && curl --noproxy "*" -fsS "http://127.0.0.1:${ADMIN_PORT}/api/health" >/dev/null 2>&1; then
      log OK "FastAPI (:${FASTAPI_PORT}) and Admin (:${ADMIN_PORT}) are healthy!"
      return 0
    fi
    sleep 3
  done
  log ERROR "Timed out waiting for services to report healthy."
  docker --context kiri compose -f "$SCRIPT_DIR/compose.yaml" ps 2>&1 | tee -a "$LOG_FILE" || true
  return 1
}

cd "$SCRIPT_DIR"
log STEP "=== Mirelune Admin Kiri Server Launcher ==="
log INFO "Log file: $LOG_FILE"

ensure_env
ensure_kiri

case "$ACTION" in
  down)
    log STEP "Stopping Mirelune Admin stack..."
    docker --context kiri compose -f compose.yaml down --remove-orphans 2>&1 | tee -a "$LOG_FILE"
    log OK "Stack stopped."
    exit 0
    ;;
  status)
    docker --context kiri compose -f compose.yaml ps 2>&1 | tee -a "$LOG_FILE"
    exit 0
    ;;
  logs)
    docker --context kiri compose -f compose.yaml logs -f --tail=100
    exit 0
    ;;
esac

retry_with_fix "Drive discovery" 2 "" discover_and_generate_drives
retry_with_fix "Kiri Compose up" 3 auto_fix_compose compose_up_cmd
wait_for_health

if command -v bun >/dev/null 2>&1 && [[ -d "$SCRIPT_DIR/../../packages/db" ]]; then
  log STEP "Syncing Prisma Better Auth schema to PostgreSQL (127.0.0.1:${POSTGRES_PORT})..."
  if bun run --cwd "$SCRIPT_DIR/../../packages/db" db:push >>"$LOG_FILE" 2>&1; then
    log OK "Prisma schema synchronized with PostgreSQL"
  else
    log WARN "Prisma db:push exited non-zero; inspect $LOG_FILE"
  fi
fi

log OK "========================================================"
log OK "Mirelune Admin Server is LIVE on Kiri!"
log OK "  Admin Web UI : http://localhost:${ADMIN_PORT}"
log OK "  FastAPI Docs : http://localhost:${FASTAPI_PORT}/docs"
log OK "  Postgres (lo): 127.0.0.1:${POSTGRES_PORT} (loopback-only for @workspace/db)"
log OK "  Internal Net : redis:${REDIS_PORT}, worker (isolated)"
log OK "========================================================"

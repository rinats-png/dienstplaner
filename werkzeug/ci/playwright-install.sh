#!/usr/bin/env bash
# Hardened Playwright Chromium + APT system-dependency installer for CI runners.
# - Sets non-interactive APT timeouts/retries/IPv4 and keeps downloaded .deb files.
# - Restores/syncs a user-owned .deb cache dir so subsequent runs avoid re-downloading.
# - Probes azure.archive.ubuntu.com speed and switches to archive.ubuntu.com
#   (and de.archive.ubuntu.com on retry) if the primary mirror stalls or is slow.
# - Never wraps npx in a non-root timeout (which can orphan root apt-get holding
#   /var/lib/dpkg/lock-frontend). On retry, waits for the dpkg lock and repairs state.
set -euo pipefail

PW_CACHE_HIT="${PW_CACHE_HIT:-false}"
APT_CACHE_DIR="${APT_CACHE_DIR:-$HOME/.cache/centric-apt-archives}"
APT_ARCHIVES="/var/cache/apt/archives"
APT_CONF="/etc/apt/apt.conf.d/99-centric-ci-resilience"
PROBE_SPEED_LIMIT="${PROBE_SPEED_LIMIT:-200000}"   # bytes/s (~200 kB/s => 22 MB < 2 min)
PROBE_SPEED_TIME="${PROBE_SPEED_TIME:-4}"          # seconds below limit before failing
PROBE_MAX_TIME="${PROBE_MAX_TIME:-8}"              # hard cap for mirror probe
PROBE_RANGE="${PROBE_RANGE:-0-524287}"             # 512 KiB probe payload
MIRRORS=("azure.archive.ubuntu.com" "archive.ubuntu.com" "de.archive.ubuntu.com")
CURRENT_MIRROR="azure.archive.ubuntu.com"

write_apt_conf() {
  sudo tee "$APT_CONF" >/dev/null <<'EOF'
Acquire::http::Timeout "20";
Acquire::https::Timeout "20";
Acquire::Retries "3";
Acquire::ForceIPv4 "true";
APT::Keep-Downloaded-Packages "true";
Binary::apt::APT::Keep-Downloaded-Packages "true";
EOF
}

restore_apt_cache() {
  [ -d "$APT_CACHE_DIR" ] || return 0
  sudo mkdir -p "$APT_ARCHIVES"
  while IFS= read -r -d '' deb; do
    sudo cp -n -- "$deb" "$APT_ARCHIVES/" || true
  done < <(find "$APT_CACHE_DIR" -maxdepth 1 -type f -name '*.deb' -print0)
}

save_apt_cache() {
  [ -d "$APT_ARCHIVES" ] || return 0
  mkdir -p "$APT_CACHE_DIR"
  while IFS= read -r -d '' deb; do
    cp -n -- "$deb" "$APT_CACHE_DIR/" 2>/dev/null || {
      sudo cp -n -- "$deb" "$APT_CACHE_DIR/" || true
      sudo chown "$(id -u):$(id -g)" "$APT_CACHE_DIR/$(basename "$deb")" || true
    }
  done < <(find "$APT_ARCHIVES" -maxdepth 1 -type f -name '*.deb' -print0)
}

list_apt_sources() {
  for f in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do
    [ -f "$f" ] && [ ! -L "$f" ] && printf '%s\n' "$f"
  done
}

uses_mirror() {
  local host="$1"
  local f
  while IFS= read -r f; do
    if grep -qF "//${host}/" "$f"; then
      return 0
    fi
  done < <(list_apt_sources)
  return 1
}

switch_mirror() {
  local from="$1"
  local to="$2"
  local f changed=0
  [ "$from" = "$to" ] && return 0
  while IFS= read -r f; do
    if grep -qF "//${from}/" "$f"; then
      sudo sed -i "s|//${from}/|//${to}/|g" "$f"
      changed=1
    fi
  done < <(list_apt_sources)
  if [ "$changed" -eq 1 ]; then
    CURRENT_MIRROR="$to"
    echo "::notice::APT mirror switched: ${from} -> ${to}"
  fi
}

probe_mirror() {
  local host="$1"
  curl -fsSL --ipv4 \
    --range "$PROBE_RANGE" \
    --max-time "$PROBE_MAX_TIME" \
    --speed-limit "$PROBE_SPEED_LIMIT" \
    --speed-time "$PROBE_SPEED_TIME" \
    -o /dev/null \
    "http://${host}/ubuntu/ls-lR.gz"
}

select_fast_mirror() {
  uses_mirror "azure.archive.ubuntu.com" || return 0
  if probe_mirror "azure.archive.ubuntu.com"; then
    return 0
  fi
  echo "::warning::APT mirror azure.archive.ubuntu.com failed speed probe (<${PROBE_SPEED_LIMIT} B/s or unreachable) — checking fallbacks"
  local cand
  for cand in "archive.ubuntu.com" "de.archive.ubuntu.com"; do
    if probe_mirror "$cand"; then
      switch_mirror "azure.archive.ubuntu.com" "$cand"
      return 0
    fi
  done
  echo "::warning::No faster fallback mirror responded to probe; switching to archive.ubuntu.com as default fallback"
  switch_mirror "azure.archive.ubuntu.com" "archive.ubuntu.com"
}

next_mirror() {
  local i next_idx
  for i in "${!MIRRORS[@]}"; do
    if [ "${MIRRORS[$i]}" = "$CURRENT_MIRROR" ]; then
      next_idx=$((i + 1))
      if [ "$next_idx" -lt "${#MIRRORS[@]}" ]; then
        printf '%s\n' "${MIRRORS[$next_idx]}"
        return 0
      fi
    fi
  done
  return 1
}

wait_dpkg_lock() {
  local _
  for _ in $(seq 1 12); do
    sudo fuser /var/lib/dpkg/lock-frontend >/dev/null 2>&1 || break
    sleep 5
  done
}

repair_dpkg_state() {
  wait_dpkg_lock
  sudo env DEBIAN_FRONTEND=noninteractive timeout -k 10 60 dpkg --configure -a || true
  sudo env DEBIAN_FRONTEND=noninteractive timeout -k 10 90 apt-get -f install -y || true
}

install_pw() {
  if [ "$PW_CACHE_HIT" = "true" ]; then
    npx --no-install playwright install-deps chromium
  else
    npx --no-install playwright install --with-deps chromium
  fi
}

main() {
  export DEBIAN_FRONTEND=noninteractive
  write_apt_conf
  restore_apt_cache
  select_fast_mirror

  if install_pw; then
    save_apt_cache
    return 0
  fi

  echo "::warning::Playwright/apt-get attempt 1 failed — repairing dpkg/apt state, switching mirror if possible, and retrying once"
  repair_dpkg_state
  local fallback
  if fallback="$(next_mirror)"; then
    switch_mirror "$CURRENT_MIRROR" "$fallback"
  fi
  sleep 5
  install_pw
  save_apt_cache
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi

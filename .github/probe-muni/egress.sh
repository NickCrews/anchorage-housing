#!/usr/bin/env bash
# Fetches CityView through one route (direct, or a SOCKS proxy URL) with curl,
# and reports each response's status and whether Cloudflare challenged it.
# Usage: egress.sh <name> [<proxy url>]
set -uo pipefail
name=$1 proxy=${2:-}
args=(-s --max-time 60)
[ -n "$proxy" ] && args+=(--proxy "$proxy")
jar=$(mktemp)
trace=$(curl "${args[@]}" https://www.cloudflare.com/cdn-cgi/trace | grep -E '^(ip|colo|warp)=' | tr '\n' ' ')
echo "ROUTE $name $trace"
base=https://www.muni.org/CityViewPortal/License
probe() {
  local label=$1; shift
  local out
  out=$(curl "${args[@]}" -b "$jar" -c "$jar" -o /dev/null -D - "$@" | tr -d '\r')
  local status=$(echo "$out" | awk 'toupper($1) ~ /^HTTP/ {s=$2} END {print s}')
  local mitigated=$(echo "$out" | awk -F': ' 'tolower($1)=="cf-mitigated" {print $2}')
  local ray=$(echo "$out" | awk -F': ' 'tolower($1)=="cf-ray" {print $2}')
  echo "RESULT curl $name $label $status ${mitigated:-no-challenge} cf-ray=$ray"
}
probe locator "$base/Locator"
probe results -H 'X-Requested-With: XMLHttpRequest' "$base/LocatorResults?searchValue=*&jurisdictionFilter=&licenseType=&pageNumber=0"
probe status-13923 "$base/Status?licenseId=13923&category=B"
probe status-16427 "$base/Status?licenseId=16427&category=B"
rm -f "$jar"

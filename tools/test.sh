#!/bin/bash
# Test harness for luci-app-airoha-manager.
#
#   bash tools/test.sh
#
# Covers the merged package as it will be built:
#
#   layout   file modes, the Makefile's include-time blocks, no dead install
#   backend  shell syntax, the inlined hardware helpers, every advertised method
#   views    syntax, no hardcoded Chinese, one rpcd object
#   menu     menu.d/acl.d parse, every view path exists, every granted method
#            is one the backend actually declares
#   i18n     .pot/.po/source agree, every msgid is translated, po2lmo compiles
#   artifact the .apk the SDK produced, when there is one
#
# The three defects the merge had to fix and that must not come back:
#   F1  the dead Package/.../install block and the 664 file modes
#   F2  the fatal "." of a nonexistent airoha-common.sh, and the three helpers
#       that used to come from it
#   F3  conffiles/postinst/prerm defined after "include luci.mk"
set -uo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$SRC/root/usr/libexec/rpcd/luci.airoha_manager"
MAKEFILE="$SRC/Makefile"
VIEWS="$SRC/htdocs/luci-static/resources/view/airoha_manager"
SDK="${SDK:-/home/arthur/owrt/openwrt-sdk-airoha-an7581_gcc-14.4.0_musl.Linux-x86_64}"
WORK="$(mktemp -d /tmp/airoha-mgr-test.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT

pass=0; fail=0; skip=0
ok()   { printf '  \033[32mPASS\033[0m  %s\n' "$1"; pass=$((pass+1)); }
bad()  { printf '  \033[31mFAIL\033[0m  %s\n' "$1"; [ $# -gt 1 ] && printf '        %s\n' "$2"; fail=$((fail+1)); }
skip_() { printf '  \033[33mSKIP\033[0m  %s\n' "$1"; skip=$((skip+1)); }
chk()  { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "expected [$2] got [$3]"; fi; }
head_() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

is_json() { python3 -c 'import json,sys
try:
    json.loads(sys.stdin.read())
except Exception:
    sys.exit(1)' 2>/dev/null; }

jq_() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)" 2>/dev/null; }

# --------------------------------------------------------------------------
head_ "Layout: file modes"

for f in root/etc/init.d/fan \
         root/etc/init.d/ledcontrol \
         root/etc/init.d/npu-jitter \
         root/etc/init.d/airoha-manager-offload \
         root/etc/hotplug.d/iface/99-airoha-manager-offload \
         root/usr/libexec/npu-jitter-daemon \
         root/usr/libexec/rpcd/luci.airoha_manager \
         root/etc/uci-defaults/30-luci-app-airoha-manager; do
	chk "$f is 755" "755" "$(stat -c '%a' "$SRC/$f" 2>/dev/null)"
done

for f in LICENSE Makefile \
         root/etc/config/fan \
         root/etc/config/ledcontrol \
         root/etc/config/npu-monitor \
         root/lib/upgrade/keep.d/luci-app-airoha-manager \
         root/usr/share/luci/menu.d/luci-app-airoha-manager.json \
         root/usr/share/rpcd/acl.d/luci-app-airoha-manager.json \
         htdocs/luci-static/resources/view/airoha_manager/npu.js \
         htdocs/luci-static/resources/view/airoha_manager/flowsense.js \
         htdocs/luci-static/resources/view/airoha_manager/fan_status.js \
         htdocs/luci-static/resources/view/airoha_manager/fan_settings.js \
         htdocs/luci-static/resources/airoha_manager/ui.js \
         htdocs/luci-static/resources/view/airoha_manager/led_control.js \
         po/templates/luci-app-airoha-manager.pot \
         po/zh_Hans/luci-app-airoha-manager.po \
         tools/check-i18n.js; do
	chk "$f is 644" "644" "$(stat -c '%a' "$SRC/$f" 2>/dev/null)"
done

# The token file must never reach the repository.
if [ -f "$SRC/CLAUDE.MD" ] && ! grep -qx 'CLAUDE.MD' "$SRC/.gitignore" 2>/dev/null; then
	bad "CLAUDE.MD is gitignored"
else
	ok "CLAUDE.MD is gitignored"
fi

# --------------------------------------------------------------------------
head_ "Makefile: include-time blocks"

if grep -q 'Package/\$(LUCI_NAME)/install' "$MAKEFILE"; then
	bad "no Package/\$(LUCI_NAME)/install block in Makefile"
else
	ok "no Package/\$(LUCI_NAME)/install block in Makefile"
fi

inc=$(grep -n '^include \$(TOPDIR)/feeds/luci/luci.mk' "$MAKEFILE" | cut -d: -f1)
chk "exactly one include of luci.mk" "1" "$(grep -c '^include \$(TOPDIR)/feeds/luci/luci.mk' "$MAKEFILE")"
chk "luci.mk is the last include" "1" "$(grep -n '^include ' "$MAKEFILE" | tail -1 | cut -d: -f1 | grep -qx "$inc" && echo 1 || echo 0)"

for blk in conffiles postinst prerm postrm; do
	ln=$(grep -n "^define Package/\$(LUCI_NAME)/$blk\$" "$MAKEFILE" | cut -d: -f1)
	if [ -z "$ln" ]; then
		bad "Package/\$(LUCI_NAME)/$blk is defined"
	elif [ "$ln" -lt "$inc" ]; then
		ok "Package/\$(LUCI_NAME)/$blk (line $ln) precedes include (line $inc)"
	else
		bad "Package/\$(LUCI_NAME)/$blk precedes include" "block at $ln, include at $inc"
	fi
done

for key in 'LUCI_NAME:=luci-app-airoha-manager' 'PKG_VERSION:=1.1.7' 'PKG_LICENSE:=GPL-3.0-only' \
           'PKG_LICENSE_FILES:=LICENSE'; do
	if grep -qxF "$key" "$MAKEFILE"; then ok "Makefile declares $key"
	else bad "Makefile declares $key"; fi
done

# Versioning uses bare semantic versions (1.0.3, 1.0.4, ... 1.0.9, 1.1.0).
# luci.mk defaults PKG_RELEASE to 1 and appends -r<release> whenever it is
# non-empty, so PKG_RELEASE has to be explicitly defined as empty.
ver=$(sed -n 's/^PKG_VERSION:=\(.*\)$/\1/p' "$MAKEFILE")
case "$ver" in
[0-9]*.[0-9]*.[0-9]*)
	case "$ver" in
	*-r*) bad "PKG_VERSION has no -rN suffix" "got '$ver'" ;;
	*)    ok "Makefile declares bare PKG_VERSION:=$ver" ;;
	esac ;;
*) bad "PKG_VERSION is a bare x.y.z version" "got '$ver'" ;;
esac
if grep -q '^PKG_RELEASE:=' "$MAKEFILE"; then
	rel=$(sed -n 's/^PKG_RELEASE:=\(.*\)$/\1/p' "$MAKEFILE" | head -1)
	if [ -z "$rel" ]; then
		ok "Makefile defines PKG_RELEASE empty (no -rN suffix)"
	else
		bad "Makefile defines PKG_RELEASE empty" "got '$rel'"
	fi
else
	bad "Makefile defines PKG_RELEASE empty" "missing PKG_RELEASE:= (luci.mk defaults to 1)"
fi

# --------------------------------------------------------------------------
head_ "Backend: structure and syntax"

if grep -n '^\s*\.\s*/usr/libexec/rpcd/airoha-common\.sh' "$BACKEND"; then
	bad "backend does not source airoha-common.sh"
else
	ok "backend does not source airoha-common.sh"
fi

chk "backend sources exactly one file (/lib/functions.sh)" "1" "$(grep -c '^\s*\. ' "$BACKEND")"

for fn in _devmem_read _run_with_deadline _run_hardware_with_deadline; do
	if grep -q "^$fn()" "$BACKEND"; then ok "$fn is defined in the backend"
	else bad "$fn is defined in the backend"; fi
done

# Every helper the three originals sourced from airoha-common.sh must now be
# inlined, or the pages go blank again. The header comment explains that
# history and is allowed to name the file; no executable line may.
refs=$(grep -v '^[[:space:]]*#' "$BACKEND" | grep -c 'airoha-common')
chk "no executable reference to airoha-common.sh" "0" "$refs"

for f in "$BACKEND" \
         "$SRC/root/etc/init.d/fan" \
         "$SRC/root/etc/init.d/ledcontrol" \
         "$SRC/root/etc/init.d/npu-jitter" \
         "$SRC/root/etc/init.d/airoha-manager-offload" \
         "$SRC/root/etc/hotplug.d/iface/99-airoha-manager-offload" \
         "$SRC/root/usr/libexec/npu-jitter-daemon" \
         "$SRC/root/etc/uci-defaults/30-luci-app-airoha-manager"; do
	if dash -n "$f" 2>/dev/null; then ok "dash -n $(basename "$f")"; else bad "dash -n $(basename "$f")"; fi
	if busybox ash -n "$f" 2>/dev/null; then ok "ash -n $(basename "$f")"; else bad "ash -n $(basename "$f")"; fi
done

# --------------------------------------------------------------------------
# Helper unit tests. The helper block is extracted from the real backend so the
# tests exercise the shipped code rather than a copy of it.
head_ "Backend: helper behaviour"

sed -n '/^# --- Hardware access helpers/,/^# Copy debugfs counters/p' "$BACKEND" | sed '$d' > "$WORK/helpers.sh"
if [ -s "$WORK/helpers.sh" ]; then
	ok "extracted helper block ($(wc -l < "$WORK/helpers.sh") lines)"
else
	bad "extracted helper block"
fi

# Two PATHs. bin-full is prepended to the real PATH, so everything works and
# timeout(1) is found. bin-notimeout replaces PATH entirely and holds only the
# handful of utilities the helpers need, so timeout(1) is genuinely absent and
# the watchdog branch is the one that runs.
mkdir -p "$WORK/bin-full" "$WORK/bin-notimeout"
printf '#!/bin/sh\necho 0x1FA202B4\n' > "$WORK/bin-full/devmem"
chmod 755 "$WORK/bin-full/devmem"
cp "$WORK/bin-full/devmem" "$WORK/bin-notimeout/devmem"
for b in sleep cat rm true; do
	ln -sf "$(command -v $b)" "$WORK/bin-notimeout/$b" || bad "no $b on host"
done

# busybox is a single binary; "$sh -c" cannot express "busybox ash", so wrap it.
printf '#!/bin/sh\nexec busybox ash "$@"\n' > "$WORK/ash"
chmod 755 "$WORK/ash"
PATH_FULL="$WORK/bin-full:$PATH"
PATH_NOTIMEOUT="$WORK/bin-notimeout"

run_suite() { # run_suite <shell> <path> <label>
	local sh="$1" path="$2" label="$3" out st ref
	printf '  -- %s --\n' "$label"
	rm -f /tmp/luci-airoha-manager.*.out

	# _devmem_read must return exactly what a direct devmem call returns, width
	# argument and all. Under busybox ash devmem is an applet, so it shadows the
	# PATH stub and both sides fail the same way; that is still the contract
	# under test.
	ref=$("$sh" -c "PATH=$path; devmem 0x1fa202b4 32 2>/dev/null")
	out=$("$sh" -c "PATH=$path; . $WORK/helpers.sh; _devmem_read 0x1fa202b4")
	chk "$label _devmem_read mirrors a direct devmem call" "$ref" "$out"

	# Unavailable: silent failure, so callers can test with [ -n "$value" ].
	"$sh" -c "PATH=/nonexistent; . $WORK/helpers.sh; _devmem_read 0x1fa202b4" >"$WORK/o" 2>&1
	st=$?
	if [ "$st" -ne 0 ]; then ok "$label _devmem_read unavailable -> nonzero ($st)"
	else bad "$label _devmem_read unavailable -> nonzero" "got 0"; fi
	chk "$label _devmem_read unavailable -> no output" "" "$(cat "$WORK/o")"

	# deadline: command finishes in time
	"$sh" -c "PATH=$path; . $WORK/helpers.sh; _run_with_deadline 5 tag true" >/dev/null 2>&1
	chk "$label _run_with_deadline fast -> exit 0" "0" "$?"

	# deadline: command overruns
	"$sh" -c "PATH=$path; . $WORK/helpers.sh; _run_with_deadline 1 tag sleep 30" >/dev/null 2>&1
	st=$?
	if [ "$st" -ne 0 ]; then ok "$label _run_with_deadline overrun -> nonzero ($st)"
	else bad "$label _run_with_deadline overrun -> nonzero" "got 0"; fi

	# deadline: output passes through
	out=$("$sh" -c "PATH=$path; . $WORK/helpers.sh; _run_with_deadline 5 tag echo hello")
	chk "$label _run_with_deadline passes stdout" "hello" "$out"

	# hardware deadline: function completes
	out=$("$sh" -c "PATH=$path; . $WORK/helpers.sh; f() { printf '{\"a\":1}'; }; _run_hardware_with_deadline 5 t f")
	st=$?
	chk "$label _run_hardware_with_deadline fast -> exit 0" "0" "$st"
	chk "$label _run_hardware_with_deadline fast -> stdout" '{"a":1}' "$out"

	# hardware deadline: function overruns -> no partial JSON, nonzero
	out=$("$sh" -c "PATH=$path; . $WORK/helpers.sh; f() { printf '{\"a\":'; sleep 30; printf '1}'; }; _run_hardware_with_deadline 1 t f" 2>/dev/null)
	st=$?
	if [ "$st" -ne 0 ]; then ok "$label _run_hardware_with_deadline overrun -> nonzero ($st)"
	else bad "$label _run_hardware_with_deadline overrun -> nonzero" "got 0"; fi
	chk "$label _run_hardware_with_deadline overrun -> no partial output" "" "$out"

	# hardware deadline: function fails -> nonzero, no output
	out=$("$sh" -c "PATH=$path; . $WORK/helpers.sh; f() { printf '{\"a\":1}'; return 3; }; _run_hardware_with_deadline 5 t f" 2>/dev/null)
	st=$?
	if [ "$st" -ne 0 ]; then ok "$label _run_hardware_with_deadline failure -> nonzero ($st)"
	else bad "$label _run_hardware_with_deadline failure -> nonzero" "got 0"; fi
	chk "$label _run_hardware_with_deadline failure -> no output" "" "$out"

	# no leftover temp files
	left=$(find /tmp -maxdepth 1 -name 'luci-airoha-manager.*.out' 2>/dev/null | wc -l)
	chk "$label no leftover temp files" "0" "$left"
}

run_suite dash "$PATH_FULL" "dash, timeout(1) present"
run_suite "$WORK/ash" "$PATH_FULL" "ash, timeout(1) present"
run_suite dash "$PATH_NOTIMEOUT" "dash, no timeout(1) (watchdog path)"
run_suite "$WORK/ash" "$PATH_NOTIMEOUT" "ash, no timeout(1) (watchdog path)"

# --------------------------------------------------------------------------
# End-to-end: run the actual backend. /lib/functions.sh is device-only and the
# backend references nothing from it, so it is stubbed; that one path is the
# only edit, and it is not the line under test.
head_ "Backend: end-to-end"

mkdir -p "$WORK/root/lib"
: > "$WORK/root/lib/functions.sh"
sed "s#^\. /lib/functions\.sh\$#. $WORK/root/lib/functions.sh#" "$BACKEND" > "$WORK/root/backend"
chmod 755 "$WORK/root/backend"
chk "only /lib/functions.sh was rewritten" "2" "$(diff "$BACKEND" "$WORK/root/backend" | grep -c '^[<>]')"

rm -f /tmp/luci-airoha-manager.*.json /tmp/luci-airoha-manager.*.json.lock

run_backend() { # run_backend <args...>
	PATH="$PATH_FULL" timeout 30 "$WORK/root/backend" "$@" </dev/null 2>/dev/null
}

out=$(run_backend list)
chk "list -> exit 0" "0" "$?"
if printf '%s' "$out" | is_json; then ok "list -> valid JSON"; else bad "list -> valid JSON" "$out"; fi

nmethods=$(printf '%s' "$out" | jq_ 'len(d)')
chk "list -> 32 methods" "32" "$nmethods"

# Every method the list advertises must be dispatchable and must emit JSON.
methods=$(printf '%s' "$out" | jq_ '" ".join(d)')
for m in $methods; do
	o=$(run_backend call "$m"); st=$?
	if [ "$st" -ne 0 ]; then
		bad "call $m -> exit 0" "got $st"
	elif printf '%s' "$o" | is_json; then
		ok "call $m -> valid JSON"
	else
		bad "call $m -> valid JSON" "$o"
	fi
done

# The three pages each need their own group of methods present.
for m in getOverview getPpeSummary getPpeEntries getFrameEngine getTokenInfo \
         getWifiStats getBridgeStats getConflictAlerts getEthStats getJitterResult \
         getFanStatus getFanCurve getAllCurves \
         setFanMode setManualPwm setFanPreset setCustomCurve; do
	if printf '%s' "$methods" | grep -qw "$m"; then ok "list advertises $m"
	else bad "list advertises $m"; fi
done

o=$(run_backend call noSuchMethod)
chk "call noSuchMethod -> error JSON" '{"error":"Invalid method"}' "$o"

# The decisive regression: with airoha-common.sh absent (it is, on this host),
# the backend must still register its methods. Before the fix it exited 2 here.
if [ ! -e /usr/libexec/rpcd/airoha-common.sh ]; then
	o=$(run_backend list)
	if printf '%s' "$o" | is_json; then
		ok "backend survives with airoha-common.sh absent"
	else
		bad "backend survives with airoha-common.sh absent" "$o"
	fi
fi

rm -f /tmp/luci-airoha-manager.*.json /tmp/luci-airoha-manager.*.json.lock

# --------------------------------------------------------------------------
head_ "Backend: hardware flow offload runtime and TurboACC sync"

FLOWBIN="$WORK/bin-flow"
mkdir -p "$FLOWBIN" "$WORK/etc/config"
cat > "$FLOWBIN/jsonfilter" <<'EOF'
#!/bin/sh
expr=""
while [ $# -gt 0 ]; do
	case "$1" in
		-e) expr="$2"; shift 2 ;;
		-i) shift 2 ;;
		*) shift ;;
	esac
done
exec python3 -c 'import json,sys
expr=sys.argv[1]
try:
    d=json.load(sys.stdin)
except Exception:
    sys.exit(0)
for k in expr.lstrip("@.").split("."):
    d=d.get(k) if isinstance(d,dict) else None
if d is None:
    sys.exit(0)
if isinstance(d,bool):
    print("true" if d else "false")
else:
    print(d)' "$expr"
EOF
cat > "$FLOWBIN/uci" <<'PY'
#!/usr/bin/env python3
import json, os, sys
path = os.environ["UCI_STATE"]
state = json.load(open(path))
args = sys.argv[1:]
if args and args[0] == "-q":
    args = args[1:]
if not args:
    sys.exit(1)
cmd = args[0]
def save():
    with open(path, "w") as f:
        json.dump(state, f)
if cmd == "get" and len(args) >= 2:
    parts = args[1].split(".")
    if len(parts) == 2:
        val = state.get(parts[0], {}).get(parts[1], {}).get("__type__")
    elif len(parts) >= 3:
        val = state.get(parts[0], {}).get(parts[1], {}).get(parts[2])
    else:
        val = None
    if val is None:
        sys.exit(1)
    print(val)
elif cmd == "set" and len(args) >= 2 and "=" in args[1]:
    lhs, val = args[1].split("=", 1)
    parts = lhs.split(".")
    if len(parts) == 3:
        state.setdefault(parts[0], {}).setdefault(parts[1], {})[parts[2]] = val
        save()
elif cmd == "commit":
    save()
else:
    sys.exit(1)
PY
cat > "$FLOWBIN/nft" <<'SH'
#!/bin/sh
if [ -n "${FLOW_NFT_STATE:-}" ] && [ -f "$FLOW_NFT_STATE" ]; then
	cat "$FLOW_NFT_STATE"
fi
SH
cat > "$FLOWBIN/firewall-init" <<'SH'
#!/bin/sh
sleep 0.2
if [ -n "${FLOW_NFT_AFTER:-}" ] && [ -f "$FLOW_NFT_AFTER" ]; then
	cp "$FLOW_NFT_AFTER" "$FLOW_NFT_STATE"
fi
echo "firewall $*" >> "$FLOW_LOG"
SH
cat > "$FLOWBIN/turboacc-init" <<'SH'
#!/bin/sh
echo "turboacc $*" >> "$FLOW_LOG"
SH
cat > "$FLOWBIN/offload-init" <<'SH'
#!/bin/sh
echo "offload-init $*" >> "$FLOW_LOG"
SH
chmod 755 "$FLOWBIN/jsonfilter" "$FLOWBIN/uci" "$FLOWBIN/nft" "$FLOWBIN/firewall-init" \
	"$FLOWBIN/turboacc-init" "$FLOWBIN/offload-init"

FLOW_UCI="$WORK/flow-uci.json"
FLOW_CFG="$WORK/etc/config/turboacc"
FLOW_NFT="$WORK/flow-current.nft"
FLOW_LOG="$WORK/flow-calls.log"
FLOW_ACTIVE="$WORK/flow-active.nft"
FLOW_SOFT="$WORK/flow-soft.nft"
FLOW_NONE="$WORK/flow-none.nft"
FLOW_OFFLOAD_INIT="$SRC/root/etc/init.d/airoha-manager-offload"
FLOW_HOTPLUG="$SRC/root/etc/hotplug.d/iface/99-airoha-manager-offload"

cat > "$FLOW_ACTIVE" <<'NFT'
table inet fw4 {
	flowtable ft {
		hook ingress priority filter
		devices = { "br-lan", "wan" }
		flags offload
		counter
	}
}
NFT
cat > "$FLOW_SOFT" <<'NFT'
table inet fw4 {
	flowtable ft {
		hook ingress priority filter
		devices = { "br-lan", "wan" }
		counter
	}
}
NFT
printf 'table inet fw4 {\n}\n' > "$FLOW_NONE"

flow_reset() { # flow_reset <fo> <foh> <turboacc> <fastpath> <fo_hw> <applied> <nft> [after]
	local fo="$1" foh="$2" present="$3" fp="$4" fh="$5" fa="$6"
	: > "$FLOW_LOG"
	cp "$7" "$FLOW_NFT"
	FLOW_NFT_AFTER="${8:-}"
	if [ "$present" = "1" ]; then
		: > "$FLOW_CFG"
		printf '{"firewall":{"@defaults[0]":{"__type__":"defaults","flow_offloading":"%s","flow_offloading_hw":"%s"}},"turboacc":{"config":{"__type__":"turboacc","fastpath":"%s","fastpath_fo_hw":"%s","fastpath_fo_hw_applied":"%s"}}}\n' \
			"$fo" "$foh" "$fp" "$fh" "$fa" > "$FLOW_UCI"
	else
		rm -f "$FLOW_CFG"
		printf '{"firewall":{"@defaults[0]":{"__type__":"defaults","flow_offloading":"%s","flow_offloading_hw":"%s"}}}\n' \
			"$fo" "$foh" > "$FLOW_UCI"
	fi
}
flow_call() {
	PATH="$FLOWBIN:$PATH_FULL" UCI_STATE="$FLOW_UCI" \
		LUCI_AIROHA_FIREWALL_INIT="$FLOWBIN/firewall-init" \
		LUCI_AIROHA_TURBOACC_INIT="$FLOWBIN/turboacc-init" \
		LUCI_AIROHA_TURBOACC_CONFIG="$FLOW_CFG" \
		FLOW_LOG="$FLOW_LOG" FLOW_NFT_STATE="$FLOW_NFT" \
		FLOW_NFT_AFTER="$FLOW_NFT_AFTER" \
		timeout 30 "$WORK/root/backend" "$@"
}
flow_reconcile() {
	PATH="$FLOWBIN:$PATH_FULL" UCI_STATE="$FLOW_UCI" \
		LUCI_AIROHA_FIREWALL_INIT="$FLOWBIN/firewall-init" \
		LUCI_AIROHA_TURBOACC_INIT="$FLOWBIN/turboacc-init" \
		LUCI_AIROHA_TURBOACC_CONFIG="$FLOW_CFG" \
		FLOW_LOG="$FLOW_LOG" FLOW_NFT_STATE="$FLOW_NFT" \
		FLOW_NFT_AFTER="$FLOW_NFT_AFTER" \
		sh -c '. "$1"; reconcile' -- "$FLOW_OFFLOAD_INIT"
}
flow_uget() {
	python3 -c 'import json,sys
d=json.load(open(sys.argv[1]))
print(d.get(sys.argv[2],{}).get(sys.argv[3],{}).get(sys.argv[4],""))' \
		"$FLOW_UCI" "$1" "$2" "$3"
}
flow_fields() {
	jq_ 'str(d["enabled"])+"|"+str(d.get("configured",-1))+"|"+str(d.get("running",-1))'
}
flow_log() {
	paste -sd'|' "$FLOW_LOG" 2>/dev/null
}

flow_reset 1 1 1 flow_offloading 1 1 "$FLOW_ACTIVE"
o=$(flow_call call getFlowOffload </dev/null)
chk "getFlowOffload: configured and hardware flowtable active -> enabled" \
	"1|1|1" "$(printf '%s' "$o" | flow_fields)"

flow_reset 1 1 1 flow_offloading 1 1 "$FLOW_SOFT"
o=$(flow_call call getFlowOffload </dev/null)
chk "getFlowOffload: software-only flowtable reports disabled despite UCI=1" \
	"0|1|0" "$(printf '%s' "$o" | flow_fields)"

flow_reset 1 1 1 flow_offloading 1 1 "$FLOW_NONE"
o=$(flow_call call getFlowOffload </dev/null)
chk "getFlowOffload: missing flowtable reports disabled despite UCI=1" \
	"0|1|0" "$(printf '%s' "$o" | flow_fields)"

flow_reset 0 0 1 flow_offloading 1 1 "$FLOW_ACTIVE"
o=$(flow_call call getFlowOffload </dev/null)
chk "getFlowOffload: UCI disabled reports disabled even if runtime is stale" \
	"0|0|1" "$(printf '%s' "$o" | flow_fields)"

flow_reset 0 0 1 disabled 0 0 "$FLOW_NONE" "$FLOW_ACTIVE"
o=$(printf '{"enabled":1}' | flow_call call setFlowOffload)
chk "setFlowOffload enable returns ok after hardware offload starts" \
	"ok|1" "$(printf '%s' "$o" | jq_ 'str(d.get("result",""))+"|"+str(d.get("enabled",""))')"
chk "setFlowOffload enable writes firewall flow_offloading and flow_offloading_hw" \
	"1|1" "$(flow_uget firewall '@defaults[0]' flow_offloading)|$(flow_uget firewall '@defaults[0]' flow_offloading_hw)"
chk "setFlowOffload enable syncs TurboACC fastpath and hardware flags" \
	"flow_offloading|1|1" "$(flow_uget turboacc config fastpath)|$(flow_uget turboacc config fastpath_fo_hw)|$(flow_uget turboacc config fastpath_fo_hw_applied)"
chk "setFlowOffload enable reloads TurboACC then synchronously restarts firewall" \
	"turboacc reload|firewall restart" "$(flow_log)"

flow_reset 0 0 1 disabled 0 0 "$FLOW_NONE"
o=$(printf '{"enabled":1}' | flow_call call setFlowOffload)
err=$(printf '%s' "$o" | jq_ 'str(d.get("error",""))')
if [ -n "$err" ]; then
	ok "setFlowOffload reports an error when hardware flowtable does not start"
else
	bad "setFlowOffload reports an error when hardware flowtable does not start" "$o"
fi

flow_reset 1 1 1 flow_offloading 1 1 "$FLOW_ACTIVE" "$FLOW_NONE"
o=$(printf '{"enabled":0}' | flow_call call setFlowOffload)
chk "setFlowOffload disable returns ok" \
	"ok|0" "$(printf '%s' "$o" | jq_ 'str(d.get("result",""))+"|"+str(d.get("enabled",""))')"
chk "setFlowOffload disable clears firewall flow_offloading and flow_offloading_hw" \
	"0|0" "$(flow_uget firewall '@defaults[0]' flow_offloading)|$(flow_uget firewall '@defaults[0]' flow_offloading_hw)"
chk "setFlowOffload disable clears TurboACC fastpath and hardware flags" \
	"disabled|0|0" "$(flow_uget turboacc config fastpath)|$(flow_uget turboacc config fastpath_fo_hw)|$(flow_uget turboacc config fastpath_fo_hw_applied)"
chk "setFlowOffload disable reloads TurboACC then synchronously restarts firewall" \
	"turboacc reload|firewall restart" "$(flow_log)"

flow_reset 0 0 0 x x x "$FLOW_NONE" "$FLOW_ACTIVE"
o=$(printf '{"enabled":1}' | flow_call call setFlowOffload)
chk "setFlowOffload without TurboACC still enables firewall offload" \
	"ok|1" "$(printf '%s' "$o" | jq_ 'str(d.get("result",""))+"|"+str(d.get("enabled",""))')"
chk "setFlowOffload without TurboACC does not invoke TurboACC" \
	"firewall restart" "$(flow_log)"

flow_reset 1 1 1 disabled 0 0 "$FLOW_NONE" "$FLOW_ACTIVE"
flow_reconcile
chk "boot reconcile syncs TurboACC when firewall is enabled" \
	"flow_offloading|1|1" "$(flow_uget turboacc config fastpath)|$(flow_uget turboacc config fastpath_fo_hw)|$(flow_uget turboacc config fastpath_fo_hw_applied)"
chk "boot reconcile restarts firewall when hardware flowtable is inactive" \
	"firewall restart" "$(flow_log)"

flow_reset 1 1 1 disabled 0 0 "$FLOW_ACTIVE"
flow_reconcile
chk "boot reconcile syncs TurboACC even when runtime is already active" \
	"flow_offloading|1|1" "$(flow_uget turboacc config fastpath)|$(flow_uget turboacc config fastpath_fo_hw)|$(flow_uget turboacc config fastpath_fo_hw_applied)"
chk "boot reconcile does not restart an already active firewall" \
	"" "$(flow_log)"

flow_reset 0 0 1 disabled 0 0 "$FLOW_NONE"
flow_reconcile
chk "boot reconcile leaves disabled offload alone" \
	"0|0|disabled|0|0" "$(flow_uget firewall '@defaults[0]' flow_offloading)|$(flow_uget firewall '@defaults[0]' flow_offloading_hw)|$(flow_uget turboacc config fastpath)|$(flow_uget turboacc config fastpath_fo_hw)|$(flow_uget turboacc config fastpath_fo_hw_applied)"
chk "boot reconcile does not restart firewall when offload is disabled" \
	"" "$(flow_log)"

flow_reset 1 1 0 x x x "$FLOW_NONE" "$FLOW_ACTIVE"
flow_reconcile
chk "boot reconcile restarts firewall without TurboACC present" \
	"firewall restart" "$(flow_log)"

: > "$FLOW_LOG"
PATH="$FLOWBIN:$PATH_FULL" FLOW_LOG="$FLOW_LOG" ACTION=ifup INTERFACE=lan \
	LUCI_AIROHA_OFFLOAD_INIT="$FLOWBIN/offload-init" \
	sh "$FLOW_HOTPLUG" >/dev/null 2>&1
chk "iface hotplug invokes the offload reconcile service on ifup" \
	"offload-init start" "$(flow_log)"

: > "$FLOW_LOG"
PATH="$FLOWBIN:$PATH_FULL" FLOW_LOG="$FLOW_LOG" ACTION=ifdown INTERFACE=lan \
	LUCI_AIROHA_OFFLOAD_INIT="$FLOWBIN/offload-init" \
	sh "$FLOW_HOTPLUG" >/dev/null 2>&1
chk "iface hotplug ignores ifdown" "" "$(flow_log)"

# --------------------------------------------------------------------------
head_ "Backend: WAN health and error alert behaviour"

WANBIN="$WORK/bin-wan"
mkdir -p "$WANBIN"
cat > "$WANBIN/ubus" <<'EOF'
#!/bin/sh
case "$*" in
	*"network.interface.wan status"*) printf '%s\n' '{"up":true,"l3_device":"wan","uptime":123}' ;;
	*) printf '{}\n' ;;
esac
EOF
cat > "$WANBIN/jsonfilter" <<'EOF'
#!/bin/sh
expr=""
while [ $# -gt 0 ]; do
	case "$1" in
		-e) expr="$2"; shift 2 ;;
		-i) shift 2 ;;
		*) shift ;;
	esac
done
exec python3 -c 'import json,sys
expr=sys.argv[1]
try:
    d=json.load(sys.stdin)
except Exception:
    sys.exit(0)
for k in expr.lstrip("@.").split("."):
    d=d.get(k) if isinstance(d,dict) else None
if d is None:
    sys.exit(0)
if isinstance(d,bool):
    print("true" if d else "false")
else:
    print(d)' "$expr"
EOF
# TX bytes are one digit shorter than RX bytes here, so iproute2 pads the TX
# row with an extra leading space to line the columns up.
cat > "$WANBIN/ip" <<'EOF'
#!/bin/sh
cat <<'IPOUT'
3: wan: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc mq state UP mode DEFAULT group default qlen 1000
    link/ether 00:58:28:22:67:f8 brd ff:ff:ff:ff:ff:ff
    RX:   bytes  packets errors dropped  missed   mcast
    26690707761 22612095    895     895       0   39431
    TX:   bytes  packets errors dropped carrier collsns
     3546386771 13449494      0       0       0       0
IPOUT
EOF
chmod 755 "$WANBIN/ubus" "$WANBIN/jsonfilter" "$WANBIN/ip"

o=$(PATH="$WANBIN:$PATH_FULL" timeout 30 "$WORK/root/backend" call getWanHealth </dev/null 2>/dev/null)
chk "getWanHealth parses aligned RX/TX bytes" "26690707761|3546386771" \
	"$(printf '%s' "$o" | jq_ 'str(d["rx_bytes"])+"|"+str(d["tx_bytes"])')"
chk "getWanHealth reports WAN error counters" "895|0|895|0" \
	"$(printf '%s' "$o" | jq_ 'str(d["rx_errors"])+"|"+str(d["tx_errors"])+"|"+str(d["rx_dropped"])+"|"+str(d["tx_dropped"])')"

WANSYS="$WORK/sys/class/net"
mkdir -p "$WANSYS/wan/statistics"
WANSTATE="/tmp/luci-airoha-manager.wan-errors.prev"
rm -f "$WANSTATE" /tmp/luci-airoha-manager.wan-errors.prev.*

set_wan_counts() {
	printf '%s\n' "$1" > "$WANSYS/wan/statistics/rx_errors"
	printf '%s\n' "$2" > "$WANSYS/wan/statistics/tx_errors"
}
wan_conflict_call() {
	PATH="$WANBIN:$PATH_FULL" LUCI_AIROHA_SYSFS_NET="$WANSYS" \
		timeout 30 "$WORK/root/backend" call getConflictAlerts </dev/null 2>/dev/null
}
physical_alert_count() {
	jq_ 'sum(1 for a in d["alerts"] if a["id"]=="physical_bottleneck")'
}
physical_alert_msg() {
	jq_ 'next((a["message"] for a in d["alerts"] if a["id"]=="physical_bottleneck"), "")'
}

set_wan_counts 895 0
o=$(wan_conflict_call)
chk "first WAN error sample is a baseline, not an alert" "0" "$(printf '%s' "$o" | physical_alert_count)"
o=$(wan_conflict_call)
chk "unchanged historical rx_errors does not alert" "0" "$(printf '%s' "$o" | physical_alert_count)"
set_wan_counts 900 0
o=$(wan_conflict_call)
chk "new rx_errors raise the physical bottleneck alert" "1" "$(printf '%s' "$o" | physical_alert_count)"
msg=$(printf '%s' "$o" | physical_alert_msg)
case "$msg" in
	*"5 new rx_errors"*) ok "physical bottleneck alert reports the delta (5 new rx_errors)" ;;
	*) bad "physical bottleneck alert reports the delta (5 new rx_errors)" "$msg" ;;
esac
o=$(wan_conflict_call)
chk "alert clears when no new errors arrive" "0" "$(printf '%s' "$o" | physical_alert_count)"
set_wan_counts 0 0
o=$(wan_conflict_call)
chk "counter reset (reboot/interface restart) does not alert" "0" "$(printf '%s' "$o" | physical_alert_count)"
set_wan_counts 2 0
o=$(wan_conflict_call)
chk "errors after a reset are counted from the new baseline" "1" "$(printf '%s' "$o" | physical_alert_count)"
rm -f "$WANSTATE" /tmp/luci-airoha-manager.wan-errors.prev.*

# --------------------------------------------------------------------------
head_ "Backend: WiFi mesh point stats"

IWBIN="$WORK/bin-iw"
mkdir -p "$IWBIN"
cat > "$IWBIN/iw" <<'EOF'
#!/bin/sh
if [ "$1" = "dev" ] && [ $# -eq 1 ]; then
	cat <<'IWDEV'
phy#0
	Interface mesh_radio2
		type mesh point
		channel 61 (6255 MHz), width: 320 MHz, center1: 6265 MHz
	Interface phy0.1-ap0
		type AP
		channel 36 (5180 MHz), width: 80 MHz, center1: 5210 MHz
IWDEV
	exit 0
fi
if [ "$1" = "dev" ]; then
	case "$2" in
		mesh_radio2)
			if [ "$3" = "info" ]; then
				cat <<'MESHINFO'
Interface mesh_radio2
	type mesh point
	channel 61 (6255 MHz), width: 320 MHz, center1: 6265 MHz
MESHINFO
			elif [ "$3" = "station" ]; then
				cat <<'MESHSTA'
Station 00:58:28:12:82:e4 (on mesh_radio2)
	mesh plink:	ESTAB
	tx bytes:	12687883183
	tx packets:	11771351
	tx retries:	1591185
	tx failed:	1591275
	signal avg:	-67 [-72, -70, -75, -72] dBm
	tx bitrate:	3458.7 MBit/s 320MHz EHT-MCS 4 EHT-NSS 4 EHT-GI 0
	expected throughput:	1837.390Mbps

Station 00:58:28:12:81:54 (on mesh_radio2)
	mesh plink:	ESTAB
	tx bytes:	72453018
	tx packets:	305237
	tx retries:	15512
	tx failed:	15512
	signal avg:	-72 [-80, -79, -76, -77] dBm
	tx bitrate:	6.0 MBit/s
	expected throughput:	5.242Mbps
MESHSTA
			fi
			;;
		phy0.1-ap0)
			: ;;
	esac
fi
exit 0
EOF
chmod 755 "$IWBIN/iw"
rm -f /tmp/npu-wifi-bytes.prev
o=$(PATH="$IWBIN:$PATH_FULL" timeout 30 "$WORK/root/backend" call getWifiStats </dev/null 2>/dev/null)
chk "getWifiStats includes Mesh Point peers on the 6G band" "2|mesh|2|-69|-72" \
	"$(printf '%s' "$o" | jq_ '"|".join([str(b["band"])+"|"+str(b["mode"])+"|"+str(b["stations"])+"|"+str(b["avg_signal"])+"|"+str(b["min_signal"]) for b in d["bands"] if b["band"]==2])')"
chk "getWifiStats keeps an idle AP band with its mode" "1|ap|0" \
	"$(printf '%s' "$o" | jq_ '"|".join([str(b["band"])+"|"+str(b["mode"])+"|"+str(b["stations"]) for b in d["bands"] if b["band"]==1])')"
chk "getWifiStats counts both mesh peers" "2" \
	"$(printf '%s' "$o" | jq_ 'next((b["stations"] for b in d["bands"] if b["band"]==2), -1)')"
rm -f /tmp/npu-wifi-bytes.prev

# --------------------------------------------------------------------------
head_ "LED control: init script and UCI defaults"

cat > "$WORK/led-init-test.sh" <<'SH'
#!/bin/sh
LED_CLASS_DIR="$1"
. "$2"

fail() { echo "$1" >&2; exit 1; }

for n in wan WAN0 lan1 lan-1 port usbport eth0 sw1 gphy0; do
	is_net_led "$n" || fail "$n should be a network-port LED"
done
for n in wlan0 power usb phy0 ath9k-phy0; do
	if is_net_led "$n"; then fail "$n should be a status LED"; fi
done

[ "$(led_normalise 0)" = "0" ] || fail "led_normalise 0"
[ "$(led_normalise 1)" = "1" ] || fail "led_normalise 1"
[ "$(led_normalise yes)" = "1" ] || fail "led_normalise yes"

for led in power wlan0 wan; do
	mkdir -p "$LED_CLASS_DIR/$led"
	echo 0 > "$LED_CLASS_DIR/$led/brightness"
done
echo 1 > "$LED_CLASS_DIR/power/max_brightness"
echo 1 > "$LED_CLASS_DIR/wlan0/max_brightness"
echo 255 > "$LED_CLASS_DIR/wan/max_brightness"

check() { # check <led> <expected>
	got=$(cat "$LED_CLASS_DIR/$1/brightness")
	[ "$got" = "$2" ] || fail "$1 brightness expected $2, got $got"
}

led_apply 1 0
check power 1
check wlan0 1
check wan 0

led_apply 0 1
check power 0
check wlan0 0
check wan 255

led_apply 1 1
check power 1
check wlan0 1
check wan 255

led_apply 0 0
check power 0
check wlan0 0
check wan 0

# A status LED without max_brightness still turns on rather than off.
mkdir -p "$LED_CLASS_DIR/nomax"
echo 0 > "$LED_CLASS_DIR/nomax/brightness"
led_apply 1 0
check nomax 1
SH

for sh in dash "$WORK/ash"; do
	rm -rf "$WORK/leds"
	mkdir -p "$WORK/leds"
	if "$sh" "$WORK/led-init-test.sh" "$WORK/leds" "$SRC/root/etc/init.d/ledcontrol" >/dev/null 2>"$WORK/led-init.err"; then
		ok "$(basename "$sh") LED classification and switch application"
	else
		bad "$(basename "$sh") LED classification and switch application" \
			"$(head -3 "$WORK/led-init.err")"
	fi
done

# uci-defaults: migrate the legacy single "enable" switch, default both
# switches on, and repair the init script mode. /etc paths are relocated to a
# temp root and uci is a tiny JSON-backed stub.
mkdir -p "$WORK/bin-uci" "$WORK/etc/config" "$WORK/etc/init.d"
cat > "$WORK/bin-uci/uci" <<'PY'
#!/usr/bin/env python3
import json, os, sys
path = os.environ['UCI_STATE']
state = json.load(open(path))
args = sys.argv[1:]
if args and args[0] == '-q':
    args = args[1:]
if not args:
    sys.exit(1)
cmd = args[0]
if cmd == 'get':
    cfg, sec, opt = args[1].split('.')
    val = state.get(cfg, {}).get(sec, {}).get(opt)
    if val is not None:
        print(val)
elif cmd == 'set':
    lhs, val = args[1].split('=', 1)
    cfg, sec, opt = lhs.split('.')
    state.setdefault(cfg, {}).setdefault(sec, {})[opt] = val
elif cmd == 'delete':
    cfg, sec, opt = args[1].split('.')
    state.get(cfg, {}).get(sec, {}).pop(opt, None)
elif cmd != 'commit':
    sys.exit(1)
json.dump(state, open(path, 'w'))
PY
chmod 755 "$WORK/bin-uci/uci"
sed "s#/etc/#$WORK/etc/#g" "$SRC/root/etc/uci-defaults/30-luci-app-airoha-manager" > "$WORK/led-defaults.sh"
chmod 755 "$WORK/led-defaults.sh"

printf '{"ledcontrol":{"global":{"enable":"0"}}}\n' > "$WORK/uci-state.json"
: > "$WORK/etc/config/ledcontrol"
: > "$WORK/etc/init.d/ledcontrol"
chmod 644 "$WORK/etc/init.d/ledcontrol"
PATH="$WORK/bin-uci:$PATH" UCI_STATE="$WORK/uci-state.json" "$WORK/led-defaults.sh" >/dev/null 2>&1
out=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1]))["ledcontrol"]["global"]; print("%s|%s|%s" % (d.get("status_leds"), d.get("net_leds"), "enable" in d))' "$WORK/uci-state.json")
chk "legacy enable=0 migrates to status_leds=0 net_leds=0 and removes enable" "0|0|False" "$out"
chk "uci-defaults repairs /etc/init.d/ledcontrol mode" "755" "$(stat -c '%a' "$WORK/etc/init.d/ledcontrol")"

rm -f "$WORK/etc/config/ledcontrol"
printf '{}\n' > "$WORK/uci-state.json"
PATH="$WORK/bin-uci:$PATH" UCI_STATE="$WORK/uci-state.json" "$WORK/led-defaults.sh" >/dev/null 2>&1
out=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1]))["ledcontrol"]["global"]; print("%s|%s" % (d.get("status_leds"), d.get("net_leds")))' "$WORK/uci-state.json")
chk "missing LED switches default to on" "1|1" "$out"
if [ -f "$WORK/etc/config/ledcontrol" ]; then ok "uci-defaults creates /etc/config/ledcontrol"
else bad "uci-defaults creates /etc/config/ledcontrol"; fi

# --------------------------------------------------------------------------
head_ "Uninstall: config cleanup and logout"

# Extract the real postrm block from the Makefile, undo make's "$$" escaping,
# and relocate every device path into the temp tree so the script runs against
# fixtures instead of this host.
POSTRM="$WORK/postrm.sh"
awk '/^define Package\/\$\(LUCI_NAME\)\/postrm$/ { f=1; next } f && /^endef$/ { exit } f' "$MAKEFILE" |
	sed 's/\$\$/$/g' > "$POSTRM"
if [ -s "$POSTRM" ]; then ok "extracted postrm block ($(wc -l < "$POSTRM") lines)"
else bad "extracted postrm block"; fi

sed -i \
	-e "s#/etc/config/#$WORK/postrm/etc/config/#g" \
	-e "s#/var/run/rpcd/sessions#$WORK/postrm/var/run/rpcd/sessions#g" \
	-e "s#/tmp/luci-#$WORK/postrm/tmp/luci-#g" \
	-e "s#/etc/init.d/rpcd#$WORK/bin-postrm/rpcd-init#g" \
	"$POSTRM"

for sh in dash busybox\ ash; do
	if [ "$sh" = "dash" ]; then
		if dash -n "$POSTRM" 2>/dev/null; then ok "dash -n postrm"; else bad "dash -n postrm"; fi
	else
		if busybox ash -n "$POSTRM" 2>/dev/null; then ok "ash -n postrm"; else bad "ash -n postrm"; fi
	fi
done

mkdir -p "$WORK/bin-postrm"
cat > "$WORK/bin-postrm/ubus" <<'EOF'
#!/bin/sh
if [ "$*" = "call session list" ]; then
	printf '{\n\t"ubus_rpc_session": "00000000000000000000000000000000",\n\t"timeout": 0,\n\t"data": {\n\t\t"ubus_rpc_session": "ffffffffffffffffffffffffffffffff"\n\t}\n}\n'
	printf '{\n\t"ubus_rpc_session": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",\n\t"timeout": 3600,\n\t"data": {}\n}\n'
	printf '{\n\t"ubus_rpc_session": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",\n\t"timeout": 3600,\n\t"data": {}\n}\n'
elif [ "$1" = "call" ] && [ "$2" = "session" ] && [ "$3" = "destroy" ]; then
	printf '%s\n' "$*" >> "$POSTRM_LOG"
fi
EOF
cat > "$WORK/bin-postrm/rpcd-init" <<'EOF'
#!/bin/sh
printf 'rpcd %s\n' "$*" >> "$POSTRM_LOG"
EOF
chmod 755 "$WORK/bin-postrm/ubus" "$WORK/bin-postrm/rpcd-init"

POSTRM_LOG="$WORK/postrm.log"
setup_postrm_state() {
	rm -rf "$WORK/postrm"
	mkdir -p "$WORK/postrm/etc/config" \
		"$WORK/postrm/var/run/rpcd/sessions" \
		"$WORK/postrm/tmp/luci-sessions" \
		"$WORK/postrm/tmp/luci-modulecache"
	for c in fan ledcontrol npu-monitor system; do
		: > "$WORK/postrm/etc/config/$c"
	done
	: > "$WORK/postrm/var/run/rpcd/sessions/alive"
	: > "$WORK/postrm/tmp/luci-sessions/old"
	: > "$WORK/postrm/tmp/luci-indexcache.123"
	: > "$WORK/postrm/tmp/luci-modulecache/x"
	: > "$POSTRM_LOG"
}

for sh in dash "$WORK/ash"; do
	label=$(basename "$sh")
	setup_postrm_state
	IPKG_INSTROOT= POSTRM_LOG="$POSTRM_LOG" PATH="$WORK/bin-postrm:$PATH" \
		"$sh" "$POSTRM" >/dev/null 2>&1
	chk "$label postrm exits 0" "0" "$?"

	missing=""
	for c in fan ledcontrol npu-monitor; do
		[ -f "$WORK/postrm/etc/config/$c" ] && missing="$missing $c"
	done
	chk "$label postrm removes /etc/config/fan|ledcontrol|npu-monitor" "" "$missing"
	if [ -f "$WORK/postrm/etc/config/system" ]; then ok "$label postrm keeps unrelated /etc/config/system"
	else bad "$label postrm keeps unrelated /etc/config/system"; fi

	if [ ! -e "$WORK/postrm/var/run/rpcd/sessions/alive" ] && \
	   [ ! -e "$WORK/postrm/tmp/luci-sessions/old" ] && \
	   [ ! -e "$WORK/postrm/tmp/luci-indexcache.123" ] && \
	   [ ! -e "$WORK/postrm/tmp/luci-modulecache" ]; then
		ok "$label postrm clears session files and LuCI caches"
	else
		bad "$label postrm clears session files and LuCI caches"
	fi

	chk "$label postrm destroys every non-default session" "2" \
		"$(grep -c 'call session destroy' "$POSTRM_LOG")"
	if grep -q 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$POSTRM_LOG" && \
	   grep -q 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' "$POSTRM_LOG" && \
	   ! grep -q '00000000000000000000000000000000' "$POSTRM_LOG" && \
	   ! grep -q 'ffffffffffffffffffffffffffffffff' "$POSTRM_LOG"; then
		ok "$label postrm skips default and nested session ids"
	else
		bad "$label postrm skips default and nested session ids" "$(cat "$POSTRM_LOG")"
	fi

	last_destroy=$(grep -n 'call session destroy' "$POSTRM_LOG" | tail -1 | cut -d: -f1)
	line_reload=$(grep -n '^rpcd reload$' "$POSTRM_LOG" | head -1 | cut -d: -f1)
	if [ -n "$last_destroy" ] && [ -n "$line_reload" ] && [ "$last_destroy" -lt "$line_reload" ]; then
		ok "$label postrm reloads rpcd after destroying sessions"
	else
		bad "$label postrm reloads rpcd after destroying sessions" \
			"destroy at ${last_destroy:-none}, reload at ${line_reload:-none}"
	fi

	# During image build / offline install IPKG_INSTROOT is set: no config or
	# session changes may happen.
	setup_postrm_state
	IPKG_INSTROOT="$WORK/stage" POSTRM_LOG="$POSTRM_LOG" PATH="$WORK/bin-postrm:$PATH" \
		"$sh" "$POSTRM" >/dev/null 2>&1
	if [ -f "$WORK/postrm/etc/config/fan" ] && \
	   [ -f "$WORK/postrm/etc/config/ledcontrol" ] && \
	   [ -f "$WORK/postrm/etc/config/npu-monitor" ] && \
	   [ -f "$WORK/postrm/var/run/rpcd/sessions/alive" ] && \
	   [ ! -s "$POSTRM_LOG" ]; then
		ok "$label postrm no-ops with IPKG_INSTROOT set"
	else
		bad "$label postrm no-ops with IPKG_INSTROOT set" "$(cat "$POSTRM_LOG")"
	fi
done

# --------------------------------------------------------------------------
head_ "Views: syntax and i18n hygiene"

for f in npu flowsense fan_status fan_settings led_control; do
	if node --check "$VIEWS/$f.js" 2>/dev/null; then ok "node --check $f.js"
	else bad "node --check $f.js" "$(node --check "$VIEWS/$f.js" 2>&1 | head -3)"; fi

	cjk=$(grep -cP '[\x{4e00}-\x{9fff}]' "$VIEWS/$f.js" 2>/dev/null)
	chk "$f.js has no hardcoded Chinese" "0" "$cjk"

	# Every rpcd object a view declares must be the merged one; a leftover
	# luci.airoha_npu / luci.airoha_flowsense / luci.fan would 404 at runtime.
	bad_obj=$(grep -o "luci\.\(airoha_npu\|airoha_flowsense\|fan\)" "$VIEWS/$f.js" | sort -u | tr '\n' ' ')
	chk "$f.js declares only luci.airoha_manager" "" "$bad_obj"

	decl=$(grep -c 'luci\.airoha_manager' "$VIEWS/$f.js")
	if [ "$f" = "led_control" ]; then
		if grep -q "uci\.load('ledcontrol')" "$VIEWS/$f.js" && \
		   grep -q "callRcInit('ledcontrol', 'restart')" "$VIEWS/$f.js"; then
			ok "$f.js uses the ledcontrol UCI config and rc.init restart"
		else
			bad "$f.js uses the ledcontrol UCI config and rc.init restart"
		fi
	elif [ "$decl" -ge 1 ]; then ok "$f.js talks to luci.airoha_manager ($decl refs)"
	else bad "$f.js talks to luci.airoha_manager"; fi
done

# Splitting the Fan Control and LED views must leave no orphan behind: the
# directory holds exactly the five views the menu names.
chk "view directory holds exactly 5 views" \
	"fan_settings.js fan_status.js flowsense.js led_control.js npu.js" \
	"$(ls "$VIEWS" | sort | tr '\n' ' ' | sed 's/ $//')"

head_ "Views: shared UI module loading"
cat > "$WORK/ui-module-test.js" <<'NODE'
'use strict';
var fs = require('fs');
var src = fs.readFileSync(process.argv[2], 'utf8');

// LuCI's loader turns quoted leading directives into factory arguments and
// requires the module factory to return a baseclass subclass. A plain object
// here makes every view fail with "factory yields invalid constructor".
var lines = src.split('\n');
var deps = [];
for (var i = 0; i < lines.length; i++) {
	var line = lines[i].trim();
	if (!line) continue;
	var m = /^["'](use strict|require [^"']+)["'];?$/.exec(line);
	if (!m) break;
	if (m[1].slice(0, 8) === 'require ') {
		var spec = m[1].slice(8).trim();
		var parts = spec.split(/\s+as\s+/);
		deps.push({ name: parts[0], alias: parts[1] || parts[0].replace(/[^a-zA-Z0-9_]/g, '_') });
	}
}
if (!deps.some(function(d) { return d.name === 'baseclass'; }))
	throw new Error('ui.js does not require baseclass like a LuCI class module');

function BaseClass() {}
BaseClass.extend = function(props) {
	function SubClass() {}
	SubClass.prototype = Object.create(BaseClass.prototype);
	Object.keys(props).forEach(function(k) { SubClass.prototype[k] = props[k]; });
	return SubClass;
};
BaseClass.isSubclass = function(value) {
	return typeof value === 'function' && value.prototype instanceof BaseClass;
};

var factoryArgs = ['window', 'document', 'L'];
var factoryVals = [{}, {}, {}];
deps.forEach(function(d) {
	factoryArgs.push(d.alias);
	factoryVals.push(d.name === 'baseclass' ? BaseClass : {});
});
var factory = Function.apply(null, factoryArgs.concat(src));
var ctor = factory.apply(null, factoryVals);
if (!BaseClass.isSubclass(ctor))
	throw new Error('ui.js factory yields invalid constructor (plain object instead of baseclass subclass)');
var amui = new ctor();
['install', 'onThemeChange', 'statusHeader', 'dialog', 'prompt', 'alert'].forEach(function(fn) {
	if (typeof amui[fn] !== 'function') throw new Error('ui module is missing method ' + fn);
});
if (typeof amui.themeCSS !== 'string' || amui.themeCSS.indexOf('--soc-card-bg') < 0)
	throw new Error('ui module is missing themeCSS');
console.log('ok');
NODE
if node "$WORK/ui-module-test.js" "$SRC/htdocs/luci-static/resources/airoha_manager/ui.js" >/dev/null 2>"$WORK/ui-module-test.err"; then
	ok "shared UI module is a valid LuCI baseclass factory"
else
	bad "shared UI module is a valid LuCI baseclass factory" \
		"$(head -3 "$WORK/ui-module-test.err")"
fi

head_ "Views: LED control"
cat > "$WORK/led-view-test.js" <<'NODE'
'use strict';
var fs = require('fs');
var src = fs.readFileSync(process.argv[2], 'utf8');
src = src.replace('return view.extend({', 'var __def = view.extend({');
src += '\nreturn __def;\n';
var calls = [];
var changes = {};
var failApply = false;
var notified = null;
var doc = {
	getElementById: function() { return null; },
	createElement: function() { return { textContent: '' }; },
	head: { appendChild: function() {} },
	body: null,
	querySelector: function() { return null; },
	querySelectorAll: function() { return []; }
};
var win = {
	location: { reload: function() { calls.push('reload'); } },
	getComputedStyle: function() {
		return { backgroundColor: '', getPropertyValue: function() { return ''; } };
	},
	devicePixelRatio: 1
};
var view = { extend: function(x) { return x; } };
var form = {};
var uci = {
	load: function(c) { calls.push('load:' + c); return Promise.resolve(); },
	changes: function() { return Promise.resolve(changes); },
	apply: function() {
		calls.push('apply');
		return failApply ? Promise.reject(new Error('boom')) : Promise.resolve();
	}
};
var rpc = {
	declare: function(def) {
		calls.push('declare:' + def.object + '.' + def.method + ':' + def.params.join(','));
		return function(name, action) {
			calls.push('rc:' + name + ':' + action);
			return Promise.resolve();
		};
	}
};
var ui = { addNotification: function(a, b, type) { notified = type; } };
function E(tag, attrs, children) { return { tag: tag, attrs: attrs, children: children }; }
function _(s) { return { format: function(a) { return s + ':' + a; } }; }
var mod = new Function('view','form','rpc','uci','ui','E','window','document','_', src)(
	view, form, rpc, uci, ui, E, win, doc, _);
var obj = Object.assign({}, mod, {
	handleSave: function() { calls.push('save'); return Promise.resolve(); }
});
function has(call) { return calls.indexOf(call) !== -1; }
function reset() { calls.length = 0; changes = {}; failApply = false; notified = null; }

(async function() {
	if (!has('declare:rc.init:name,action'))
		throw new Error('rc.init rpc not declared with name/action');

	reset();
	await mod.load();
	if (!has('load:ledcontrol'))
		throw new Error('load did not load uci config ledcontrol');

	reset();
	changes = { ledcontrol: [['global', 'status_leds']] };
	await obj.handleSaveApply();
	var order = ['save', 'apply', 'rc:ledcontrol:restart', 'reload'];
	var last = -1;
	order.forEach(function(c) {
		var i = calls.indexOf(c);
		if (i === -1) throw new Error('missing call ' + c + ' in ' + calls.join(','));
		if (i < last) throw new Error('out of order ' + calls.join(','));
		last = i;
	});

	reset();
	await obj.handleSaveApply();
	if (has('apply')) throw new Error('apply called with no pending changes');
	if (!has('rc:ledcontrol:restart')) throw new Error('restart missing without changes');
	if (!has('reload')) throw new Error('reload missing without changes');

	reset();
	failApply = true;
	changes = { ledcontrol: [['global', 'net_leds']] };
	await obj.handleSaveApply();
	if (notified !== 'error') throw new Error('apply failure not reported');
	if (has('reload')) throw new Error('reload called after apply failure');

	console.log('ok');
})().catch(function(e) { console.error(e.message); process.exit(1); });
NODE
if node "$WORK/led-view-test.js" "$VIEWS/led_control.js" >/dev/null 2>"$WORK/led-view-test.err"; then
	ok "LED view loads UCI, applies changes and restarts ledcontrol"
else
	bad "LED view loads UCI, applies changes and restarts ledcontrol" \
		"$(head -3 "$WORK/led-view-test.err")"
fi

head_ "Views: LED control checkbox styling"
cat > "$WORK/led-css-test.js" <<'NODE'
'use strict';
var fs = require('fs');
var src = fs.readFileSync(process.argv[2], 'utf8');
var m = src.match(/var ledCSS = '((?:\\[\s\S]|[^'\\])*)';/);
if (!m) {
	console.error('could not extract ledCSS');
	process.exit(1);
}
var css = new Function("return '" + m[1] + "'")();

// The generic text-input sizing rule must not match checkboxes; it turned
// each Flag checkbox into a stretched 38px-high rectangle.
if (/\.led-control \.cbi-value-field input\s*\{/.test(css))
	throw new Error('generic input rule still matches checkboxes');
if (/\.led-control \.cbi-value-field input:hover\s*\{/.test(css))
	throw new Error('generic input hover rule still matches checkboxes');
if (/\.led-control \.cbi-value-field input:focus\s*\{/.test(css))
	throw new Error('generic input focus rule still matches checkboxes');
if (!/\.led-control \.cbi-value-field input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)\{[^}]*min-height:38px/.test(css))
	throw new Error('text inputs lost their sizing rule');

// Checkboxes are 20px squares and the checked state uses the bright blue fill.
if (!/\.led-control \.cbi-value-field input\[type="checkbox"\]\{[^}]*width:20px!important;height:20px!important;min-height:0/.test(css))
	throw new Error('checkbox is not a fixed 20px square');
if (!/\.led-control \.cbi-value-field input\[type="checkbox"\]:checked\{[^}]*background-color:var\(--fan-blue\)/.test(css))
	throw new Error('checked checkbox lacks the accent fill');

// Labels and their checkboxes share row 1 of the row grid: the title and the
// 20px checkbox line box are both 20px tall with no theme padding, and the
// field wrapper dissolves into the row grid so both become direct items.
// Desktop rows hug the left edge; the description sits below across both.
if (!/\.led-control \.cbi-value\{[^}]*grid-template-columns:auto minmax\(0,1fr\)/.test(css))
	throw new Error('desktop rows do not shrink-wrap the label and checkbox');
if (!/\.led-control \.cbi-value-title\{[^}]*grid-column:1;grid-row:1[^}]*padding:0[^}]*text-align:left[^}]*line-height:20px/.test(css))
	throw new Error('title does not sit left-aligned on row 1 at the checkbox line height');
if (!/\.led-control \.cbi-value-field\{display:contents\}/.test(css))
	throw new Error('field wrapper still keeps the checkbox out of the row grid');
if (!/\.led-control \.cbi-value-field>\.cbi-checkbox\{[^}]*grid-column:2;grid-row:1;height:20px;min-height:0;align-items:center/.test(css))
	throw new Error('checkbox line box is not aligned with the title on row 1');
if (!/\.led-control \.cbi-value-description\{grid-column:1\/-1;grid-row:2;display:block;padding:0;text-align:left/.test(css))
	throw new Error('description does not sit left-aligned below the checkbox row');
if (/@media\(max-width:640px\)\{[^@]*\.led-control \.cbi-value\{display:block/.test(css))
	throw new Error('mobile rule stacks the checkbox below the title');
if (!/@media\(max-width:640px\)\{[^@]*\.led-control \.cbi-value\{grid-template-columns:minmax\(0,1fr\) auto/.test(css))
	throw new Error('mobile rows do not keep the title and checkbox side by side');

console.log('ok');
NODE
if node "$WORK/led-css-test.js" "$VIEWS/led_control.js" >/dev/null 2>"$WORK/led-css-test.err"; then
	ok "LED checkboxes stay square, keep their color, and align with the labels"
else
	bad "LED checkboxes stay square, keep their color, and align with the labels" \
		"$(head -3 "$WORK/led-css-test.err")"
fi

head_ "Views: FlowSense WAN error delta"
cat > "$WORK/compass-test.js" <<'NODE'
'use strict';
var fs = require('fs');
var src = fs.readFileSync(process.argv[2], 'utf8');
src = src.replace('return view.extend({', 'var __def = view.extend({');
src += '\nreturn { compassState: compassState, wanErrorSub: wanErrorSub };\n';
var fn = new Function('view', 'poll', 'rpc', 'ui', 'E', 'L', 'dom', '_', src);
var mod = fn(
	{ extend: function(x) { return x; } },
	{ add: function() {} },
	{ declare: function() { return function() { return Promise.resolve({}); }; } },
	{}, function() {}, function(f) { return f; }, {},
	function(s) { return s; }
);
var compassState = mod.compassState;
function call(wan) { return compassState({}, {}, {}, wan, {}, {}, 'router'); }

call({});
var b = call({ available: true, rx_errors: 895, tx_errors: 0 });
if (b.eastAlarm || b.rxErrDelta !== 0 || b.txErrDelta !== 0) {
	console.error('historical 895 rx_errors tripped the alarm after the empty initial render: ' + JSON.stringify(b));
	process.exit(1);
}
var c = call({ available: true, rx_errors: 897, tx_errors: 1 });
if (!c.eastAlarm || c.errCount !== 3 || c.rxErrDelta !== 2 || c.txErrDelta !== 1) {
	console.error('new rx/tx errors not tracked per direction: ' + JSON.stringify(c));
	process.exit(1);
}
var d = call({ available: true, rx_errors: 897, tx_errors: 1 });
if (d.eastAlarm || d.rxErrDelta !== 0 || d.txErrDelta !== 0) {
	console.error('alarm did not clear on unchanged counters: ' + JSON.stringify(d));
	process.exit(1);
}
var sub = mod.wanErrorSub(d, { rx_errors: 2865, tx_errors: 0 });
var want = 'RX errors Δ: 0  TX errors Δ: 0  Cumulative: 2865';
if (sub !== want) {
	console.error('integrity sub mislabels lifetime totals as current errors: ' + sub);
	process.exit(1);
}
var r = call({ available: true, rx_errors: 0, tx_errors: 0 });
if (r.eastAlarm || r.rxErrDelta !== 0 || r.txErrDelta !== 0) {
	console.error('counter reset was treated as new errors: ' + JSON.stringify(r));
	process.exit(1);
}
var a = call({ available: true, rx_errors: 1, tx_errors: 0 });
if (!a.eastAlarm || a.rxErrDelta !== 1) {
	console.error('errors after a counter reset were not counted: ' + JSON.stringify(a));
	process.exit(1);
}
console.log('ok');
NODE
if node "$WORK/compass-test.js" "$VIEWS/flowsense.js" >/dev/null 2>"$WORK/compass-test.err"; then
	ok "compass tracks per-direction WAN error deltas and labels totals as cumulative"
else
	bad "compass tracks per-direction WAN error deltas and labels totals as cumulative" \
		"$(head -3 "$WORK/compass-test.err")"
fi

head_ "Views: FlowSense dials"
cat > "$WORK/gauge-test.js" <<'NODE'
'use strict';
var fs = require('fs');
if (!String.prototype.format) {
	String.prototype.format = function() {
		var a = arguments, i = 0;
		return this.replace(/%[sd]/g, function() { var v = a[i++]; return v == null ? '' : v; });
	};
}
var src = fs.readFileSync(process.argv[2], 'utf8');
src = src.replace('return view.extend({', 'var __def = view.extend({');
src += '\nreturn { compassState: compassState, buildCpuNpuCompassSVG: buildCpuNpuCompassSVG, buildLatencySVG: buildLatencySVG, buildWifiBandSVG: buildWifiBandSVG };\n';
var fn = new Function('view', 'poll', 'rpc', 'ui', 'E', 'L', 'dom', '_', src);
var mod = fn(
	{ extend: function(x) { return x; } },
	{ add: function() {} },
	{ declare: function() { return function() { return Promise.resolve({}); }; } },
	{}, function() {}, function(f) { return f; }, {},
	function(s) { return s; }
);
function fail(msg) { console.error(msg); process.exit(1); }
function has(text, needle, label) { if (text.indexOf(needle) < 0) fail(label + ': missing ' + needle); }

var st = { cpu_hw_freq: 1200000, cpu_min_freq: 500000, cpu_max_freq: 1400000, pll_freq_mhz: 1200, cpu_governor: 'schedutil' };
var ppe = { bnd: { total: 42, band_bnd: [8, 18, 16] }, unb: { total: 4, band_unb: [1, 2, 1] } };
var ti = { ple_free: 1250000 };
var jitter = { last_ping: 12.4, jitter: 0.8, samples: 60, target: '223.5.5.5', available: true };
var cs = mod.compassState({ npu_active: true, hw_offload_enabled: true, cpu_pct: 37, wan_mbps: 842 }, {}, jitter, {}, {}, {}, 'router');

// CPU/NPU: one clockwise load dial, threshold zones, no dual-ring labels
var cpu = mod.buildCpuNpuCompassSVG(cs, ppe, st, ti);
has(cpu, 'CPU Load', 'CPU dial title');
has(cpu, '<tspan font-size="27">37</tspan>', 'CPU load value');
has(cpu, 'A 80 80 0 1 1', 'CPU 270-degree clockwise arc');
has(cpu, '1200 MHz', 'CPU frequency');
has(cpu, 'HW ACCELERATED', 'CPU NPU status');
has(cpu, 'Offload 91%', 'CPU offload');
has(cpu, 'PLE 1.3M', 'CPU PLE');
if (cpu.split('<line').length - 1 !== 21) fail('CPU dial should have 21 scale ticks');
if (cpu.indexOf('◄') >= 0 || cpu.indexOf('FREQ') >= 0 || cpu.indexOf('f-cn-cpu') >= 0)
	fail('CPU dial still contains old dual-ring/filter markup');
if (cpu.indexOf('#00cc44') < 0 || cpu.indexOf('#f5a623') < 0 || cpu.indexOf('#d0021b') < 0)
	fail('CPU dial is missing threshold zone colors');

// WAN latency replaces the quadrant compass
var lat = mod.buildLatencySVG(cs, jitter, ppe, ti);
has(lat, 'WAN Latency', 'latency dial title');
has(lat, '<tspan font-size="26">12.4</tspan>', 'latency value');
has(lat, '>Good<', 'latency status');
has(lat, '223.5.5.5', 'latency target');
['>0<', '>60<', '>120<'].forEach(function(s) { has(lat, s, 'latency scale label ' + s); });
['NPU PATH', 'HW BUFFER', 'INTEGRITY', 'cp-tacho', 'cp-arc-npu', 'cp-needle'].forEach(function(s) {
	if (lat.indexOf(s) >= 0) fail('latency dial still duplicates compass content: ' + s);
});
has(lat, 'A 80 80 0 1 1', 'latency 270-degree clockwise arc');
var csSlow = mod.compassState({}, {}, { last_ping: 110, jitter: 4, samples: 60, target: '1.1.1.1', available: true }, {}, {}, {}, 'router');
var latSlow = mod.buildLatencySVG(csSlow, { last_ping: 110, jitter: 4, samples: 60, target: '1.1.1.1', available: true }, ppe, ti);
has(latSlow, '>Poor<', 'slow latency status');
has(latSlow, '#d0021b', 'slow latency threshold color');
var latNA = mod.buildLatencySVG({ latMs: 0, latColor: '#888' }, { available: false, jitter: 0, samples: 0, target: '223.5.5.5' }, ppe, ti);
has(latNA, '>N/A<', 'unavailable latency');
var latEsc = mod.buildLatencySVG(cs, { last_ping: 12.4, jitter: 0.8, samples: 60, target: '<1.2.3.4>', available: true }, ppe, ti);
has(latEsc, '&lt;1.2.3.4&gt;', 'latency target escaping');

// Wi-Fi: clockwise effective-throughput dial + horizontal retry bar
var ws0 = { band: 0, stations: 3, avg_exp_throughput: 120, retry_pct: 8.4, avg_signal: -58 };
var w0 = mod.buildWifiBandSVG(0, ws0, 'npu', ppe);
has(w0, '>2G<', 'WiFi band title');
has(w0, 'Mbps', 'WiFi unit');
has(w0, 'Effective rate', 'WiFi effective rate label');
has(w0, 'MAX 688', 'WiFi max scale');
has(w0, 'Retry rate: 8.4%', 'WiFi retry label');
has(w0, 'fill="var(--soc-bar-track)"', 'WiFi retry bar track');
has(w0, 'width="7.7"', 'WiFi retry bar fill width');
has(w0, '#4caf50', 'WiFi normal retry color');
has(w0, '3 clients', 'WiFi client count');
has(w0, '-58 dBm', 'WiFi signal');
has(w0, 'BND 8', 'WiFi BND flows');
has(w0, 'UNB 1', 'WiFi UNB flows');
if (w0.split('<line').length - 1 !== 21) fail('WiFi dial should have 21 scale ticks');
if (w0.indexOf('◄') >= 0 || w0.indexOf('f-wifi-rty') >= 0 || w0.indexOf('f-wifi-tx') >= 0)
	fail('WiFi dial still contains old dual-ring/filter markup');
if (w0.indexOf('<rect x="104" y="167" width="92" height="7"') < 0)
	fail('WiFi retry bar is not a horizontal bar');
var wAmber = mod.buildWifiBandSVG(1, { band: 1, stations: 2, avg_exp_throughput: 500, retry_pct: 28.7, avg_signal: -63 }, 'npu', ppe);
has(wAmber, '#ff9800', 'WiFi amber retry color');
var wRed = mod.buildWifiBandSVG(1, { band: 1, stations: 2, avg_exp_throughput: 500, retry_pct: 60, avg_signal: -63 }, 'npu', ppe);
has(wRed, '#f44336', 'WiFi red retry color');
var wEmpty = mod.buildWifiBandSVG(2, { band: 2, stations: 0 }, 'npu', ppe);
has(wEmpty, '>6G<', 'empty WiFi band title');
has(wEmpty, 'NO CLIENTS', 'empty WiFi band placeholder');
has(wEmpty, 'MAX 11529 Mbps', 'empty WiFi band capacity');
has(wEmpty, '—', 'empty WiFi band idle reading');
has(wEmpty, 'A 80 80 0 1 1', 'empty WiFi band dial frame');
has(wEmpty, 'y="219"', 'empty WiFi band flow footer');
if (wEmpty.indexOf('Retry rate') >= 0 || wEmpty.indexOf('height="7"') >= 0)
	fail('empty WiFi band renders live retry bar: ' + wEmpty);
if (wEmpty.split('<line').length - 1 < 20)
	fail('empty WiFi band dial frame is missing ticks: ' + wEmpty);
var wMesh = mod.buildWifiBandSVG(2, { band: 2, mode: 'mesh', stations: 2, avg_exp_throughput: 921.3, retry_pct: 11, avg_signal: -69 }, 'npu', ppe);
has(wMesh, '6G · MESH POINT', 'mesh WiFi band title');
has(wMesh, '2 peers', 'mesh peer count');
has(wMesh, '-69 dBm', 'mesh peer signal');
has(wMesh, '>820<', 'mesh effective throughput');
if (wMesh.indexOf('%d peers') >= 0 || wMesh.indexOf(' clients') >= 0)
	fail('mesh band still labels clients: ' + wMesh);
var wMeshIdle = mod.buildWifiBandSVG(2, { band: 2, mode: 'mesh', stations: 0 }, 'npu', ppe);
has(wMeshIdle, '6G · MESH POINT', 'idle mesh band title');
has(wMeshIdle, 'NO PEERS', 'idle mesh band placeholder');
if (wMeshIdle.indexOf('NO CLIENTS') >= 0)
	fail('idle mesh band still says NO CLIENTS: ' + wMeshIdle);
console.log('ok');
NODE
if node "$WORK/gauge-test.js" "$VIEWS/flowsense.js" >/dev/null 2>"$WORK/gauge-test.err"; then
	ok "FlowSense dials use one clockwise metric each, a latency dial and a retry bar"
else
	bad "FlowSense dials use one clockwise metric each, a latency dial and a retry bar" \
		"$(head -3 "$WORK/gauge-test.err")"
fi

# --------------------------------------------------------------------------
head_ "Menu and ACL descriptors"

MENU="$SRC/root/usr/share/luci/menu.d/luci-app-airoha-manager.json"
ACL="$SRC/root/usr/share/rpcd/acl.d/luci-app-airoha-manager.json"

for f in "$MENU" "$ACL"; do
	if python3 -m json.tool "$f" >/dev/null 2>&1; then ok "$(basename "$f") parses"
	else bad "$(basename "$f") parses"; fi
done

# Every "view" action must resolve to a file that ships. A view path is
# relative to htdocs/luci-static/resources/view/.
for p in $(jq_ '" ".join(v["action"]["path"] for v in d.values() if v.get("action",{}).get("type")=="view")' < "$MENU"); do
	if [ -f "$SRC/htdocs/luci-static/resources/view/$p.js" ]; then ok "menu view $p exists"
	else bad "menu view $p exists"; fi
done

# Five view nodes: the three leaf tabs and the two halves of Fan Control. The
# Fan Control node itself is a firstchild, so it carries no view.
chk "menu declares 5 views" "5" "$(jq_ 'sum(1 for v in d.values() if v.get("action",{}).get("type")=="view")' < "$MENU")"

# The whole menu lives under System, not Services.
chk "no menu nodes remain under admin/services" "0" \
	"$(jq_ 'sum(1 for k in d if k.startswith("admin/services/"))' < "$MENU")"
chk "every menu node lives under admin/system/airoha-manager" "" \
	"$(jq_ '" ".join(k for k in d if not k.startswith("admin/system/airoha-manager"))' < "$MENU")"
chk "menu declares 7 nodes" "7" "$(jq_ 'len(d)' < "$MENU")"

# The four top-level tabs (the Fan Control sub-tabs are counted separately:
# the direct children of the menu root, then the children one level below it).
# Fan Control itself is a firstchild node, so it carries no view.
chk "fan node is a firstchild" "firstchild" \
	"$(jq_ 'd["admin/system/airoha-manager/fan"]["action"]["type"]' < "$MENU")"

# The four top-level titles are the ones the spec fixes, in the order the menu
# shows them (the "order" field, not the node name).
chk "menu tab order and titles" \
	"NPU Status|FlowSense|Fan Control|LED Control" \
	"$(jq_ '"|".join(d[k]["title"] for k in sorted([k for k in d if k.startswith("admin/system/airoha-manager/") and k.count("/") == 3], key=lambda k: d[k]["order"]))' < "$MENU")"

chk "fan sub-tab order and titles" \
	"Status|Settings" \
	"$(jq_ '"|".join(d[k]["title"] for k in sorted([k for k in d if k.startswith("admin/system/airoha-manager/fan/") and k.count("/") == 4], key=lambda k: d[k]["order"]))' < "$MENU")"

# The two sub-tabs must resolve to the two halves of the old single view.
chk "fan sub-tab view paths" \
	"airoha_manager/fan_status|airoha_manager/fan_settings" \
	"$(jq_ '"|".join(d[k]["action"]["path"] for k in sorted([k for k in d if k.startswith("admin/system/airoha-manager/fan/")], key=lambda k: d[k]["order"]))' < "$MENU")"

chk "LED tab view path and order" "airoha_manager/led_control|4" \
	"$(jq_ 'd["admin/system/airoha-manager/led"]["action"]["path"] + "|" + str(d["admin/system/airoha-manager/led"]["order"])' < "$MENU")"

# Every method the ACL grants must be one the backend declares. A grant for a
# method that does not exist is a silently dead permission; a method with no
# grant is a 403 in the browser.
printf '%s' "$methods" | tr ' ' '\n' | sort > "$WORK/backend.methods"
{
	jq_ '" ".join(d["luci-app-airoha-manager"]["read"]["ubus"]["luci.airoha_manager"])' < "$ACL"
	jq_ '" ".join(d["luci-app-airoha-manager"]["write"]["ubus"]["luci.airoha_manager"])' < "$ACL"
} | tr ' ' '\n' | sort -u > "$WORK/acl.methods"

extra=$(comm -23 "$WORK/acl.methods" "$WORK/backend.methods" | tr '\n' ' ')
chk "ACL grants no method the backend lacks" "" "$extra"

ungranted=$(comm -13 "$WORK/acl.methods" "$WORK/backend.methods" | tr '\n' ' ')
chk "every backend method is granted read or write" "" "$ungranted"

chk "ACL registers both uci configs" "fan ledcontrol npu-monitor" \
	"$(jq_ '" ".join(sorted(d["luci-app-airoha-manager"]["read"]["uci"]))' < "$ACL")"

chk "ACL write uci configs" "fan ledcontrol npu-monitor" \
	"$(jq_ '" ".join(sorted(d["luci-app-airoha-manager"]["write"]["uci"]))' < "$ACL")"

chk "ACL read rc.list for the LED view" "list" \
	"$(jq_ '" ".join(d["luci-app-airoha-manager"]["read"]["ubus"]["rc"])' < "$ACL")"
chk "ACL write rc.init for the LED view" "init" \
	"$(jq_ '" ".join(d["luci-app-airoha-manager"]["write"]["ubus"]["rc"])' < "$ACL")"

# --------------------------------------------------------------------------
head_ "i18n"

if node "$SRC/tools/check-i18n.js" > "$WORK/i18n.log" 2>&1; then
	ok "tools/check-i18n.js: sources, .pot and .po agree"
else
	bad "tools/check-i18n.js" "$(tail -5 "$WORK/i18n.log")"
fi

POT="$SRC/po/templates/luci-app-airoha-manager.pot"
PO="$SRC/po/zh_Hans/luci-app-airoha-manager.po"

npot=$(grep -c '^msgid "' "$POT"); npot=$((npot-1))   # minus the header entry
npo=$(grep -c '^msgid "' "$PO"); npo=$((npo-1))
chk ".pot entry count matches .po" "$npot" "$npo"

empty=$(grep -c '^msgstr ""$' "$PO"); empty=$((empty-1))  # minus the header
chk "every .po entry is translated" "0" "$empty"

# The titles the spec fixes by name, plus the two Fan Control sub-tabs and the
# conflict-alert strings. The alerts matter because the rpcd backend composes
# them in English, so the scanner only ever sees them through the literals the
# FlowSense view now carries; pin the reported one end to end.
for pair in 'Airoha Manager|Airoha管理中心' 'NPU Status|NPU状态' \
            'FlowSense|流程传感器' 'Fan Control|风扇控制' \
            'LED Control|灯光控制' \
            'Turn the device status LEDs and the network port LEDs on or off independently.|可分别打开或关闭设备指示灯与网口指示灯。' \
            'Global Settings|全局设置' \
            'Enable Status LEDs|启用设备指示灯' \
            'Controls the device status LEDs, such as the power, Wi-Fi or USB indicators.|控制设备指示灯，例如电源、Wi-Fi、USB 等指示灯。' \
            'Enable Network Port LEDs|启用网口指示灯' \
            'Controls the network port LEDs, identified by "wan", "lan", "port", "eth", "sw" or "gphy" in their name. Wi-Fi LEDs are status LEDs.|控制网口指示灯，即名称中包含 "wan"、"lan"、"port"、"eth"、"sw" 或 "gphy" 的 LED；Wi-Fi 指示灯属于设备指示灯。' \
            'Failed to apply the LED settings: %s|应用 LED 设置失败：%s' \
            'Status|状态' 'Settings|设置' \
            'Ghost Shaper Active|CAKE 整形器被绕过' \
            'Physical Bottleneck|物理层瓶颈' \
            'NPU Bypass Detected|检测到 NPU 旁路' \
            'HW offload is enabled but ISP latency is high. Latency management may be skipped by hardware acceleration.|已启用硬件卸载，但 ISP 延迟偏高。硬件加速可能会跳过延迟管理。' \
            'WAN Latency|WAN 延迟'; do
	id=${pair%%|*}; want=${pair##*|}
	got=$(python3 - "$PO" "$id" <<'PY'
import json, re, sys
po = open(sys.argv[1], encoding='utf-8').read().split('\n')
key = json.dumps(sys.argv[2], ensure_ascii=False)
for i, l in enumerate(po):
    if l == 'msgid ' + key:
        m = re.match(r'^msgstr "(.*)"$', po[i+1])
        if m:
            print(json.loads('"' + m.group(1) + '"'))
        else:
            print('')
        break
PY
)
	chk "zh_Hans \"$id\" -> \"$want\"" "$want" "$got"
done

PO2LMO="$SDK/staging_dir/hostpkg/bin/po2lmo"
if [ -x "$PO2LMO" ]; then
	if "$PO2LMO" "$PO" "$WORK/zh-cn.lmo" >/dev/null 2>&1 && [ -s "$WORK/zh-cn.lmo" ]; then
		ok "po2lmo compiles the zh_Hans catalog ($(stat -c %s "$WORK/zh-cn.lmo") bytes)"
		if strings -e S "$WORK/zh-cn.lmo" | grep -q 'Airoha管理中心'; then
			ok "compiled catalog carries the translated menu title"
		else
			bad "compiled catalog carries the translated menu title"
		fi
	else
		bad "po2lmo compiles the zh_Hans catalog"
	fi
else
	skip_ "no po2lmo at $PO2LMO"
fi

# --------------------------------------------------------------------------
# Artifact: unpack the package the SDK actually produced and check what will
# land on the device. Skipped when the package has not been built, and when
# the one on disk is not the version this tree builds.
head_ "Artifact: built package contents"

APKBIN="$SDK/staging_dir/host/bin/apk"
I18N=$(ls -t "$SDK"/bin/packages/*/base/luci-i18n-airoha-manager-zh-cn-*.apk 2>/dev/null | head -1)

# bin/packages keeps every build it has produced -- an old build sitting next
# to the fresh one -- and "ls | head -1" takes whichever name sorts first,
# which is the oldest version, so these checks used to unpack a package that
# predates the source tree and report PASS for it. Take the newest build whose
# own metadata carries the version this Makefile would produce, read out of
# the package rather than off the filename, and skip when there is none.
want="$(sed -n 's/^PKG_VERSION:=\(.*\)$/\1/p' "$MAKEFILE")"
APK=""
if [ -x "$APKBIN" ]; then
	for f in $(ls -t "$SDK"/bin/packages/*/base/luci-app-airoha-manager-*.apk 2>/dev/null); do
		if [ "$("$APKBIN" adbdump "$f" 2>/dev/null | sed -n 's/^  version: //p' | head -1)" = "$want" ]; then
			APK="$f"
			break
		fi
	done
fi

if [ ! -x "$APKBIN" ]; then
	skip_ "no host apk tool at $APKBIN"
elif [ -z "$APK" ]; then
	skip_ "no $want package in bin/packages (rebuild it first)"
else
	ok "found $(basename "$APK")"
	EXT="$WORK/extract"
	mkdir -p "$EXT"
	"$APKBIN" --allow-untrusted extract --no-chown --destination "$EXT" "$APK" >/dev/null 2>&1

	for f in etc/init.d/fan etc/init.d/ledcontrol etc/init.d/npu-jitter \
	         etc/init.d/airoha-manager-offload \
	         etc/hotplug.d/iface/99-airoha-manager-offload \
	         usr/libexec/npu-jitter-daemon \
	         usr/libexec/rpcd/luci.airoha_manager etc/uci-defaults/30-luci-app-airoha-manager; do
		chk "packaged $f is 755" "755" "$(stat -c '%a' "$EXT/$f" 2>/dev/null)"
	done
	for f in etc/config/fan etc/config/ledcontrol etc/config/npu-monitor \
	         www/luci-static/resources/view/airoha_manager/npu.js \
	         www/luci-static/resources/view/airoha_manager/flowsense.js \
	         www/luci-static/resources/view/airoha_manager/fan_status.js \
	         www/luci-static/resources/view/airoha_manager/fan_settings.js \
	         www/luci-static/resources/view/airoha_manager/led_control.js \
	         www/luci-static/resources/airoha_manager/ui.js; do
		chk "packaged $f is 644" "644" "$(stat -c '%a' "$EXT/$f" 2>/dev/null)"
	done

	cf="$EXT/lib/apk/packages/luci-app-airoha-manager.conffiles"
	for c in /etc/config/fan /etc/config/ledcontrol /etc/config/npu-monitor; do
		if [ -f "$cf" ] && grep -qx "$c" "$cf"; then ok "$c is registered as a conffile"
		else bad "$c is registered as a conffile" "$(cat "$cf" 2>/dev/null)"; fi
	done

	# postinst/prerm are folded into the generated maintainer scripts.
	dump=$("$APKBIN" adbdump "$APK" 2>/dev/null)
	for cmd in 'fan enable' 'fan start' 'ledcontrol enable' 'ledcontrol start' \
	           'npu-jitter enable' 'npu-jitter start' \
	           'airoha-manager-offload enable' 'airoha-manager-offload start' \
	           'rpcd reload'; do
		if printf '%s' "$dump" | grep -q "$cmd"; then ok "post-install runs: $cmd"
		else bad "post-install runs: $cmd"; fi
	done
	if printf '%s' "$dump" | grep -q 'airoha_fan'; then
		ok "post-install disables the conflicting airoha_fan service"
	else
		bad "post-install disables the conflicting airoha_fan service"
	fi

	# The chmod must precede the first exec of the init scripts, or a device
	# upgrading from the broken build still fails with "Permission denied".
	line_chmod=$(printf '%s' "$dump" | grep -n 'chmod 0755 /etc/init.d/fan' | head -1 | cut -d: -f1)
	line_exec=$(printf '%s' "$dump" | grep -n 'fan enable' | head -1 | cut -d: -f1)
	if [ -n "$line_chmod" ] && [ -n "$line_exec" ] && [ "$line_chmod" -lt "$line_exec" ]; then
		ok "post-install chmods the executables before executing them"
	else
		bad "post-install chmods the executables before executing them" \
			"chmod at ${line_chmod:-none}, exec at ${line_exec:-none}"
	fi
	chmod_cmd=$(printf '%s' "$dump" | sed -n '/chmod 0755 \/etc\/init\.d\/fan/,/2>\/dev\/null/p')
	for f in /etc/init.d/fan /etc/init.d/ledcontrol /etc/init.d/npu-jitter \
	         /etc/init.d/airoha-manager-offload \
	         /etc/hotplug.d/iface/99-airoha-manager-offload \
	         /usr/libexec/npu-jitter-daemon /usr/libexec/rpcd/luci.airoha_manager; do
		if printf '%s' "$chmod_cmd" | grep -q -- "$f"; then ok "post-install chmod covers $f"
		else bad "post-install chmod covers $f"; fi
	done

	for cmd in 'fan stop' 'fan disable' 'ledcontrol stop' 'ledcontrol disable' \
	           'npu-jitter stop' 'npu-jitter disable' \
	           'airoha-manager-offload disable'; do
		if printf '%s' "$dump" | grep -q "$cmd"; then ok "pre-deinstall runs: $cmd"
		else bad "pre-deinstall runs: $cmd"; fi
	done

	# post-deinstall: config cleanup and forcing a logout by destroying the
	# rpcd sessions before reloading rpcd.
	dep=$(printf '%s' "$dump" | awk '/^  post-deinstall: \|/{f=1;next} /^  [a-z-]+: \|/{f=0} f')
	if printf '%s' "$dep" | grep -q 'rm -f /etc/config/fan /etc/config/ledcontrol /etc/config/npu-monitor'; then
		ok "post-deinstall removes the package config files"
	else
		bad "post-deinstall removes the package config files" "$dep"
	fi
	if printf '%s' "$dep" | grep -q 'ubus call session list' && \
	   printf '%s' "$dep" | grep -q 'ubus call session destroy'; then
		ok "post-deinstall destroys active LuCI sessions"
	else
		bad "post-deinstall destroys active LuCI sessions" "$dep"
	fi
	last_destroy=$(printf '%s' "$dep" | grep -n 'session destroy' | tail -1 | cut -d: -f1)
	line_reload=$(printf '%s' "$dep" | grep -n '/etc/init.d/rpcd reload' | head -1 | cut -d: -f1)
	if [ -n "$last_destroy" ] && [ -n "$line_reload" ] && [ "$last_destroy" -lt "$line_reload" ]; then
		ok "post-deinstall reloads rpcd after destroying sessions"
	else
		bad "post-deinstall reloads rpcd after destroying sessions" \
			"destroy at ${last_destroy:-none}, reload at ${line_reload:-none}"
	fi

	dep=$(printf '%s' "$dump" | grep -A4 '^  depends:' | grep -c 'TARGET_airoha')
	chk "built package carries no @TARGET_airoha runtime dep (build-time only)" "0" "$dep"

	# The i18n package is built from po/ alone; luci.mk names it after the
	# LC alias, so the file must be luci-app-airoha-manager.zh-cn.lmo.
	if [ -z "$I18N" ]; then
		bad "luci-i18n-airoha-manager-zh-cn was built"
	else
		ok "found $(basename "$I18N")"
		IEXT="$WORK/i18n-extract"
		mkdir -p "$IEXT"
		"$APKBIN" --allow-untrusted extract --no-chown --destination "$IEXT" "$I18N" >/dev/null 2>&1
		lmo="$IEXT/usr/lib/lua/luci/i18n/luci-app-airoha-manager.zh-cn.lmo"
		if [ -s "$lmo" ]; then ok "i18n package ships luci-app-airoha-manager.zh-cn.lmo"
		else bad "i18n package ships luci-app-airoha-manager.zh-cn.lmo" "$(find "$IEXT" -type f | head)"; fi
	fi
fi

# --------------------------------------------------------------------------
head_ "Result"
printf '  %d passed, %d failed, %d skipped\n\n' "$pass" "$fail" "$skip"
[ "$fail" -eq 0 ]

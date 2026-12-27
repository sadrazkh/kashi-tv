#!/usr/bin/env bash
# Kashi's relay on a server of your own. The name must already lead to the server (an A record).
#
#   sudo bash start.sh tv.example.com               with Docker where it is there and works, else without it
#   sudo bash start.sh --no-docker tv.example.com   without it in any case (Debian 12, Ubuntu 24.04 or newer)
#   sudo bash start.sh                              after unpacking a newer version: the name and the key stay
#   sudo bash start.sh --remove                     takes it all away
#
# It lives in /opt/kashi-relay; the key is in .env there, which only root reads.
set -euo pipefail

home=/opt/kashi-relay units=/etc/systemd/system port=8797
here="$(cd "$(dirname "$0")" && pwd)"

say() { printf '%s\n' "$@"; }
stop() { { echo; say "$@"; } >&2; exit 1; }
usage() { stop 'اسم رله را جلویش بنویس، مثل این:' '  sudo bash start.sh tv.example.com'; }

way='' remove='' domain=''
for a in "$@"; do
  case "$a" in
    --no-docker) way=plain ;;
    --remove) remove=1 ;;
    -*) usage ;;
    *) domain="${a#http*://}"; domain="${domain%%/*}"; domain="${domain,,}" ;;
  esac
done
[ "$(id -u)" = 0 ] || stop 'این کار دسترسی root می‌خواهد. با sudo بزن:' "  sudo bash start.sh $*"

# ---- what is here already

kept() { sed -n "s/^$1=//p" "$home/.env" "$here/.env" 2>/dev/null | head -n1 || true; }
containers() { docker ps "$@" -q --filter label=com.docker.compose.project=kashi-relay 2>/dev/null || true; }
wanted() { sed -n 's/^ *image: *//p' "$here/docker-compose.yml" | paste -sd' '; }
ours() { systemctl is-active -q kashi-caddy 2>/dev/null || [ -n "$(containers)" ]; }

docker_off() {
  [ -n "$(containers -a)" ] || return 0
  (cd "$here" && DOMAIN=- RELAY_KEY=- docker compose -p kashi-relay down --volumes --remove-orphans)
}
plain_off() {
  [ -e "$units/kashi-relay.service" ] || return 0
  systemctl disable --now kashi-caddy kashi-relay || true
  rm -f "$units"/kashi-{caddy,relay}.service
  systemctl daemon-reload
  rm -rf /var/lib/private/kashi-caddy /var/lib/kashi-caddy
}

if [ -n "$remove" ]; then
  left=()
  if [ -n "$(containers -a)" ]; then left+=("  docker image rm $(wanted)"); fi
  if [ -e "$units/kashi-relay.service" ]; then left+=('  apt purge nodejs caddy'); fi
  docker_off; plain_off
  rm -rf "$home" "$here/.env"
  say '' 'رله از این سرور پاک شد، کلیدش هم.'
  if [ -n "${left[*]}" ]; then say 'برنامه‌هایی که با آن‌ها کار می‌کرد مانده‌اند. اگر برای کار دیگری لازمشان نداری:' "${left[@]}"; fi
  exit 0
fi

# ---- everything that can be wrong, before anything is changed

domain="${domain:-$(kept DOMAIN)}"
[[ "$domain" =~ ^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$ ]] || usage

name_leads_here() {
  local mine known theirs a
  mine="$(hostname -I | tr ' ' '\n')"
  # none where the provider keeps the public address to itself: then only the certificate can tell
  known="$(grep -v : <<<"$mine" | grep -Ev '^$|^(10|127|169\.254|192\.168|172\.(1[6-9]|2[0-9]|3[01])|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7]))\.' | head -n1 || true)"
  theirs="$(getent ahosts "$domain" | awk '{ print $1 }' | sort -u || true)"
  [ -n "$theirs" ] || stop "اسم $domain هنوز به هیچ سروری نمی‌رسد." \
    "جایی که دامنه را مدیریت می‌کنی، یک رکورد A با همین اسم بساز و نشانی این سرور را در آن بنویس${known:+:}" ${known:+"  $known"} \
    'چند دقیقه بعد دوباره همین فرمان را بزن.'
  for a in $theirs; do
    if grep -qxF -- "$a" <<<"$mine"; then continue; fi
    case "$a" in
      127.*|::1) continue ;;            # its own name, out of /etc/hosts
      *:*) ;;
      *) [ -n "$known" ] || continue ;;
    esac
    stop "اسم $domain به سرور دیگری می‌رسد: $a" "نشانی این سرور${known:+ $known} باید در رکورد دامنه باشد (A، و اگر AAAA داری آن هم)." \
      'اگر دامنه پشت ابر آروان یا Cloudflare است، ابر را برای این اسم خاموش کن.' 'چند دقیقه بعد دوباره همین فرمان را بزن.'
  done
}
ports_are_free() {
  local by first
  by="$(ss -Hltnp '( sport = :80 or sport = :443 )' 2>/dev/null || true; ss -Hlunp 'sport = :443' 2>/dev/null || true)"
  [ -n "$by" ] || return 0
  by="$(grep -o '(("[^"]*"' <<<"$by" | cut -d'"' -f2 | sort -u || true)"
  first="$(head -n1 <<<"$by")"
  first="systemctl disable --now ${first:-…}"
  if [[ "$by" == *docker-proxy* ]]; then first='docker ps    (ببین کدام است؛ با docker stop خاموش می‌شود)'; fi
  stop "پورت ۸۰ یا ۴۴۳ این سرور دست برنامه‌ی دیگری است: ${by//$'\n'/ }" 'رله هر دو را لازم دارد. اگر آن برنامه را نمی‌خواهی، خاموشش کن و دوباره این فرمان را بزن:' \
    "  $first" 'اگر می‌خواهی بماند، «اگر وب‌سرور دیگری داری» را در راهنما ببین.'
}
# what runs now has passed these once, and must be able to be renewed on a day without the outside world
if ! ours; then ports_are_free; fi
if [[ "$domain" != *.localhost ]] && { [ "$domain" != "$(kept DOMAIN)" ] || ! ours; }; then name_leads_here; fi

# Docker Hub refuses servers in Iran; what was fetched before, or comes by a mirror, will do
images() {
  local i
  for i in $(wanted); do
    timeout 600 docker pull -q "$i" >/dev/null || docker image inspect "$i" >/dev/null 2>&1 || return 1
  done
}
docker_works() { [[ "$(command -v docker)" != /snap/* ]] && docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; }  # a snap sees nothing of /opt
hub=''
if [ -z "$way" ]; then
  way=plain
  if [ ! -e "$units/kashi-relay.service" ] && docker_works; then
    say 'برنامه‌ها را از Docker Hub می‌گیرم…'
    if images; then way=docker; else hub=1; say 'Docker Hub به این سرور جواب نداد. بدون Docker ادامه می‌دهم.'; fi
  fi
fi

here_already() { [ -x /usr/bin/caddy ] && /usr/bin/node -e 'process.exit(parseInt(process.versions.node) < 18 ? 1 : 0)' 2>/dev/null; }
offered() { LC_ALL=C apt-cache policy "$1" 2>/dev/null | sed -nE 's/^ *Candidate: *([0-9]+:)?([0-9]+).*/\2/p'; }
if [ "$way" = plain ] && ! here_already; then
  system="$(. /etc/os-release 2>/dev/null && echo "${PRETTY_NAME:-}" || true)"; advice=()
  if command -v apt-get >/dev/null && [ -d /run/systemd/system ]; then
    say 'فهرست برنامه‌های سرور را تازه می‌کنم…'
    # a server just made is often updating itself, and holds this for a while
    for i in 1 2 3; do apt-get update -qq && break; sleep 10; done
    node="$(offered nodejs)" caddy="$(offered caddy)"
  fi
  if [ "${node:-0}" -lt 18 ] || [ -z "${caddy:-}" ]; then
    if [ -n "$hub" ]; then advice=('یا برای Docker یک آینه‌ی Docker Hub بگذار (نشانی‌اش را از شرکت سرورت بپرس، جایش /etc/docker/daemon.json است) و دوباره همین فرمان را بزن.')
    elif [ -n "$(offered docker-compose-v2)" ] && ! docker_works; then advice=('یا Docker را نصب کن و دوباره همین فرمان را بزن:' '  apt install docker.io docker-compose-v2'); fi
    stop "این سرور (${system:-ناشناس}) برنامه‌های لازم رله را ندارد: Node 18 و Caddy." \
      'آسان‌ترین راه: سرور را در پنل شرکتش با Debian 12 یا Ubuntu 24.04 (یا تازه‌تر) از نو نصب کن.' "${advice[@]}"
  fi
fi

# ---- from here on the server is changed

lay_down() {
  local key; key="$(kept RELAY_KEY)"
  [ -n "$key" ] || key="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  install -d -m 755 "$home"
  if [ "$here" != "$home" ]; then
    rm -rf "$home/web"
    rm -f "$home/version"
    cp -r "$here"/{server.js,web,Caddyfile,docker-compose.yml,start.sh} "$home/"
    if [ -f "$here/version" ]; then cp "$here/version" "$home/"; fi
  fi
  # Docker would make a folder of a file that is not there
  [ -f "$home/version" ] || : > "$home/version"
  chmod -R u=rwX,go=rX "$home"/{server.js,version,web,Caddyfile,docker-compose.yml,start.sh}
  # closed before the key is in it, and by chmod: where /opt has an access list of its own, umask is not asked
  : > "$home/.env.new"; chmod 600 "$home/.env.new"
  printf 'DOMAIN=%s\nRELAY_KEY=%s\n' "$domain" "$key" > "$home/.env.new"
  mv "$home/.env.new" "$home/.env"
  if [ "$here" != "$home" ]; then rm -f "$here/.env"; fi        # where it was before 0.4
}
docker_on() {
  lay_down
  (cd "$home" && docker compose -p kashi-relay up -d --remove-orphans --force-recreate) ||
    stop 'Docker نتوانست رله را راه بیندازد؛ علتش بالاتر نوشته شده. بدون Docker امتحان کن:' "  sudo bash start.sh --no-docker $domain"
}
plain_on() {
  local fresh=''
  if ! here_already; then
    [ -x /usr/bin/caddy ] || fresh=1
    say 'nodejs و caddy را نصب می‌کنم…'
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq -o DPkg::Lock::Timeout=300 --no-install-recommends nodejs caddy ca-certificates >/dev/null ||
      stop 'نصب نشد؛ علتش بالاتر نوشته شده. اینترنت و مخزن apt سرور را ببین و دوباره همین فرمان را بزن.'
    # the package starts a web server of its own at once, on our ports
    if [ -n "$fresh" ]; then systemctl disable --now caddy 2>/dev/null || true; fi
  fi
  docker_off
  lay_down
  cat > "$units/kashi-relay.service" <<UNIT
[Unit]
Description=Kashi relay
After=network.target
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/bin/node $home/server.js
EnvironmentFile=$home/.env
Environment=HOST=127.0.0.1 PORT=$port UDP_PORT=443
DynamicUser=yes
AmbientCapabilities=CAP_NET_BIND_SERVICE
ProtectHome=yes
PrivateDevices=yes
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT
  cat > "$units/kashi-caddy.service" <<UNIT
[Unit]
Description=Kashi relay, its https (Caddy)
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/bin/caddy run --config $home/Caddyfile
Environment=DOMAIN=$domain RELAY=127.0.0.1:$port
Environment=HOME=/var/lib/kashi-caddy XDG_DATA_HOME=/var/lib/kashi-caddy XDG_CONFIG_HOME=/var/lib/kashi-caddy
StateDirectory=kashi-caddy
DynamicUser=yes
AmbientCapabilities=CAP_NET_BIND_SERVICE
ProtectHome=yes
PrivateDevices=yes
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable -q kashi-relay kashi-caddy
  systemctl restart kashi-relay kashi-caddy
}
"${way}_on"

# ---- does it answer? A good certificate says too that the name leads here from outside

# asked on the server itself: many cannot reach their own public address
ask='const [, host, name] = process.argv;
  require("https").get({ host, servername: name, headers: { Host: name }, timeout: 8000, rejectUnauthorized: !name.endsWith(".localhost") }, (r) => {
    let t = ""; r.on("data", (d) => { t += d; }); r.on("end", () => { console.log(t === "Kashi relay" ? "ok" : "status " + r.statusCode); });
  }).on("timeout", function () { this.destroy(new Error("timeout")); }).on("error", (e) => console.log(e.code || e.message));'
answer() {
  if [ "$way" = docker ]; then (cd "$home" && docker compose -p kashi-relay exec -T relay node -e "$ask" caddy "$domain") 2>&1 | tail -n1 || true
  else /usr/bin/node -e "$ask" 127.0.0.1 "$domain" 2>&1 | tail -n1 || true; fi
}
logs() {  # caddy or relay
  if [ "$way" = docker ]; then (cd "$home" && docker compose -p kashi-relay logs --no-color --no-log-prefix --since 5m "$1") 2>&1
  else journalctl -u "kashi-$1" -o cat --since -5min --no-pager; fi || true
}

say 'گواهی https را می‌گیرم؛ تا دو دقیقه صبر کن…'
end=$((SECONDS + 120))
until got="$(answer)"; [ "$got" = ok ]; do
  if [ "$SECONDS" -gt "$end" ]; then
    log="$(logs caddy)"
    has() { grep -qE "$1" <<<"$log"; }
    if [[ "$got" == status* ]]; then why=('https کار می‌کند، ولی خود رله جواب نمی‌دهد:'); log="$(logs relay)"
    elif has 'rateLimited'; then why=('برای این اسم زیاد گواهی گرفته شده و Let’s Encrypt می‌گوید صبر کن. چند ساعت بعد دوباره همین فرمان را بزن، یا اسم دیگری بگذار.')
    elif has 'acme:error:dns|NXDOMAIN'; then why=("Let’s Encrypt اسم $domain را پیدا نکرد. رکورد A دامنه را ببین؛ اگر تازه ساخته‌ای، یک ساعت بعد دوباره همین فرمان را بزن.")
    elif has 'acme:error:connection|firewall'; then why=('از اینترنت به پورت ۸۰ و ۴۴۳ این سرور نمی‌رسند. هر دو را در پنل شرکت سرور (فایروال) باز کن، و اگر ufw روشن است:' '  ufw allow 80,443/tcp')
    elif has 'acme:error:unauthorized'; then why=("اسم $domain از بیرون به جای دیگری می‌رسد. رکورد A و AAAA را ببین، و ابر آروان یا Cloudflare را برای این اسم خاموش کن.")
    elif has 'performing request|directory.*(dial|timeout|EOF|refused|reset)'; then why=('این سرور به Let’s Encrypt نمی‌رسد؛ شاید اینترنت بین‌الملل قطع است. رله خودش باز هم امتحان می‌کند. وقتی وصل شد دوباره همین فرمان را بزن.')
    else why=("https بالا نیامد ($got)."); fi
    stop "${why[@]}" '' 'آخرین نوشته‌های سرور، برای کسی که بلد است:' "$(grep -E 'error|Error' <<<"$log" | tail -n3 | cut -c1-500 || true)"
  fi
  sleep 3
done

say '' 'رله آماده است. در گوشی به «تنظیمات» و بعد «از شهر دیگر» برو و این یک خط را آنجا بگذار:' '' \
  "https://$domain#$(kept RELAY_KEY)" '' 'کلید رله در همین خط است؛ برای کسی نفرستش.' '' \
  'پورت UDP 443 را هم در پنل شرکت سرور (فایروال) باز بگذار، تا گوشی و تلویزیون مستقیم و رمزشده به هم وصل شوند. بدون آن هم کار می‌کند، کندتر.' \
  'اگر ufw روشن است:' '  ufw allow 443/udp'

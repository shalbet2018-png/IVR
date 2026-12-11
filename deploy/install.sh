#!/usr/bin/env bash
# SimuFlow one-step install for a fresh Ubuntu 22.04/24.04 server (VPS).
# Usage (as root):  curl -fsSL https://raw.githubusercontent.com/shalbet2018-png/IVR/main/deploy/install.sh | bash
set -euo pipefail
REPO=https://github.com/shalbet2018-png/IVR.git
DIR=/opt/simuflow

if [ "$(id -u)" != 0 ]; then echo "Please run as root (sudo -i)."; exit 1; fi
echo "== SimuFlow installer =="
read -rp "Your domain for the server (e.g. ivr.mybusiness.co.ke): " DOMAIN </dev/tty
[ -n "$DOMAIN" ] || { echo "A domain is needed for HTTPS."; exit 1; }

apt-get update -qq
apt-get install -y -qq git curl ufw >/dev/null
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh

if [ -d "$DIR/.git" ]; then git -C "$DIR" pull -q; else git clone -q "$REPO" "$DIR"; fi
cd "$DIR/deploy"

PUBLIC_IP=$(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')
LOCAL_IP=$(hostname -I | awk '{print $1}')
BEHIND_NAT=false; [ "$PUBLIC_IP" != "$LOCAL_IP" ] && BEHIND_NAT=true
rand() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40; }

if [ ! -f .env ]; then
  cat > .env <<ENV
DOMAIN=$DOMAIN
PUBLIC_URL=https://$DOMAIN
PUBLIC_IP=$PUBLIC_IP
BEHIND_NAT=$BEHIND_NAT
APP_SECRET=$(rand)
ADMIN_KEY=$(rand)
AMI_SECRET=$(rand)
PRICE_KES=1500
TRIAL_DAYS=3
BRAND_NAME=SimuFlow IVR
# M-Pesa (leave empty = test mode). Fill in, then run: docker compose up -d
MPESA_ENV=sandbox
MPESA_CONSUMER_KEY=
MPESA_CONSUMER_SECRET=
MPESA_SHORTCODE=
MPESA_PASSKEY=
MPESA_TYPE=paybill
MPESA_TILL_NUMBER=
# How forwarded calls are dialled on SIP trunks: local (07..), intl (2547..) or plus (+2547..)
SIP_DIAL_FORMAT=local
ENV
  chmod 600 .env
fi

ufw allow OpenSSH >/dev/null; ufw allow 80,443/tcp >/dev/null
ufw allow 5060/udp >/dev/null; ufw allow 5060/tcp >/dev/null; ufw allow 10000:10200/udp >/dev/null
ufw --force enable >/dev/null

docker compose up -d --build
. ./.env
echo
echo "== Done =="
echo "Server address (put this in the app under Settings > Server):  https://$DOMAIN"
echo "Owner dashboard:  https://$DOMAIN/admin?key=$ADMIN_KEY"
echo "Server IP for your SIP provider:  $PUBLIC_IP"
echo "Africa's Talking callback URL:  https://$DOMAIN/voice/callback"
echo "Settings file (M-Pesa keys, price):  $DIR/deploy/.env   then run: cd $DIR/deploy && docker compose up -d"

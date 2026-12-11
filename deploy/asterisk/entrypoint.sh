#!/bin/sh
set -e
sed -i "s/__AMI_SECRET__/${AMI_SECRET:?set AMI_SECRET}/" /etc/asterisk/manager.conf
if [ -n "$PUBLIC_IP" ] && [ "$BEHIND_NAT" = "true" ]; then
  sed -i "s/^;external_media_address=__PUBLIC_IP__/external_media_address=$PUBLIC_IP/; s/^;external_signaling_address=__PUBLIC_IP__/external_signaling_address=$PUBLIC_IP/" /etc/asterisk/pjsip.conf
fi
mkdir -p /etc/asterisk/simuflow /var/lib/asterisk/sounds/simuflow /var/spool/asterisk/simuflow-rec /var/run/asterisk
chown -R asterisk:asterisk /etc/asterisk /var/lib/asterisk /var/spool/asterisk /var/log/asterisk /var/run/asterisk /var/cache/asterisk
exec asterisk -f -U asterisk -G asterisk

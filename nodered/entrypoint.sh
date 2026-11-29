#!/bin/sh
set -e
cp /copernic/settings.js /data/settings.js
cp /copernic/flows.json /data/flows.json
cat > /data/flows_cred.json <<JSON
{"broker-copernic": {"user": "nodered", "password": "${MQTT_NODERED_PASSWORD}"}}
JSON
exec /usr/src/node-red/entrypoint.sh

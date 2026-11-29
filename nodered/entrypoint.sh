#!/bin/sh
# Au démarrage : on remet les flux et réglages du dépôt Git (source de vérité),
# on écrit le compte MQTT à partir du .env, puis on lance Node-RED normalement.
set -e
cp /copernic/settings.js /data/settings.js
cp /copernic/flows.json /data/flows.json
cat > /data/flows_cred.json <<JSON
{"broker-copernic": {"user": "nodered", "password": "${MQTT_NODERED_PASSWORD}"}}
JSON
exec /usr/src/node-red/entrypoint.sh

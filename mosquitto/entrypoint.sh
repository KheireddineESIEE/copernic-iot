#!/bin/sh
set -e
mkdir -p /mosquitto/passwd
rm -f /mosquitto/passwd/passwd
touch /mosquitto/passwd/passwd
mosquitto_passwd -b /mosquitto/passwd/passwd nodered "$MQTT_NODERED_PASSWORD"
mosquitto_passwd -b /mosquitto/passwd/passwd ingestion "$MQTT_INGESTION_PASSWORD"
chown -R mosquitto:mosquitto /mosquitto/passwd /mosquitto/data
chmod 0700 /mosquitto/passwd/passwd
exec mosquitto -c /mosquitto/config/mosquitto.conf

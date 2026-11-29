FROM eclipse-mosquitto:2.0.20

COPY mosquitto.conf /mosquitto/config/mosquitto.conf
COPY acl /mosquitto/config/acl
COPY entrypoint.sh /entrypoint-copernic.sh
RUN chmod +x /entrypoint-copernic.sh

ENTRYPOINT ["/entrypoint-copernic.sh"]

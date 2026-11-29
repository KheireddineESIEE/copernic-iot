FROM eclipse-mosquitto:2.0.20

# Notre configuration et le script qui crée les comptes au démarrage
COPY mosquitto.conf /mosquitto/config/mosquitto.conf
COPY acl /mosquitto/config/acl
COPY entrypoint.sh /entrypoint-copernic.sh
RUN chmod +x /entrypoint-copernic.sh

ENTRYPOINT ["/entrypoint-copernic.sh"]

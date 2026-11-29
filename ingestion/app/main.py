# Service d'ingestion : MQTT -> contrôles -> InfluxDB (+ statut dans PostgreSQL).
#
# Le service tourne en continu :
#   - il s'abonne aux topics copernic/+/+/+/+/telemetry, status et event ;
#   - il vérifie chaque message (voir validation.py) ;
#   - il écrit les mesures valides dans InfluxDB avec l'horodatage d'origine ;
#   - il met à jour last_seen et le statut de communication dans PostgreSQL ;
#   - il passe "hors ligne" les capteurs silencieux depuis plus de OFFLINE_AFTER_SECONDS.
import logging
import os
import threading
import time
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
import psycopg
from influxdb_client import InfluxDBClient, Point, WriteOptions

from .validation import MessageInvalide, verifier

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("ingestion")

# ---------- Réglages (viennent du docker-compose.yml / .env) ----------
MQTT_HOST = os.environ.get("MQTT_HOST", "mosquitto")
MQTT_PORT = int(os.environ.get("MQTT_PORT", "1883"))
MQTT_USER = os.environ.get("MQTT_USER", "ingestion")
MQTT_PASSWORD = os.environ["MQTT_PASSWORD"]
DATABASE_URL = os.environ["DATABASE_URL"]
INFLUX_URL = os.environ.get("INFLUX_URL", "http://influxdb:8086")
INFLUX_TOKEN = os.environ["INFLUX_TOKEN"]
INFLUX_ORG = os.environ.get("INFLUX_ORG", "copernic")
INFLUX_BUCKET = os.environ.get("INFLUX_BUCKET", "mesures")
OFFLINE_AFTER = int(os.environ.get("OFFLINE_AFTER_SECONDS", "60"))
REFERENTIEL_REFRESH = 20  # secondes entre deux relectures du référentiel

TOPICS = [("copernic/+/+/+/+/telemetry", 1), ("copernic/+/+/+/+/status", 1), ("copernic/+/+/+/+/event", 1)]

stats = {"acceptes": 0, "rejetes": 0}


# ---------- PostgreSQL ----------

class Base:
    """Connexion PostgreSQL qui se reconnecte toute seule si elle est coupée."""

    def __init__(self):
        self.conn = None
        self.verrou = threading.Lock()  # deux fils (MQTT et surveillance) partagent la connexion

    def executer(self, sql, params=None, lire=False):
        with self.verrou:
            for essai in range(2):
                try:
                    if self.conn is None or self.conn.closed:
                        self.conn = psycopg.connect(DATABASE_URL, autocommit=True)
                    cur = self.conn.execute(sql, params)
                    return cur.fetchall() if lire else None
                except psycopg.OperationalError as e:
                    log.warning("PostgreSQL indisponible (%s), nouvelle tentative", e)
                    self.conn = None
                    time.sleep(2)
            raise RuntimeError("PostgreSQL injoignable")


base = Base()
referentiel = {}          # sensor_id -> infos du capteur (cache local)
referentiel_date = 0.0


def charger_referentiel(force=False):
    """Recharge la liste des capteurs depuis PostgreSQL (au plus toutes les 20 s)."""
    global referentiel, referentiel_date
    if not force and time.time() - referentiel_date < REFERENTIEL_REFRESH:
        return
    lignes = base.executer(
        """SELECT s.external_id, t.code, s.admin_status, f.code, r.room_code, b.code
           FROM sensor s
           JOIN sensor_type t ON t.id = s.type_id
           JOIN room r ON r.id = s.room_id
           JOIN floor f ON f.id = r.floor_id
           JOIN building b ON b.id = f.building_id""",
        lire=True,
    )
    referentiel = {
        l[0]: {"type": l[1], "admin_status": l[2], "floor": l[3], "room": l[4], "building": l[5]}
        for l in lignes
    }
    referentiel_date = time.time()


def changer_statut(sensor_id, statut, source):
    """Passe le statut de communication d'un capteur et garde une trace du changement."""
    lignes = base.executer(
        """UPDATE sensor SET communication_status = %s
           WHERE external_id = %s AND communication_status <> %s
           RETURNING id""",
        [statut, sensor_id, statut],
        lire=True,
    )
    for (id_capteur,) in lignes:
        base.executer(
            "INSERT INTO sensor_status_event (sensor_id, status, source) VALUES (%s, %s, %s)",
            [id_capteur, statut, source],
        )
        log.info("STATUT %s -> %s (%s)", sensor_id, statut, source)


def marquer_vu(sensor_id, date):
    # On ne touche jamais à admin_status : un capteur désactivé ne se réactive pas tout seul.
    base.executer(
        "UPDATE sensor SET last_seen = %s WHERE external_id = %s AND (last_seen IS NULL OR last_seen < %s)",
        [date, sensor_id, date],
    )
    changer_statut(sensor_id, "online", "ingestion")


# ---------- InfluxDB ----------

influx = InfluxDBClient(url=INFLUX_URL, token=INFLUX_TOKEN, org=INFLUX_ORG)
# Écriture par petits paquets, avec nouvelles tentatives automatiques si InfluxDB ne répond pas
ecriture = influx.write_api(write_options=WriteOptions(
    batch_size=50, flush_interval=1000, retry_interval=5000, max_retries=10, max_retry_delay=60000,
))


def point_capteur(nom_mesure, r):
    """Point InfluxDB avec les tags communs : bâtiment, étage, salle, capteur, type."""
    c = r["capteur"]
    return (Point(nom_mesure)
            .tag("building", c["building"])
            .tag("floor", c["floor"])
            .tag("room", c["room"])
            .tag("sensor_id", r["sensor_id"])
            .tag("sensor_type", c["type"])
            .time(r["timestamp"]))


def enregistrer(r):
    if r["kind"] == "telemetry":
        p = point_capteur("sensor_measurement", r)
        for nom, valeur in r["valeurs"].items():
            p.field(nom, valeur)
        if r["sequence"] is not None:
            p.field("sequence", r["sequence"])
        ecriture.write(bucket=INFLUX_BUCKET, record=p)
        marquer_vu(r["sensor_id"], r["timestamp"])
        log.info("OK telemetry %s %s", r["sensor_id"], r["valeurs"])

    elif r["kind"] == "status":
        p = point_capteur("sensor_status", r).field("online", 1 if r["state"] == "online" else 0)
        ecriture.write(bucket=INFLUX_BUCKET, record=p)
        if r["state"] == "online":
            marquer_vu(r["sensor_id"], r["timestamp"])
        else:
            changer_statut(r["sensor_id"], "offline", "mqtt")
        log.info("OK status %s %s", r["sensor_id"], r["state"])

    else:
        p = point_capteur("sensor_event", r).tag("event", r["event"]).field("count", 1)
        ecriture.write(bucket=INFLUX_BUCKET, record=p)
        marquer_vu(r["sensor_id"], r["timestamp"])
        log.info("OK event %s %s", r["sensor_id"], r["event"])


def journaliser_rejet(topic, erreur):
    stats["rejetes"] += 1
    log.warning("REJET %s : %s", topic, erreur.detail)
    # On garde aussi une trace dans InfluxDB pour l'afficher dans Grafana
    p = (Point("ingestion_rejected").tag("reason", erreur.code)
         .field("count", 1).time(datetime.now(timezone.utc)))
    ecriture.write(bucket=INFLUX_BUCKET, record=p)


# ---------- MQTT ----------

def on_connect(client, userdata, flags, reason_code, properties):
    if reason_code.is_failure:
        log.error("Connexion MQTT refusée : %s", reason_code)
        return
    log.info("Connecté à Mosquitto (%s:%s), abonnement aux topics copernic/...", MQTT_HOST, MQTT_PORT)
    client.subscribe(TOPICS)   # on se réabonne à chaque reconnexion


def on_disconnect(client, userdata, flags, reason_code, properties):
    log.warning("Déconnecté de Mosquitto (%s), reconnexion automatique...", reason_code)


def on_message(client, userdata, msg):
    try:
        charger_referentiel()
        resultat = verifier(msg.topic, msg.payload.decode("utf-8", errors="replace"), referentiel)
        enregistrer(resultat)
        stats["acceptes"] += 1
    except MessageInvalide as e:
        # Un capteur créé il y a quelques secondes n'est peut-être pas encore dans le cache
        if e.code == "capteur_inconnu" and time.time() - referentiel_date > 2:
            charger_referentiel(force=True)
            return on_message(client, userdata, msg)
        journaliser_rejet(msg.topic, e)
    except Exception:
        log.exception("Erreur inattendue sur %s", msg.topic)


# ---------- Surveillance des capteurs silencieux ----------

def surveiller_silences():
    while True:
        time.sleep(15)
        try:
            lignes = base.executer(
                """SELECT external_id FROM sensor
                   WHERE communication_status = 'online'
                     AND last_seen < now() - make_interval(secs => %s)""",
                [OFFLINE_AFTER],
                lire=True,
            )
            for (sensor_id,) in lignes:
                changer_statut(sensor_id, "offline", "delai_depasse")
            log.info("Bilan : %s messages acceptés, %s rejetés", stats["acceptes"], stats["rejetes"])
        except Exception:
            log.exception("Erreur pendant la surveillance des capteurs")


def main():
    log.info("Démarrage du service d'ingestion")
    while True:
        try:
            charger_referentiel(force=True)
            break
        except Exception as e:
            log.warning("Référentiel PostgreSQL pas encore prêt (%s), nouvel essai dans 3 s", e)
            time.sleep(3)
    log.info("%s capteurs dans le référentiel", len(referentiel))

    threading.Thread(target=surveiller_silences, daemon=True).start()

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="ingestion-service")
    client.username_pw_set(MQTT_USER, MQTT_PASSWORD)
    client.on_connect = on_connect
    client.on_disconnect = on_disconnect
    client.on_message = on_message
    client.reconnect_delay_set(min_delay=1, max_delay=30)

    while True:
        try:
            client.connect(MQTT_HOST, MQTT_PORT, keepalive=30)
            break
        except OSError as e:
            log.warning("Mosquitto pas encore joignable (%s), nouvel essai dans 3 s", e)
            time.sleep(3)
    client.loop_forever(retry_first_connection=True)   # gère aussi les reconnexions


if __name__ == "__main__":
    main()

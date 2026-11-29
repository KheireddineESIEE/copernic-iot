# Plateforme IoT Copernic

Projet Full Stack IoT (ESIEE Paris) : gestion des capteurs du bâtiment Copernic, simulation des mesures, transport MQTT, stockage InfluxDB et visualisation Grafana. Tout tourne dans Docker et se lance avec **une seule commande**.

Groupes :
- Akli_Benhadda_Bensebah_Ha
- Akli_Benhadda_Bensebah_Kuzdowicz

---

## 1. Recette de déploiement (3 commandes)

Prérequis : une machine Linux avec Docker Engine et le plugin Docker Compose (testé avec Docker 29.10 et Compose v5.8), au moins 4 Go de mémoire.

```bash
git clone https://github.com/KheireddineESIEE/copernic-iot.git
cd copernic-iot
cp .env.example .env        # puis remplir les mots de passe dans .env
docker compose up -d --build
```

Au premier lancement, Docker télécharge les images et construit les nôtres (quelques minutes). Ensuite, tout se configure tout seul :
- PostgreSQL crée les tables et les données de démonstration (`postgres/init`) ;
- InfluxDB crée l'organisation `copernic`, le bucket `mesures` et le jeton d'accès ;
- Mosquitto crée les comptes MQTT à partir du `.env` ;
- Node-RED charge les flux du simulateur (`nodered/flows.json`) ;
- Grafana crée la source de données, le tableau de bord et les règles d'alerte (`grafana/`) ;
- Nginx crée un certificat HTTPS auto-signé.

Vérifier que tout tourne :

```bash
docker compose ps
```

Les 9 services doivent être `Up` (postgres, backend-api et influxdb en `healthy`).

## 2. Adresses

| Service | En local | Sur AWS |
|---|---|---|
| Site d'administration | http://localhost:8080 ou https://localhost:8443 | https://IP-PUBLIQUE |
| Grafana (identifiants du `.env`) | http://localhost:8080/grafana/ | https://IP-PUBLIQUE/grafana/ |
| Documentation de l'API | http://localhost:8000/docs | par tunnel SSH |
| pgAdmin 4 | http://localhost:5050 | par tunnel SSH |
| Node-RED (éditeur) | http://localhost:1880 | par tunnel SSH |
| InfluxDB (interface) | http://localhost:8086 | par tunnel SSH |

Sur AWS, seul le port **443** est ouvert à Internet (et 22 pour l'administration, limité à notre adresse IP). Les outils d'administration passent par un tunnel SSH :

```bash
ssh -i cle.pem -L 5050:localhost:5050 -L 1880:localhost:1880 -L 8086:localhost:8086 -L 8000:localhost:8000 ubuntu@IP-PUBLIQUE
```

Dans pgAdmin, enregistrer le serveur avec l'hôte **`postgres`** (nom du service Docker), port 5432.

## 3. Architecture

| Service | Image | Rôle | Port publié |
|---|---|---|---|
| frontend | copernic-frontend:1.0 (Nginx) | Site web + reverse proxy `/api` et `/grafana`, HTTPS | 443 (AWS) |
| backend-api | copernic-api:1.0 (FastAPI) | API REST, validation, CRUD des capteurs | 127.0.0.1 seulement |
| postgres | postgres:16.4 | Référentiel des équipements | aucun |
| pgadmin | dpage/pgadmin4:8.12 | Administration de PostgreSQL | 127.0.0.1 seulement |
| mosquitto | copernic-mosquitto:1.0 | Broker MQTT avec comptes et ACL | aucun |
| nodered | copernic-nodered:1.0 | Simulation des capteurs | 127.0.0.1 seulement |
| ingestion-service | copernic-ingestion:1.0 (Python) | MQTT → contrôles → InfluxDB + statut PostgreSQL | aucun |
| influxdb | influxdb:2.7.10 | Historique des mesures | 127.0.0.1 seulement |
| grafana | grafana/grafana:11.3.0 | Tableaux de bord et alertes | via Nginx |

Deux réseaux Docker : `web` (Nginx) et `interne` (tous les services). Nginx est branché sur les deux. Volumes persistants : `pgdata`, `pgadmindata`, `influxdata`, `influxconfig`, `grafanadata`, `nodereddata`, `mosquittodata`, `certs`.

## 4. Convention MQTT

Topics :

```
copernic/{bâtiment}/{étage}/{salle}/{capteur}/telemetry   mesures
copernic/{bâtiment}/{étage}/{salle}/{capteur}/status      online / offline (retain)
copernic/{bâtiment}/{étage}/{salle}/{capteur}/event       événements (presence_detected, smoke_alarm)
```

Exemple : `copernic/COP/0B/0B240/COP-TEMP-001/telemetry`

Message de mesure :

```json
{
  "schema_version": 1,
  "message_type": "telemetry",
  "sensor_id": "COP-ENV-001",
  "sensor_type": "ENV",
  "timestamp": "2026-11-29T18:30:00Z",
  "state": "online",
  "data": { "temperature": 22.1, "humidity": 46.8, "co2": 620 },
  "units": { "temperature": "degC", "humidity": "%", "co2": "ppm" },
  "sequence": 1543
}
```

Mesures autorisées :

| Nom | Type | Unité | Plage acceptée | Capteurs |
|---|---|---|---|---|
| temperature | nombre | degC | -40 à 85 | TEMP, ENV |
| humidity | nombre | % | 0 à 100 | HUM, ENV |
| co2 | nombre | ppm | 0 à 10 000 | CO2, ENV |
| presence | booléen | | | PRESENCE |
| smoke_detected | booléen | | | SMOKE |

Comptes MQTT : `nodered` (publication seulement sur `copernic/#`), `ingestion` (lecture seulement sur `copernic/#`). Pas d'accès anonyme.

## 5. Stockage InfluxDB

Bucket `mesures` (conservation 30 jours). Tags communs : `building`, `floor`, `room`, `sensor_id`, `sensor_type`.

| Measurement | Fields | Contenu |
|---|---|---|
| sensor_measurement | temperature, humidity, co2, presence (0/1), smoke_detected (0/1), sequence | Mesures, avec l'horodatage d'origine du capteur |
| sensor_status | online (0/1) | Messages de statut |
| sensor_event | count (tag `event`) | Événements de présence et alarmes fumée |
| ingestion_rejected | count (tag `reason`) | Messages refusés par l'ingestion |

## 6. Règle en ligne / hors ligne

Un capteur est **en ligne** si son dernier message valide date de moins de **60 secondes**. L'API le calcule à chaque lecture à partir de `last_seen`, et le service d'ingestion met à jour `communication_status` dans PostgreSQL (avec une trace dans `sensor_status_event`). Un capteur désactivé n'est jamais réactivé par un message MQTT : ses messages sont rejetés.

## 7. Scénario de démonstration

1. Sur le site, **Nouveau capteur** : créer `COP-TEMP-010`, type Température, étage 1B, salle 1B110.
2. Le capteur apparaît dans **pgAdmin** (table `sensor`).
3. Moins de 30 secondes plus tard, Node-RED le simule automatiquement : il passe **En ligne** sur le tableau de bord.
4. Ses mesures sont visibles dans Grafana (tableau de bord « Copernic - Mesures des capteurs », filtre Capteur).
5. Dans Node-RED, cliquer sur **Alarme fumée** : l'alerte « Fumée détectée » se déclenche dans Grafana (menu Alerting).
6. Cliquer sur **Panne capteur humidité** : après 60 secondes, le capteur passe **Hors ligne** sur le site.
7. Cliquer sur **Messages invalides** : les 3 messages sont refusés (`docker compose logs ingestion-service`) et comptés dans Grafana.

## 8. Commandes utiles

```bash
docker compose ps                              # état des services
docker compose logs -f ingestion-service       # messages acceptés / rejetés en direct
docker compose restart backend-api             # redémarrer un service
docker compose down                            # arrêter (les données restent)
docker compose down -v                         # tout effacer, données comprises
./scripts/export-images.sh                     # exporter nos images en .tar
```

Tests unitaires du contrôle des messages :

```bash
cd ingestion && pip install pytest -r requirements.txt && python -m pytest tests
```

# Plateforme IoT Copernic

Projet Full Stack IoT (ESIEE Paris) : gestion des capteurs du bâtiment Copernic, simulation des mesures, transport MQTT, stockage InfluxDB et visualisation Grafana. Tout tourne dans Docker et se lance avec **une seule commande**.

Groupe :

- Akli_Benhadda_Bensebah_HA_Kuzdowicz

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

Se connecter ensuite au site avec `ADMIN_EMAIL` / `ADMIN_PASSWORD` du `.env`.

### Connexion et rôles

| Compte (défini dans le `.env`) | Rôle | Droits |
|---|---|---|
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | admin | Tout : créer, modifier, désactiver des capteurs |
| `VIEWER_EMAIL` / `VIEWER_PASSWORD` (facultatif) | viewer | Lecture seule (tableau de bord, parc, fiches) |
| `API_SERVICE_TOKEN` | service | Lecture seule, utilisé par Node-RED pour lire le référentiel |

Les comptes sont créés (ou mis à jour) dans la table `app_user` au démarrage de l'API, avec un mot de passe haché (PBKDF2-SHA256, 200 000 itérations, sel aléatoire). À la connexion, l'API renvoie un jeton signé (HMAC-SHA256 avec `API_SECRET_KEY`) valable 8 heures. Sans jeton ou avec un jeton expiré, l'API répond **401** et le site renvoie vers la page de connexion. Un compte en lecture seule qui tente une modification reçoit **403**.

### Bâtiments, étages et salles

La page **Bâtiment** du site (compte admin) permet d'ajouter un bâtiment, ses étages et ses salles, et de choisir le bâtiment affiché dans le menu de gauche. Le nom d'une salle est facultatif : une salle numérotée se reconnaît à son code (`1B110`), un espace sans numéro reçoit un code court (`HALL`, `AMPHI`). Le code du bâtiment, de l'étage et de la salle forme le topic MQTT du capteur (`copernic/PER/0B/P010/PER-TEMP-001/telemetry`).

La page **Vue 3D** montre le campus en 3D (Three.js, fourni dans `frontend/site/lib`, sans connexion Internet). Chaque bâtiment enregistré en base apparaît comme un immeuble sur sa parcelle, avec une antenne verte quand ses capteurs envoient des données et rouge quand un capteur est hors ligne. Quand on ajoute un bâtiment dans la page Bâtiment, il apparaît tout seul sur le campus, sans limite de nombre (les parcelles se rangent par lignes de trois).

Un clic sur un bâtiment fait entrer dans son plan : un plateau par étage, les salles avec leurs murs, et un badge par capteur avec sa dernière valeur lue dans InfluxDB (route `GET /api/measurements/latest`). Le sol de chaque salle est vert si tout va bien et rouge si un capteur est hors ligne ou en alarme. Un capteur en alarme (température ou humidité hors seuils, CO2 trop haut, fumée, présence, capteur hors ligne) a son badge qui passe en rouge et clignote, et l'étiquette du bâtiment sur le campus affiche le nombre d'alarmes en cours. Les alarmes viennent de la route `GET /api/alarms`, relue toutes les 4 secondes. Les onglets permettent d'afficher un seul étage. À chaque nouveau message, une onde part du capteur et un point remonte vers le nuage qui représente la chaîne Mosquitto, ingestion, InfluxDB. Un clic sur un capteur affiche ses détails et un lien vers sa fiche.

Une salle qui contient des capteurs ne peut être supprimée qu'en déplaçant d'abord ses capteurs dans une autre salle (le site le propose). Un étage ou un bâtiment sans capteurs est supprimé avec ses salles. Les mesures déjà stockées dans InfluxDB gardent l'ancienne salle dans leurs étiquettes.

### Alarmes et simulation

Le tableau de bord a une case **Alarmes en cours**, avec un bloc par type de capteur (température, humidité, CO2, multi-mesures, fumée, présence). Un bloc reste vert avec « Normal » tant que tout va bien, et passe en rouge avec la liste des capteurs concernés quand il y a une alarme. Les seuils utilisés sont ceux du capteur s'il en a, sinon 16 à 28 °C, 30 à 70 % et 1000 ppm au maximum.

La page **Simulation** (compte admin) remplace les boutons de la page `/ui` de Node-RED : alarme fumée, surchauffe, présence, panne du capteur d'humidité et messages invalides. Le site appelle `POST /api/simulation/{action}`, et l'API transmet la demande à Node-RED sur le réseau interne Docker (`http://nodered:1880/simulation/...`). Node-RED reste donc fermé depuis l'extérieur.

Grafana est accessible en lecture sans compte (`GRAFANA_ANONYMOUS=true`), pour que les courbes puissent s'afficher dans la fiche d'un capteur. Les modifications dans Grafana demandent toujours le compte administrateur. Mettre `GRAFANA_ANONYMOUS=false` pour l'interdire.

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

Pour voir passer les messages MQTT en direct (depuis le dossier du projet, sur la machine) :

```bash
set -a; . ./.env; set +a
docker compose exec mosquitto mosquitto_sub -u ingestion -P "$MQTT_INGESTION_PASSWORD" -t 'copernic/#' -v
```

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
3. Après l'enregistrement, le site ouvre la fiche du capteur. Les 5 étapes du trajet d'une mesure s'allument en direct : moins de 15 secondes plus tard, Node-RED le simule et le capteur passe **En ligne**.
4. La courbe de ses mesures s'affiche directement dans la fiche (panneau Grafana intégré), et dans le tableau de bord « Copernic - Suivi d'un capteur ».
5. Dans la page **Simulation** du site (ou dans Node-RED `/ui`), cliquer sur **Alarme fumée** : le bloc Fumée passe en rouge sur le tableau de bord et dans la vue 3D, et l'alerte « Fumée détectée » se déclenche dans Grafana (menu Alerting).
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

Tests automatiques :

```bash
# contrôle des messages MQTT (15 tests)
cd ingestion && pip install pytest -r requirements.txt && python -m pytest tests

# API : validation, mots de passe, jetons, mesures InfluxDB, calcul des alarmes (23 tests, sans base)
cd backend && pip install pytest httpx -r requirements.txt && python -m pytest tests

# API branchée sur une vraie base PostgreSQL : 401, 403, 201, 409, 422, 404, 204, bâtiments, salles, alarmes et simulation (17 tests)
# soit 40 tests au total pour l'API
DATABASE_URL=postgresql://copernic:MOT_DE_PASSE@localhost:5432/copernic python -m pytest tests
```

Ce dernier test demande une base PostgreSQL de test créée avec les scripts de `postgres/init` : il crée puis désactive un capteur `COP-TEST-…`.

Sauvegarde et restauration des données :

```bash
# sauvegarde
docker compose exec -T postgres pg_dump --clean --if-exists -U copernic copernic > sauvegarde_postgres.sql
docker compose exec influxdb sh -c 'influx backup /tmp/sauvegarde -t "$DOCKER_INFLUXDB_INIT_ADMIN_TOKEN"'
docker compose cp influxdb:/tmp/sauvegarde ./sauvegarde_influx

# restauration (sur une plateforme neuve)
docker compose exec -T postgres psql -U copernic copernic < sauvegarde_postgres.sql
docker compose cp ./sauvegarde_influx influxdb:/tmp/sauvegarde
docker compose exec influxdb sh -c 'influx restore /tmp/sauvegarde --full -t "$DOCKER_INFLUXDB_INIT_ADMIN_TOKEN"'
```

## 9. Déploiement sur AWS (EC2)

Ce que nous avons utilisé :

| Élément | Choix |
|---|---|
| Instance | EC2 `c7i-flex.large` (2 vCPU, 4 Go), éligible à l'offre gratuite |
| Système | Ubuntu Server 24.04 LTS |
| Disque | 20 Go gp3 |
| Security Group | SSH (22) depuis notre IP seulement, HTTPS (443) depuis Internet |
| Région | Europe (Paris) |

Avec 1 Go de mémoire (t3.micro), les 9 conteneurs ne tiennent pas : il faut au moins 2 Go, 4 Go conseillés.

Étapes, une fois connecté en SSH (`ssh -i cle.pem ubuntu@IP-PUBLIQUE`) :

```bash
# 1. Docker Engine + plugin Compose (script officiel de Docker)
sudo apt update && sudo apt upgrade -y
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit                                   # puis se reconnecter

# 2. Récupérer le projet (dépôt public)
git clone https://github.com/KheireddineESIEE/copernic-iot.git
cd copernic-iot

# 3. Variables d'environnement
cp .env.example .env
nano .env                              # mots de passe + HTTPS_BIND=0.0.0.0:443

# 4. Lancement
docker compose up -d --build
docker compose ps
```

Le site est alors accessible sur `https://IP-PUBLIQUE` (certificat auto-signé : accepter l'avertissement du navigateur). Les conteneurs redémarrent seuls après un redémarrage de l'instance (`restart: unless-stopped`). Attention : l'IP publique change après un arrêt / démarrage de l'instance.

## 10. Lancer à partir des images `.tar`

Les images de nos services sont fournies en archives (`scripts/export-images.sh`). Les images seules ne suffisent pas : il faut aussi le dossier du projet (fichier `docker-compose.yml`, configurations, scripts SQL, flux Node-RED) et un fichier `.env`. Pour lancer la plateforme sur une autre machine sans reconstruire :

```bash
git clone https://github.com/KheireddineESIEE/copernic-iot.git
cd copernic-iot
cp .env.example .env                   # puis changer les mots de passe
# copier les fichiers .tar dans ce dossier, puis :
docker load -i copernic-api_1.0.tar
docker load -i copernic-frontend_1.0.tar
docker load -i copernic-ingestion_1.0.tar
docker load -i copernic-nodered_1.0.tar
docker load -i copernic-mosquitto_1.0.tar
docker compose up -d                   # sans --build : utilise les images chargées
```

Les images tierces (postgres, influxdb, grafana, pgadmin) sont téléchargées automatiquement, avec des versions fixes.

## 11. Problèmes rencontrés

| Symptôme | Cause | Solution |
|---|---|---|
| Le site affiche « Le serveur a rencontré un problème » après un rebuild | Nginx gardait l'ancienne adresse IP du conteneur de l'API | Corrigé : Nginx utilise le DNS de Docker (`resolver 127.0.0.11`). Sinon : `docker compose restart frontend` |
| Avertissement « variable is not set » au lancement | Variable absente du `.env` | Compléter le `.env` à partir de `.env.example` |
| Le site n'est pas accessible depuis Internet | `HTTPS_BIND` resté à `127.0.0.1:8443` | Mettre `HTTPS_BIND=0.0.0.0:443` dans le `.env` puis `docker compose up -d` |
| L'alerte fumée reste en « Firing » 2 minutes après l'alarme | La règle regarde les 2 dernières minutes | Normal : l'alerte reste visible assez longtemps pour être remarquée |

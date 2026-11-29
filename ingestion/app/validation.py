import json
from datetime import datetime, timedelta, timezone

METRIQUES = {
    "temperature":    {"type": "nombre", "unite": "degC", "min": -40, "max": 85},
    "humidity":       {"type": "nombre", "unite": "%",    "min": 0,   "max": 100},
    "co2":            {"type": "nombre", "unite": "ppm",  "min": 0,   "max": 10000},
    "presence":       {"type": "booleen"},
    "smoke_detected": {"type": "booleen"},
}

METRIQUES_PAR_TYPE = {
    "TEMP": {"temperature"},
    "HUM": {"humidity"},
    "CO2": {"co2"},
    "PRESENCE": {"presence"},
    "SMOKE": {"smoke_detected"},
    "ENV": {"temperature", "humidity", "co2"},
}

TYPES_DE_MESSAGE = {"telemetry", "status", "event"}

class MessageInvalide(Exception):

    def __init__(self, code, detail):
        super().__init__(detail)
        self.code = code
        self.detail = detail

def lire_topic(topic):
    morceaux = topic.split("/")
    if len(morceaux) != 6 or morceaux[0] != "copernic":
        raise MessageInvalide("topic", f"topic non conforme : {topic}")
    _, batiment, etage, salle, capteur, genre = morceaux
    if genre not in TYPES_DE_MESSAGE:
        raise MessageInvalide("topic", f"type de message inconnu dans le topic : {genre}")
    return {"building": batiment, "floor": etage, "room": salle, "sensor_id": capteur, "kind": genre}

def lire_date(texte):
    try:
        date = datetime.fromisoformat(str(texte).replace("Z", "+00:00"))
    except ValueError:
        raise MessageInvalide("timestamp", f"horodatage illisible : {texte}")
    if date.tzinfo is None:
        raise MessageInvalide("timestamp", "horodatage sans fuseau horaire (ajouter Z)")
    if date > datetime.now(timezone.utc) + timedelta(minutes=5):
        raise MessageInvalide("timestamp", "horodatage dans le futur")
    return date

def unite_annoncee(message, metrique, une_seule):
    if isinstance(message.get("units"), dict):
        return message["units"].get(metrique)
    if une_seule:
        return message.get("unit")
    return None

def verifier(topic, texte, referentiel):
    infos = lire_topic(topic)

    try:
        message = json.loads(texte)
    except (ValueError, UnicodeDecodeError):
        raise MessageInvalide("json", "le contenu n'est pas du JSON valide")
    if not isinstance(message, dict):
        raise MessageInvalide("json", "le JSON doit être un objet")

    for champ in ("schema_version", "message_type", "sensor_id", "sensor_type", "timestamp"):
        if champ not in message:
            raise MessageInvalide("champ_manquant", f"champ obligatoire manquant : {champ}")
    if message["schema_version"] != 1:
        raise MessageInvalide("version", f"schema_version non supporté : {message['schema_version']}")
    if message["message_type"] != infos["kind"]:
        raise MessageInvalide("incoherent", "message_type différent du topic")
    if message["sensor_id"] != infos["sensor_id"]:
        raise MessageInvalide("incoherent", "sensor_id différent du topic")
    date = lire_date(message["timestamp"])

    capteur = referentiel.get(message["sensor_id"])
    if capteur is None:
        raise MessageInvalide("capteur_inconnu", f"capteur absent du référentiel : {message['sensor_id']}")
    if capteur["admin_status"] == "disabled":
        raise MessageInvalide("capteur_desactive", f"capteur désactivé : {message['sensor_id']}")
    if message["sensor_type"] != capteur["type"]:
        raise MessageInvalide("incoherent", f"type {message['sensor_type']} différent du référentiel ({capteur['type']})")

    resultat = {"kind": infos["kind"], "sensor_id": message["sensor_id"], "capteur": capteur, "timestamp": date}

    if infos["kind"] == "telemetry":
        donnees = message.get("data")
        if not isinstance(donnees, dict) or not donnees:
            raise MessageInvalide("champ_manquant", "telemetry sans bloc data")
        autorisees = METRIQUES_PAR_TYPE.get(capteur["type"], set())
        valeurs = {}
        for nom, valeur in donnees.items():
            if nom not in autorisees:
                raise MessageInvalide("metrique", f"mesure {nom} non prévue pour un capteur {capteur['type']}")
            regle = METRIQUES[nom]
            if regle["type"] == "booleen":
                if not isinstance(valeur, bool):
                    raise MessageInvalide("type_valeur", f"{nom} doit être true ou false")
                valeurs[nom] = int(valeur)
            else:
                if isinstance(valeur, bool) or not isinstance(valeur, (int, float)):
                    raise MessageInvalide("type_valeur", f"{nom} doit être un nombre")
                if not regle["min"] <= valeur <= regle["max"]:
                    raise MessageInvalide("hors_plage", f"{nom}={valeur} hors plage [{regle['min']}, {regle['max']}]")
                unite = unite_annoncee(message, nom, len(donnees) == 1)
                if unite != regle["unite"]:
                    raise MessageInvalide("unite", f"unité de {nom} : attendu {regle['unite']}, reçu {unite}")
                valeurs[nom] = float(valeur)
        resultat["valeurs"] = valeurs
        sequence = message.get("sequence")
        resultat["sequence"] = sequence if isinstance(sequence, int) and not isinstance(sequence, bool) else None

    elif infos["kind"] == "status":
        etat = message.get("state")
        if etat not in ("online", "offline"):
            raise MessageInvalide("etat", f"state doit être online ou offline, reçu {etat}")
        resultat["state"] = etat

    else:
        evenement = message.get("event")
        if not isinstance(evenement, str) or not 1 <= len(evenement) <= 50:
            raise MessageInvalide("champ_manquant", "event doit être un texte court (ex. smoke_alarm)")
        resultat["event"] = evenement

    return resultat

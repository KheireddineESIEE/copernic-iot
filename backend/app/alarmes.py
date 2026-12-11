import json
import os
import urllib.error
import urllib.request

NODERED_URL = os.environ.get("NODERED_URL", "http://nodered:1880")

# Seuils utilisés quand un capteur n'a pas de seuil enregistré pour une mesure
SEUILS_PAR_DEFAUT = {
    "temperature": (16, 28),
    "humidity": (30, 70),
    "co2": (None, 1000),
}
UNITES = {"temperature": "°C", "humidity": "%", "co2": "ppm"}
NOMS = {"temperature": "Température", "humidity": "Humidité", "co2": "CO2"}

ACTIONS_SIMULATION = ("fumee", "presence", "surchauffe", "panne", "invalides")


def vrai(valeur) -> bool:
    return valeur is True or valeur == 1


def chiffre(valeur: float) -> str:
    return f"{valeur:g}" if float(valeur).is_integer() else f"{valeur:.1f}"


def calculer_alarmes(capteurs: list[dict], seuils: dict, mesures: dict) -> list[dict]:
    """capteurs : lignes avec external_id, type_code, room_code, floor_code,
    building_id, communication_status ; seuils : {external_id: {metric: (min, max)}} ;
    mesures : {external_id: {"valeurs": {...}}} (sortie de dernieres_mesures)."""
    alarmes = []
    for c in capteurs:
        base = {
            "external_id": c["external_id"],
            "type": c["type_code"],
            "room": c["room_code"],
            "floor": c["floor_code"],
            "building_id": c["building_id"],
        }
        if c["communication_status"] == "offline":
            alarmes.append({**base, "categorie": "hors_ligne", "message": "Capteur hors ligne"})
            continue
        if c["communication_status"] != "online":
            continue
        valeurs = (mesures.get(c["external_id"]) or {}).get("valeurs", {})
        propres = seuils.get(c["external_id"], {})
        for metric in ("temperature", "humidity", "co2"):
            v = valeurs.get(metric)
            if not isinstance(v, (int, float)) or isinstance(v, bool):
                continue
            mini, maxi = propres.get(metric, SEUILS_PAR_DEFAUT[metric])
            unite = UNITES[metric]
            if maxi is not None and v > maxi:
                message = f"{NOMS[metric]} trop élevée : {chiffre(v)} {unite} (max {chiffre(maxi)} {unite})"
            elif mini is not None and v < mini:
                message = f"{NOMS[metric]} trop basse : {chiffre(v)} {unite} (min {chiffre(mini)} {unite})"
            else:
                continue
            alarmes.append({**base, "categorie": metric, "message": message, "valeur": v})
        if vrai(valeurs.get("smoke_detected")):
            alarmes.append({**base, "categorie": "fumee", "message": "Fumée détectée"})
        if vrai(valeurs.get("presence")):
            alarmes.append({**base, "categorie": "presence", "message": "Présence détectée"})
    return alarmes


def appeler_nodered(methode: str, chemin: str) -> dict:
    demande = urllib.request.Request(
        f"{NODERED_URL}{chemin}", method=methode,
        data=b"{}" if methode == "POST" else None,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(demande, timeout=5) as reponse:
        return json.loads(reponse.read() or b"{}")

import csv
import io
import json
import os
import urllib.request

INFLUX_URL = os.environ.get("INFLUX_URL", "http://influxdb:8086")
INFLUX_TOKEN = os.environ.get("INFLUX_TOKEN", "")
INFLUX_ORG = os.environ.get("INFLUX_ORG", "copernic")
INFLUX_BUCKET = os.environ.get("INFLUX_BUCKET", "mesures")


def requete_flux(ids: list[str], minutes: int = 15) -> str:
    liste = json.dumps(ids)
    return f'''from(bucket: "{INFLUX_BUCKET}")
  |> range(start: -{minutes}m)
  |> filter(fn: (r) => r._measurement == "sensor_measurement" and r._field != "sequence")
  |> filter(fn: (r) => contains(value: r.sensor_id, set: {liste}))
  |> last()
  |> keep(columns: ["_time", "_value", "_field", "sensor_id"])'''


def lire_csv(texte: str) -> dict:
    resultat = {}
    entetes = None
    for ligne in csv.reader(io.StringIO(texte)):
        if not ligne or (len(ligne) == 1 and not ligne[0]):
            entetes = None
            continue
        if ligne[0].startswith("#"):
            continue
        if entetes is None:
            entetes = ligne
            continue
        valeurs = dict(zip(entetes, ligne))
        capteur, champ, brut = valeurs.get("sensor_id"), valeurs.get("_field"), valeurs.get("_value")
        if not capteur or not champ or brut in (None, ""):
            continue
        if brut in ("true", "false"):
            valeur = brut == "true"
        else:
            try:
                valeur = float(brut)
            except ValueError:
                valeur = brut
        resultat.setdefault(capteur, {"valeurs": {}, "time": None})
        resultat[capteur]["valeurs"][champ] = valeur
        temps = valeurs.get("_time")
        if temps and (resultat[capteur]["time"] is None or temps > resultat[capteur]["time"]):
            resultat[capteur]["time"] = temps
    return resultat


def dernieres_mesures(ids: list[str]) -> dict:
    if not ids or not INFLUX_TOKEN:
        return {}
    demande = urllib.request.Request(
        f"{INFLUX_URL}/api/v2/query?org={INFLUX_ORG}",
        data=json.dumps({"query": requete_flux(ids), "type": "flux"}).encode(),
        headers={
            "Authorization": f"Token {INFLUX_TOKEN}",
            "Content-Type": "application/json",
            "Accept": "application/csv",
        },
        method="POST",
    )
    with urllib.request.urlopen(demande, timeout=5) as reponse:
        return lire_csv(reponse.read().decode())

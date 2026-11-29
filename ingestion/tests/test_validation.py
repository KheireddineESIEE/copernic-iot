# Tests unitaires du contrôle des messages (lancer avec : python -m pytest tests)
import json
from datetime import datetime, timezone

import pytest

from app.validation import MessageInvalide, verifier

REF = {
    "COP-TEMP-001": {"type": "TEMP", "admin_status": "active", "floor": "0B", "room": "0B240", "building": "COP"},
    "COP-ENV-001": {"type": "ENV", "admin_status": "active", "floor": "2B", "room": "2B210", "building": "COP"},
    "COP-SMK-001": {"type": "SMOKE", "admin_status": "active", "floor": "1B", "room": "1B150", "building": "COP"},
    "COP-OFF-001": {"type": "TEMP", "admin_status": "disabled", "floor": "0B", "room": "0B240", "building": "COP"},
}
MAINTENANT = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
T_TEMP = "copernic/COP/0B/0B240/COP-TEMP-001/telemetry"


def msg(**champs):
    base = {"schema_version": 1, "message_type": "telemetry", "sensor_id": "COP-TEMP-001",
            "sensor_type": "TEMP", "timestamp": MAINTENANT, "state": "online",
            "data": {"temperature": 21.7}, "unit": "degC", "sequence": 12}
    base.update(champs)
    return json.dumps(base)


def code_erreur(topic, texte):
    with pytest.raises(MessageInvalide) as e:
        verifier(topic, texte, REF)
    return e.value.code


def test_message_valide():
    r = verifier(T_TEMP, msg(), REF)
    assert r["valeurs"] == {"temperature": 21.7} and r["sequence"] == 12


def test_multi_mesures_valide():
    texte = json.dumps({"schema_version": 1, "message_type": "telemetry", "sensor_id": "COP-ENV-001",
                        "sensor_type": "ENV", "timestamp": MAINTENANT,
                        "data": {"temperature": 22.1, "humidity": 46.8, "co2": 620},
                        "units": {"temperature": "degC", "humidity": "%", "co2": "ppm"}})
    r = verifier("copernic/COP/2B/2B210/COP-ENV-001/telemetry", texte, REF)
    assert r["valeurs"]["co2"] == 620.0


def test_booleen_fumee():
    texte = json.dumps({"schema_version": 1, "message_type": "telemetry", "sensor_id": "COP-SMK-001",
                        "sensor_type": "SMOKE", "timestamp": MAINTENANT, "data": {"smoke_detected": True}})
    assert verifier("copernic/COP/1B/1B150/COP-SMK-001/telemetry", texte, REF)["valeurs"] == {"smoke_detected": 1}


@pytest.mark.parametrize("texte, code", [
    ("pas du json", "json"),
    (msg(timestamp="hier"), "timestamp"),
    (msg(data={"temperature": 999}), "hors_plage"),
    (msg(data={"temperature": "chaud"}), "type_valeur"),
    (msg(unit="F"), "unite"),
    (msg(data={"co2": 500}), "metrique"),
    (msg(sensor_type="HUM"), "incoherent"),
    (msg(sensor_id="COP-TEMP-999"), "incoherent"),
    (msg(schema_version=2), "version"),
])
def test_messages_invalides(texte, code):
    assert code_erreur(T_TEMP, texte) == code


def test_champ_manquant():
    texte = json.loads(msg()); del texte["timestamp"]
    assert code_erreur(T_TEMP, json.dumps(texte)) == "champ_manquant"


def test_capteur_inconnu_et_desactive():
    t = "copernic/COP/0B/0B240/COP-XXX-001/telemetry"
    assert code_erreur(t, msg(sensor_id="COP-XXX-001")) == "capteur_inconnu"
    t = "copernic/COP/0B/0B240/COP-OFF-001/telemetry"
    assert code_erreur(t, msg(sensor_id="COP-OFF-001")) == "capteur_desactive"


def test_mauvais_topic():
    assert code_erreur("autre/chose", msg()) == "topic"

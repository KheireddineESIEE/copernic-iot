import time

import pytest
from pydantic import ValidationError

from app.auth import creer_jeton, hacher_mot_de_passe, lire_jeton, verifier_mot_de_passe
from app.schemas import SensorCreate, SensorUpdate, Threshold


def test_mot_de_passe_hache_et_verifie():
    stocke = hacher_mot_de_passe("secret123")
    assert "secret123" not in stocke
    assert verifier_mot_de_passe("secret123", stocke)
    assert not verifier_mot_de_passe("mauvais", stocke)


def test_deux_hachages_differents_pour_le_meme_mot_de_passe():
    assert hacher_mot_de_passe("abc") != hacher_mot_de_passe("abc")


def test_hachage_illisible_refuse():
    assert not verifier_mot_de_passe("abc", "n'importe quoi")


def test_jeton_valide():
    jeton, _ = creer_jeton(1, "admin@copernic.fr", "admin")
    donnees = lire_jeton(jeton)
    assert donnees["email"] == "admin@copernic.fr"
    assert donnees["role"] == "admin"


def test_jeton_modifie_refuse():
    jeton, _ = creer_jeton(1, "lecture@copernic.fr", "viewer")
    contenu, signature = jeton.split(".")
    faux, _ = creer_jeton(1, "lecture@copernic.fr", "admin")
    assert lire_jeton(faux.split(".")[0] + "." + signature) is None


def test_jeton_expire_refuse():
    jeton, expire = creer_jeton(1, "a@b.fr", "admin", maintenant=time.time() - 100 * 3600)
    assert lire_jeton(jeton) is None


def test_jeton_mal_forme_refuse():
    assert lire_jeton("abc") is None
    assert lire_jeton("a.b.c") is None


def capteur(**modifs):
    base = {"external_id": "COP-TEMP-099", "name": "Test (simulé)", "type_code": "TEMP", "room_id": 1}
    base.update(modifs)
    return base


def test_capteur_valide():
    c = SensorCreate(**capteur())
    assert c.admin_status == "active"


@pytest.mark.parametrize("identifiant", ["cop-temp-1", "AB", "COP TEMP", "-COP-1", "X" * 60])
def test_identifiant_invalide(identifiant):
    with pytest.raises(ValidationError):
        SensorCreate(**capteur(external_id=identifiant))


def test_etat_administratif_inconnu():
    with pytest.raises(ValidationError):
        SensorCreate(**capteur(admin_status="supprime"))


def test_date_dans_le_futur_refusee():
    with pytest.raises(ValidationError):
        SensorCreate(**capteur(installed_at="2999-01-01"))


def test_seuil_min_plus_grand_que_max():
    with pytest.raises(ValidationError):
        Threshold(metric="temperature", min_value=30, max_value=10)


def test_seuil_sans_borne():
    with pytest.raises(ValidationError):
        Threshold(metric="temperature")


def test_deux_seuils_pour_la_meme_grandeur():
    seuil = {"metric": "temperature", "min_value": 10, "max_value": 20}
    with pytest.raises(ValidationError):
        SensorCreate(**capteur(thresholds=[seuil, seuil]))


def test_modification_partielle():
    u = SensorUpdate(name="Nouveau nom")
    assert u.model_dump(exclude_unset=True) == {"name": "Nouveau nom"}


def test_lecture_des_dernieres_mesures():
    from app.mesures import lire_csv
    texte = (
        ",result,table,_field,_time,_value,sensor_id\r\n"
        ",_result,0,temperature,2026-12-10T17:00:00Z,21.4,COP-TEMP-001\r\n"
        ",_result,1,humidity,2026-12-10T17:00:01Z,46.2,COP-ENV-001\r\n"
        "\r\n"
        ",result,table,_field,_time,_value,sensor_id\r\n"
        ",_result,2,presence,2026-12-10T17:00:03Z,true,COP-PRES-001\r\n"
    )
    r = lire_csv(texte)
    assert r["COP-TEMP-001"]["valeurs"] == {"temperature": 21.4}
    assert r["COP-PRES-001"]["valeurs"]["presence"] is True
    assert r["COP-ENV-001"]["time"] == "2026-12-10T17:00:01Z"


# ---------- alarmes ----------
from app.alarmes import calculer_alarmes


def fiche_capteur(ext, type_code, statut="online"):
    return {"external_id": ext, "type_code": type_code, "room_code": "0B240", "floor_code": "0B",
            "building_id": 1, "communication_status": statut}


def test_alarme_temperature_avec_seuil_du_capteur():
    a = calculer_alarmes([fiche_capteur("T1", "TEMP")], {"T1": {"temperature": (16.0, 25.0)}},
                         {"T1": {"valeurs": {"temperature": 26.4}}})
    assert [x["categorie"] for x in a] == ["temperature"]
    assert "26.4" in a[0]["message"] and "max 25" in a[0]["message"]


def test_seuils_par_defaut_et_valeurs_normales():
    mesures = {"E1": {"valeurs": {"temperature": 22.0, "humidity": 45.0, "co2": 1200.0}}}
    a = calculer_alarmes([fiche_capteur("E1", "ENV")], {}, mesures)
    assert [x["categorie"] for x in a] == ["co2"]


def test_fumee_presence_et_hors_ligne():
    capteurs = [fiche_capteur("S1", "SMOKE"), fiche_capteur("P1", "PRESENCE"), fiche_capteur("H1", "HUM", "offline"),
                fiche_capteur("U1", "TEMP", "unknown")]
    mesures = {"S1": {"valeurs": {"smoke_detected": True}}, "P1": {"valeurs": {"presence": False}},
               "H1": {"valeurs": {"humidity": 99.0}}, "U1": {"valeurs": {"temperature": 50.0}}}
    a = calculer_alarmes(capteurs, {}, mesures)
    assert [(x["external_id"], x["categorie"]) for x in a] == [("S1", "fumee"), ("H1", "hors_ligne")]

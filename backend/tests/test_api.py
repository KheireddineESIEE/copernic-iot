import os
import time

import pytest

pytestmark = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="test d'intégration : lancer avec une base PostgreSQL (voir README)",
)

os.environ.setdefault("ADMIN_EMAIL", "admin@test.fr")
os.environ.setdefault("ADMIN_PASSWORD", "admin-test")
os.environ.setdefault("VIEWER_EMAIL", "lecture@test.fr")
os.environ.setdefault("VIEWER_PASSWORD", "lecture-test")
os.environ.setdefault("API_SERVICE_TOKEN", "jeton-service-test")


@pytest.fixture(scope="module")
def client():
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        yield c


def entete(client, email, mot_de_passe):
    r = client.post("/api/auth/login", json={"email": email, "password": mot_de_passe})
    assert r.status_code == 200
    return {"Authorization": "Bearer " + r.json()["token"]}


@pytest.fixture(scope="module")
def admin(client):
    return entete(client, os.environ["ADMIN_EMAIL"], os.environ["ADMIN_PASSWORD"])


@pytest.fixture(scope="module")
def lecture(client):
    return entete(client, os.environ["VIEWER_EMAIL"], os.environ["VIEWER_PASSWORD"])


def test_sante_sans_connexion(client):
    assert client.get("/api/health").status_code == 200


def test_mauvais_mot_de_passe(client):
    r = client.post("/api/auth/login", json={"email": os.environ["ADMIN_EMAIL"], "password": "faux"})
    assert r.status_code == 401


def test_lecture_sans_jeton_refusee(client):
    assert client.get("/api/sensors").status_code == 401


def test_jeton_invalide_refuse(client):
    assert client.get("/api/sensors", headers={"Authorization": "Bearer abc.def"}).status_code == 401


def test_jeton_de_service_peut_lire(client):
    r = client.get("/api/sensors", headers={"Authorization": "Bearer jeton-service-test"})
    assert r.status_code == 200


def test_jeton_de_service_ne_peut_pas_ecrire(client):
    r = client.post("/api/sensors", headers={"Authorization": "Bearer jeton-service-test"}, json={})
    assert r.status_code == 403


def test_liste_paginee(client, lecture):
    r = client.get("/api/sensors?page_size=2", headers=lecture)
    corps = r.json()
    assert r.status_code == 200
    assert len(corps["items"]) <= 2 and corps["page_size"] == 2 and corps["total"] >= 1


def test_lecture_seule_ne_peut_pas_creer(client, lecture):
    r = client.post("/api/sensors", headers=lecture,
                    json={"external_id": "COP-TEST-100", "name": "Test", "type_code": "TEMP", "room_id": 1})
    assert r.status_code == 403


def test_cycle_complet(client, admin):
    nouveau = {"external_id": f"COP-TEST-{int(time.time())}", "name": "Test intégration (simulé)",
               "type_code": "TEMP", "room_id": 1, "company_id": 1,
               "thresholds": [{"metric": "temperature", "min_value": 16, "max_value": 28}]}
    r = client.post("/api/sensors", headers=admin, json=nouveau)
    assert r.status_code == 201
    capteur = r.json()
    assert capteur["communication_status"] == "unknown"
    assert capteur["thresholds"][0]["max_value"] == 28

    assert client.post("/api/sensors", headers=admin, json=nouveau).status_code == 409

    r = client.patch(f"/api/sensors/{capteur['id']}", headers=admin, json={"admin_status": "maintenance"})
    assert r.status_code == 200 and r.json()["admin_status"] == "maintenance"

    assert client.delete(f"/api/sensors/{capteur['id']}", headers=admin).status_code == 204
    r = client.get(f"/api/sensors/{capteur['id']}", headers=admin)
    assert r.json()["admin_status"] == "disabled"


def test_donnees_invalides(client, admin):
    r = client.post("/api/sensors", headers=admin,
                    json={"external_id": "mauvais id", "name": "X", "type_code": "TEMP", "room_id": 1})
    assert r.status_code == 422


def test_type_inconnu(client, admin):
    r = client.post("/api/sensors", headers=admin,
                    json={"external_id": "COP-TEST-102", "name": "Test", "type_code": "XXX", "room_id": 1})
    assert r.status_code == 422


def test_capteur_introuvable(client, admin):
    assert client.get("/api/sensors/999999", headers=admin).status_code == 404


def test_resume_du_tableau_de_bord(client, admin):
    r = client.get("/api/dashboard/summary", headers=admin)
    assert r.status_code == 200 and r.json()["total"] >= 1


def test_etages_et_salles(client, admin, lecture):
    niveau = int(time.time()) % 80 + 15
    code = f"T{niveau}"
    batiment = client.get("/api/buildings", headers=admin).json()[0]["id"]
    r = client.post("/api/floors", headers=lecture, json={"building_id": batiment, "code": code, "label": "Test", "level_number": niveau})
    assert r.status_code == 403

    r = client.post("/api/floors", headers=admin, json={"building_id": batiment, "code": code, "label": "Étage de test", "level_number": niveau})
    assert r.status_code == 201
    etage = r.json()
    assert client.post("/api/floors", headers=admin,
                       json={"building_id": batiment, "code": code, "label": "Doublon", "level_number": niveau}).status_code == 409

    r = client.post("/api/rooms", headers=admin, json={"floor_id": etage["id"], "room_code": code + "01", "name": "Salle test"})
    assert r.status_code == 201
    salle = r.json()
    assert client.post("/api/rooms", headers=admin,
                       json={"floor_id": etage["id"], "room_code": code + "01", "name": "Doublon"}).status_code == 409

    assert client.delete(f"/api/floors/{etage['id']}", headers=admin).status_code == 204
    assert client.get(f"/api/rooms?floor_id={etage['id']}", headers=admin).json() == []


def test_batiment_et_deplacement_des_capteurs(client, admin):
    code = f"B{int(time.time()) % 100000}"
    r = client.post("/api/buildings", headers=admin, json={"code": code, "name": "Bâtiment de test"})
    assert r.status_code == 201
    batiment = r.json()
    assert client.post("/api/buildings", headers=admin, json={"code": code, "name": "Doublon"}).status_code == 409

    etage = client.post("/api/floors", headers=admin,
                        json={"building_id": batiment["id"], "code": "0B", "label": "RDC", "level_number": 0}).json()
    s1 = client.post("/api/rooms", headers=admin, json={"floor_id": etage["id"], "room_code": "A1"}).json()
    s2 = client.post("/api/rooms", headers=admin, json={"floor_id": etage["id"], "room_code": "A2"}).json()
    capteur = client.post("/api/sensors", headers=admin, json={
        "external_id": f"COP-MOVE-{int(time.time())}", "name": "Test déplacement",
        "type_code": "TEMP", "room_id": s1["id"]}).json()
    assert capteur["building"]["code"] == code

    assert client.delete(f"/api/rooms/{s1['id']}", headers=admin).status_code == 409
    assert client.delete(f"/api/rooms/{s1['id']}?move_to={s2['id']}", headers=admin).status_code == 204
    assert client.get(f"/api/sensors/{capteur['id']}", headers=admin).json()["room"] == "A2"

    assert client.delete(f"/api/buildings/{batiment['id']}", headers=admin).status_code == 409
    r = client.get(f"/api/sensors?building_id={batiment['id']}", headers=admin)
    assert r.json()["total"] == 1


def test_alarmes_lisibles_par_un_visiteur(client, lecture):
    r = client.get("/api/alarms", headers=lecture)
    assert r.status_code == 200
    assert isinstance(r.json(), list)


def test_simulation_reservee_a_l_admin(client, admin, lecture):
    assert client.post("/api/simulation/fumee", headers=lecture).status_code == 403
    assert client.post("/api/simulation/inconnue", headers=admin).status_code == 422
    # sans Node-RED (test hors Docker), l'API répond 503 au lieu de planter
    assert client.post("/api/simulation/fumee", headers=admin).status_code in (200, 503)

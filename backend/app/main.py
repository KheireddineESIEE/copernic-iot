import os
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Response
from psycopg import errors

from .auth import (administrateur, creer_jeton, hacher_mot_de_passe,
                   utilisateur_connecte, verifier_mot_de_passe)
from .db import pool
from .alarmes import ACTIONS_SIMULATION, appeler_nodered, calculer_alarmes
from .mesures import dernieres_mesures
from .schemas import BuildingCreate, FloorCreate, Login, RoomCreate, SensorCreate, SensorUpdate

OFFLINE_AFTER_SECONDS = int(os.environ.get("OFFLINE_AFTER_SECONDS", "60"))

@asynccontextmanager
async def lifespan(app: FastAPI):
    pool.open(wait=True)
    creer_comptes()
    yield
    pool.close()

app = FastAPI(title="API Copernic", version="1.1", lifespan=lifespan)

LECTURE = [Depends(utilisateur_connecte)]
ECRITURE = [Depends(administrateur)]


def creer_comptes():
    comptes = [
        (os.environ.get("ADMIN_EMAIL"), os.environ.get("ADMIN_PASSWORD"), "admin"),
        (os.environ.get("VIEWER_EMAIL"), os.environ.get("VIEWER_PASSWORD"), "viewer"),
    ]
    with pool.connection() as conn:
        for email, mot_de_passe, role in comptes:
            if not email or not mot_de_passe:
                continue
            conn.execute(
                """INSERT INTO app_user (email, password_hash, role) VALUES (%s, %s, %s)
                   ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash,
                                                     role = EXCLUDED.role""",
                [email.lower(), hacher_mot_de_passe(mot_de_passe), role],
            )

SENSOR_SELECT = """
SELECT s.id, s.external_id, s.name, s.model, s.serial_number, s.installed_at,
       s.admin_status, s.last_seen, s.created_at, s.updated_at,
       CASE
         WHEN s.last_seen IS NULL THEN 'unknown'
         WHEN s.last_seen > now() - make_interval(secs => %(offline)s) THEN 'online'
         ELSE 'offline'
       END AS communication_status,
       t.code AS type_code, t.label AS type_label, t.unit,
       r.id AS room_id, r.room_code, r.name AS room_name,
       f.id AS floor_id, f.code AS floor_code,
       b.id AS building_id, b.code AS building_code, b.name AS building_name,
       c.id AS company_id, c.name AS company_name
FROM sensor s
JOIN sensor_type t  ON t.id = s.type_id
JOIN room r         ON r.id = s.room_id
JOIN floor f        ON f.id = r.floor_id
JOIN building b     ON b.id = f.building_id
LEFT JOIN company c ON c.id = s.company_id
"""

SORT_COLUMNS = {
    "external_id": "external_id",
    "name": "name",
    "type": "type_code",
    "floor": "floor_code",
    "room": "room_code",
    "company": "company_name",
    "last_seen": "last_seen",
}

def format_sensor(row):
    return {
        "id": row["id"],
        "external_id": row["external_id"],
        "name": row["name"],
        "type": {"code": row["type_code"], "label": row["type_label"], "unit": row["unit"]},
        "building": {"id": row["building_id"], "code": row["building_code"], "name": row["building_name"]},
        "floor": row["floor_code"],
        "floor_id": row["floor_id"],
        "room": row["room_code"],
        "room_id": row["room_id"],
        "room_name": row["room_name"],
        "company": row["company_name"],
        "company_id": row["company_id"],
        "model": row["model"],
        "serial_number": row["serial_number"],
        "installed_at": row["installed_at"],
        "admin_status": row["admin_status"],
        "communication_status": row["communication_status"],
        "last_seen": row["last_seen"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }

def get_sensor_or_404(conn, sensor_id: int):
    row = conn.execute(
        SENSOR_SELECT + " WHERE s.id = %(id)s",
        {"offline": OFFLINE_AFTER_SECONDS, "id": sensor_id},
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Capteur introuvable")
    sensor = format_sensor(row)
    sensor["thresholds"] = conn.execute(
        "SELECT metric, min_value, max_value FROM sensor_threshold WHERE sensor_id = %s ORDER BY metric",
        [sensor_id],
    ).fetchall()
    return sensor

def save_thresholds(conn, sensor_id: int, thresholds):
    conn.execute("DELETE FROM sensor_threshold WHERE sensor_id = %s", [sensor_id])
    for t in thresholds:
        conn.execute(
            "INSERT INTO sensor_threshold (sensor_id, metric, min_value, max_value) VALUES (%s, %s, %s, %s)",
            [sensor_id, t.metric, t.min_value, t.max_value],
        )

def check_references(conn, type_code=None, room_id=None, company_id=None):
    type_id = None
    if type_code is not None:
        found = conn.execute("SELECT id FROM sensor_type WHERE code = %s", [type_code]).fetchone()
        if found is None:
            raise HTTPException(status_code=422, detail=f"Type de capteur inconnu : {type_code}")
        type_id = found["id"]
    if room_id is not None:
        if conn.execute("SELECT 1 FROM room WHERE id = %s", [room_id]).fetchone() is None:
            raise HTTPException(status_code=422, detail=f"Salle inconnue : {room_id}")
    if company_id is not None:
        if conn.execute("SELECT 1 FROM company WHERE id = %s", [company_id]).fetchone() is None:
            raise HTTPException(status_code=422, detail=f"Société inconnue : {company_id}")
    return type_id

@app.get("/api/health")
def health():
    with pool.connection() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok"}

@app.post("/api/auth/login")
def login(body: Login):
    with pool.connection() as conn:
        user = conn.execute(
            "SELECT id, email, password_hash, role FROM app_user WHERE email = %s",
            [body.email.lower()],
        ).fetchone()
    if user is None or not verifier_mot_de_passe(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Email ou mot de passe incorrect")
    jeton, expire = creer_jeton(user["id"], user["email"], user["role"])
    return {"token": jeton, "expires_at": expire,
            "user": {"email": user["email"], "role": user["role"]}}

@app.get("/api/auth/me")
def moi(utilisateur: dict = Depends(utilisateur_connecte)):
    return {"email": utilisateur["email"], "role": utilisateur["role"]}

@app.get("/api/sensors", dependencies=LECTURE)
def list_sensors(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    building_id: int | None = Query(None, gt=0),
    floor_id: int | None = Query(None, gt=0),
    room_id: int | None = Query(None, gt=0),
    type: str | None = Query(None, max_length=20),
    company_id: int | None = Query(None, gt=0),
    status: Literal["online", "offline", "unknown", "maintenance"] | None = None,
    admin_status: Literal["active", "disabled", "maintenance"] | None = None,
    q: str | None = Query(None, max_length=100),
    sort: Literal["external_id", "name", "type", "floor", "room", "company", "last_seen"] = "external_id",
    order: Literal["asc", "desc"] = "asc",
):
    where = []
    params = {"offline": OFFLINE_AFTER_SECONDS}
    if building_id:
        where.append("b.id = %(building_id)s"); params["building_id"] = building_id
    if floor_id:
        where.append("f.id = %(floor_id)s"); params["floor_id"] = floor_id
    if room_id:
        where.append("r.id = %(room_id)s"); params["room_id"] = room_id
    if type:
        where.append("t.code = %(type)s"); params["type"] = type
    if company_id:
        where.append("c.id = %(company_id)s"); params["company_id"] = company_id
    if admin_status:
        where.append("s.admin_status = %(admin_status)s"); params["admin_status"] = admin_status
    if q:
        where.append("(s.name ILIKE %(q)s OR s.external_id ILIKE %(q)s)"); params["q"] = f"%{q}%"

    base = f"SELECT * FROM ({SENSOR_SELECT}"
    base += (" WHERE " + " AND ".join(where)) if where else ""
    base += ") AS x"
    if status == "maintenance":
        base += " WHERE x.admin_status = 'maintenance'"
    elif status:
        base += " WHERE x.communication_status = %(status)s AND x.admin_status <> 'maintenance'"
        params["status"] = status

    sort_sql = SORT_COLUMNS[sort]
    params["limit"] = page_size
    params["offset"] = (page - 1) * page_size

    with pool.connection() as conn:
        total = conn.execute(f"SELECT count(*) AS n FROM ({base}) AS y", params).fetchone()["n"]
        rows = conn.execute(
            f"{base} ORDER BY x.{sort_sql} {order.upper()} NULLS LAST, x.id"
            " LIMIT %(limit)s OFFSET %(offset)s",
            params,
        ).fetchall()

    return {
        "items": [format_sensor(r) for r in rows],
        "page": page,
        "page_size": page_size,
        "total": total,
    }

@app.get("/api/measurements/latest", dependencies=LECTURE)
def latest_measurements(building_id: int | None = Query(None, gt=0)):
    sql = """SELECT s.external_id FROM sensor s JOIN room r ON r.id = s.room_id
             JOIN floor f ON f.id = r.floor_id WHERE s.admin_status <> 'disabled'"""
    params = []
    if building_id:
        sql += " AND f.building_id = %s"
        params.append(building_id)
    with pool.connection() as conn:
        ids = [r["external_id"] for r in conn.execute(sql, params).fetchall()]
    try:
        return dernieres_mesures(ids)
    except Exception:
        raise HTTPException(status_code=503, detail="InfluxDB ne répond pas pour le moment")

@app.get("/api/alarms", dependencies=LECTURE)
def alarms(building_id: int | None = Query(None, gt=0)):
    sql = SENSOR_SELECT + " WHERE s.admin_status = 'active'"
    params = {"offline": OFFLINE_AFTER_SECONDS}
    if building_id:
        sql += " AND b.id = %(building_id)s"
        params["building_id"] = building_id
    with pool.connection() as conn:
        capteurs = conn.execute(sql, params).fetchall()
        seuils = {}
        for r in conn.execute(
            """SELECT s.external_id, t.metric, t.min_value, t.max_value
               FROM sensor_threshold t JOIN sensor s ON s.id = t.sensor_id"""
        ).fetchall():
            seuils.setdefault(r["external_id"], {})[r["metric"]] = (
                None if r["min_value"] is None else float(r["min_value"]),
                None if r["max_value"] is None else float(r["max_value"]),
            )
    try:
        mesures = dernieres_mesures([c["external_id"] for c in capteurs if c["communication_status"] == "online"])
    except Exception:
        mesures = {}
    return calculer_alarmes(capteurs, seuils, mesures)

@app.get("/api/simulation", dependencies=LECTURE)
def simulation_state():
    try:
        return appeler_nodered("GET", "/simulation/etat")
    except Exception:
        raise HTTPException(status_code=503, detail="Node-RED ne répond pas pour le moment")

@app.post("/api/simulation/{action}", dependencies=ECRITURE)
def simulation_action(action: Literal[ACTIONS_SIMULATION]):
    try:
        return appeler_nodered("POST", f"/simulation/{action}")
    except Exception:
        raise HTTPException(status_code=503, detail="Node-RED ne répond pas pour le moment")

@app.get("/api/sensors/{sensor_id}", dependencies=LECTURE)
def get_sensor(sensor_id: int):
    with pool.connection() as conn:
        return get_sensor_or_404(conn, sensor_id)

@app.post("/api/sensors", status_code=201, dependencies=ECRITURE)
def create_sensor(body: SensorCreate):
    with pool.connection() as conn:
        type_id = check_references(conn, body.type_code, body.room_id, body.company_id)
        try:
            new_id = conn.execute(
                """INSERT INTO sensor (external_id, name, type_id, room_id, company_id,
                                       model, serial_number, installed_at, admin_status)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
                [body.external_id, body.name, type_id, body.room_id, body.company_id,
                 body.model, body.serial_number, body.installed_at, body.admin_status],
            ).fetchone()["id"]
        except errors.UniqueViolation:
            raise HTTPException(status_code=409, detail=f"L'identifiant {body.external_id} existe déjà")
        save_thresholds(conn, new_id, body.thresholds)
        return get_sensor_or_404(conn, new_id)

@app.patch("/api/sensors/{sensor_id}", dependencies=ECRITURE)
def update_sensor(sensor_id: int, body: SensorUpdate):
    changes = body.model_dump(exclude_unset=True)
    thresholds = changes.pop("thresholds", None)
    if not changes and thresholds is None:
        raise HTTPException(status_code=400, detail="Aucun champ à modifier")
    for required in ("name", "type_code", "room_id", "admin_status"):
        if required in changes and changes[required] is None:
            raise HTTPException(status_code=422, detail=f"Le champ {required} ne peut pas être vide")

    with pool.connection() as conn:
        get_sensor_or_404(conn, sensor_id)
        type_id = check_references(conn, changes.get("type_code"), changes.get("room_id"),
                                   changes.get("company_id"))
        if "type_code" in changes:
            changes["type_id"] = type_id
            del changes["type_code"]

        set_sql = "".join(f"{col} = %({col})s, " for col in changes)
        conn.execute(
            f"UPDATE sensor SET {set_sql}updated_at = now() WHERE id = %(id)s",
            {**changes, "id": sensor_id},
        )
        if thresholds is not None:
            save_thresholds(conn, sensor_id, body.thresholds)
        return get_sensor_or_404(conn, sensor_id)

@app.delete("/api/sensors/{sensor_id}", status_code=204, dependencies=ECRITURE)
def disable_sensor(sensor_id: int):
    with pool.connection() as conn:
        get_sensor_or_404(conn, sensor_id)
        conn.execute(
            "UPDATE sensor SET admin_status = 'disabled', updated_at = now() WHERE id = %s",
            [sensor_id],
        )
    return Response(status_code=204)

@app.get("/api/buildings", dependencies=LECTURE)
def list_buildings():
    with pool.connection() as conn:
        return conn.execute(
            """SELECT b.id, b.code, b.name, b.address,
                      (SELECT count(*) FROM floor f WHERE f.building_id = b.id) AS floors,
                      (SELECT count(*) FROM sensor s JOIN room r ON r.id = s.room_id
                         JOIN floor f ON f.id = r.floor_id WHERE f.building_id = b.id) AS sensors
               FROM building b ORDER BY b.name"""
        ).fetchall()

@app.post("/api/buildings", status_code=201, dependencies=ECRITURE)
def create_building(body: BuildingCreate):
    with pool.connection() as conn:
        try:
            return conn.execute(
                "INSERT INTO building (code, name, address) VALUES (%s, %s, %s) RETURNING id, code, name, address",
                [body.code, body.name, body.address],
            ).fetchone()
        except errors.UniqueViolation:
            raise HTTPException(status_code=409, detail=f"Un bâtiment avec le code {body.code} existe déjà")

def compter_capteurs(conn, condition, valeur):
    return conn.execute(
        f"""SELECT count(*) AS n FROM sensor s JOIN room r ON r.id = s.room_id
            JOIN floor f ON f.id = r.floor_id WHERE {condition}""",
        [valeur],
    ).fetchone()["n"]

@app.delete("/api/buildings/{building_id}", status_code=204, dependencies=ECRITURE)
def delete_building(building_id: int):
    with pool.connection() as conn:
        if conn.execute("SELECT 1 FROM building WHERE id = %s", [building_id]).fetchone() is None:
            raise HTTPException(status_code=404, detail="Bâtiment introuvable")
        if compter_capteurs(conn, "f.building_id = %s", building_id):
            raise HTTPException(status_code=409, detail="Ce bâtiment contient encore des capteurs : déplacez-les avant de le supprimer")
        conn.execute("DELETE FROM room WHERE floor_id IN (SELECT id FROM floor WHERE building_id = %s)", [building_id])
        conn.execute("DELETE FROM floor WHERE building_id = %s", [building_id])
        conn.execute("DELETE FROM building WHERE id = %s", [building_id])
    return Response(status_code=204)

@app.get("/api/floors", dependencies=LECTURE)
def list_floors(building_id: int | None = Query(None, gt=0)):
    sql = """SELECT f.id, f.code, f.label, f.level_number, f.building_id, b.code AS building
             FROM floor f JOIN building b ON b.id = f.building_id"""
    params = []
    if building_id:
        sql += " WHERE f.building_id = %s"
        params.append(building_id)
    with pool.connection() as conn:
        return conn.execute(sql + " ORDER BY b.name, f.level_number", params).fetchall()

@app.get("/api/rooms", dependencies=LECTURE)
def list_rooms(floor_id: int | None = Query(None, gt=0), building_id: int | None = Query(None, gt=0)):
    sql = """SELECT r.id, r.floor_id, r.room_code, r.name, r.description, f.building_id,
                    (SELECT count(*) FROM sensor s WHERE s.room_id = r.id) AS sensors
             FROM room r JOIN floor f ON f.id = r.floor_id WHERE true"""
    params = []
    if floor_id:
        sql += " AND r.floor_id = %s"
        params.append(floor_id)
    if building_id:
        sql += " AND f.building_id = %s"
        params.append(building_id)
    with pool.connection() as conn:
        return conn.execute(sql + " ORDER BY r.room_code", params).fetchall()

@app.post("/api/floors", status_code=201, dependencies=ECRITURE)
def create_floor(body: FloorCreate):
    with pool.connection() as conn:
        if conn.execute("SELECT 1 FROM building WHERE id = %s", [body.building_id]).fetchone() is None:
            raise HTTPException(status_code=422, detail=f"Bâtiment inconnu : {body.building_id}")
        try:
            return conn.execute(
                """INSERT INTO floor (building_id, code, label, level_number)
                   VALUES (%s, %s, %s, %s)
                   RETURNING id, code, label, level_number, building_id""",
                [body.building_id, body.code, body.label, body.level_number],
            ).fetchone()
        except errors.UniqueViolation:
            raise HTTPException(status_code=409, detail="Un étage avec ce code ou ce niveau existe déjà")

@app.delete("/api/floors/{floor_id}", status_code=204, dependencies=ECRITURE)
def delete_floor(floor_id: int):
    with pool.connection() as conn:
        if conn.execute("SELECT 1 FROM floor WHERE id = %s", [floor_id]).fetchone() is None:
            raise HTTPException(status_code=404, detail="Étage introuvable")
        if compter_capteurs(conn, "f.id = %s", floor_id):
            raise HTTPException(status_code=409, detail="Cet étage contient encore des capteurs : déplacez-les avant de le supprimer")
        conn.execute("DELETE FROM room WHERE floor_id = %s", [floor_id])
        conn.execute("DELETE FROM floor WHERE id = %s", [floor_id])
    return Response(status_code=204)

@app.post("/api/rooms", status_code=201, dependencies=ECRITURE)
def create_room(body: RoomCreate):
    with pool.connection() as conn:
        if conn.execute("SELECT 1 FROM floor WHERE id = %s", [body.floor_id]).fetchone() is None:
            raise HTTPException(status_code=422, detail=f"Étage inconnu : {body.floor_id}")
        try:
            return conn.execute(
                """INSERT INTO room (floor_id, room_code, name, description) VALUES (%s, %s, %s, %s)
                   RETURNING id, floor_id, room_code, name, description""",
                [body.floor_id, body.room_code, body.name or None, body.description],
            ).fetchone()
        except errors.UniqueViolation:
            raise HTTPException(status_code=409, detail=f"La salle {body.room_code} existe déjà à cet étage")

@app.delete("/api/rooms/{room_id}", status_code=204, dependencies=ECRITURE)
def delete_room(room_id: int, move_to: int | None = Query(None, gt=0)):
    with pool.connection() as conn:
        if conn.execute("SELECT 1 FROM room WHERE id = %s", [room_id]).fetchone() is None:
            raise HTTPException(status_code=404, detail="Salle introuvable")
        if conn.execute("SELECT 1 FROM sensor WHERE room_id = %s", [room_id]).fetchone():
            if move_to is None:
                raise HTTPException(status_code=409, detail="Des capteurs sont déclarés dans cette salle : choisissez une salle où les déplacer")
            if move_to == room_id or conn.execute("SELECT 1 FROM room WHERE id = %s", [move_to]).fetchone() is None:
                raise HTTPException(status_code=422, detail="Salle de destination invalide")
            conn.execute("UPDATE sensor SET room_id = %s, updated_at = now() WHERE room_id = %s", [move_to, room_id])
        conn.execute("DELETE FROM room WHERE id = %s", [room_id])
    return Response(status_code=204)

@app.get("/api/sensor-types", dependencies=LECTURE)
def list_sensor_types():
    with pool.connection() as conn:
        return conn.execute("SELECT id, code, label, unit FROM sensor_type ORDER BY code").fetchall()

@app.get("/api/companies", dependencies=LECTURE)
def list_companies():
    with pool.connection() as conn:
        return conn.execute("SELECT id, name, contact_email, phone FROM company ORDER BY name").fetchall()

@app.get("/api/dashboard/summary", dependencies=LECTURE)
def dashboard_summary(building_id: int | None = Query(None, gt=0)):
    filtre = " WHERE b.id = %(building_id)s" if building_id else ""
    with pool.connection() as conn:
        rows = conn.execute(
            f"SELECT communication_status, admin_status, type_code, floor_code FROM ({SENSOR_SELECT}{filtre}) AS x",
            {"offline": OFFLINE_AFTER_SECONDS, "building_id": building_id},
        ).fetchall()

    def count(cond):
        return sum(1 for r in rows if cond(r))

    by_type, by_floor = {}, {}
    for r in rows:
        by_type[r["type_code"]] = by_type.get(r["type_code"], 0) + 1
        by_floor[r["floor_code"]] = by_floor.get(r["floor_code"], 0) + 1

    return {
        "total": len(rows),
        "active": count(lambda r: r["admin_status"] == "active"),
        "disabled": count(lambda r: r["admin_status"] == "disabled"),
        "maintenance": count(lambda r: r["admin_status"] == "maintenance"),
        "online": count(lambda r: r["communication_status"] == "online"),
        "offline": count(lambda r: r["communication_status"] == "offline"),
        "unknown": count(lambda r: r["communication_status"] == "unknown"),
        "by_type": by_type,
        "by_floor": by_floor,
    }

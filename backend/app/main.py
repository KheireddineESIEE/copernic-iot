# API REST du projet Copernic.
# C'est le seul programme qui a le droit de parler à PostgreSQL :
# le site web passe toujours par ces routes.
import os
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Response
from psycopg import errors

from .db import pool
from .schemas import SensorCreate, SensorUpdate

# Un capteur est "en ligne" si son dernier message date de moins de X secondes.
OFFLINE_AFTER_SECONDS = int(os.environ.get("OFFLINE_AFTER_SECONDS", "60"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    pool.open(wait=True)  # au démarrage : on ouvre les connexions
    yield
    pool.close()          # à l'arrêt : on les ferme proprement


app = FastAPI(title="API Copernic", version="1.0", lifespan=lifespan)


# Morceau de requête SQL réutilisé partout : la fiche capteur avec son type,
# sa salle, son étage et sa société (les JOIN relient les tables entre elles).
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
       c.id AS company_id, c.name AS company_name
FROM sensor s
JOIN sensor_type t  ON t.id = s.type_id
JOIN room r         ON r.id = s.room_id
JOIN floor f        ON f.id = r.floor_id
LEFT JOIN company c ON c.id = s.company_id
"""

# Colonnes autorisées pour le tri (liste fermée : on ne met jamais
# directement dans le SQL un texte envoyé par l'utilisateur).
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
    """Met une ligne SQL au format JSON décrit dans le sujet."""
    return {
        "id": row["id"],
        "external_id": row["external_id"],
        "name": row["name"],
        "type": {"code": row["type_code"], "label": row["type_label"], "unit": row["unit"]},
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
    """Remplace tous les seuils d'un capteur par la nouvelle liste."""
    conn.execute("DELETE FROM sensor_threshold WHERE sensor_id = %s", [sensor_id])
    for t in thresholds:
        conn.execute(
            "INSERT INTO sensor_threshold (sensor_id, metric, min_value, max_value) VALUES (%s, %s, %s, %s)",
            [sensor_id, t.metric, t.min_value, t.max_value],
        )


def check_references(conn, type_code=None, room_id=None, company_id=None):
    """Vérifie que le type, la salle et la société existent. Renvoie l'id du type."""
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


# ---------- Santé du service ----------

@app.get("/api/health")
def health():
    with pool.connection() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok"}


# ---------- Capteurs ----------

@app.get("/api/sensors")
def list_sensors(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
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
    # On construit la clause WHERE morceau par morceau, avec des paramètres
    # (%(nom)s) : PostgreSQL reçoit les valeurs à part, ce qui empêche
    # les injections SQL.
    where = []
    params = {"offline": OFFLINE_AFTER_SECONDS}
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
    # L'état "maintenance" vient de l'état administratif, les autres du dernier message.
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


@app.get("/api/sensors/{sensor_id}")
def get_sensor(sensor_id: int):
    with pool.connection() as conn:
        return get_sensor_or_404(conn, sensor_id)


@app.post("/api/sensors", status_code=201)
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


@app.patch("/api/sensors/{sensor_id}")
def update_sensor(sensor_id: int, body: SensorUpdate):
    changes = body.model_dump(exclude_unset=True)  # seulement les champs envoyés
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

        # Les noms de colonnes viennent du modèle Pydantic (liste fermée),
        # les valeurs passent en paramètres.
        set_sql = "".join(f"{col} = %({col})s, " for col in changes)
        conn.execute(
            f"UPDATE sensor SET {set_sql}updated_at = now() WHERE id = %(id)s",
            {**changes, "id": sensor_id},
        )
        if thresholds is not None:
            save_thresholds(conn, sensor_id, body.thresholds)
        return get_sensor_or_404(conn, sensor_id)


@app.delete("/api/sensors/{sensor_id}", status_code=204)
def disable_sensor(sensor_id: int):
    # On ne supprime pas la ligne (on perdrait le lien avec l'historique des mesures) :
    # on passe le capteur en "désactivé".
    with pool.connection() as conn:
        get_sensor_or_404(conn, sensor_id)
        conn.execute(
            "UPDATE sensor SET admin_status = 'disabled', updated_at = now() WHERE id = %s",
            [sensor_id],
        )
    return Response(status_code=204)


# ---------- Listes pour les menus déroulants du site ----------

@app.get("/api/floors")
def list_floors():
    with pool.connection() as conn:
        return conn.execute(
            """SELECT f.id, f.code, f.label, f.level_number, b.code AS building
               FROM floor f JOIN building b ON b.id = f.building_id
               ORDER BY f.level_number"""
        ).fetchall()


@app.get("/api/rooms")
def list_rooms(floor_id: int | None = Query(None, gt=0)):
    sql = "SELECT id, floor_id, room_code, name FROM room"
    params = []
    if floor_id:
        sql += " WHERE floor_id = %s"
        params.append(floor_id)
    with pool.connection() as conn:
        return conn.execute(sql + " ORDER BY room_code", params).fetchall()


@app.get("/api/sensor-types")
def list_sensor_types():
    with pool.connection() as conn:
        return conn.execute("SELECT id, code, label, unit FROM sensor_type ORDER BY code").fetchall()


@app.get("/api/companies")
def list_companies():
    with pool.connection() as conn:
        return conn.execute("SELECT id, name, contact_email, phone FROM company ORDER BY name").fetchall()


# ---------- Indicateurs du tableau de bord ----------

@app.get("/api/dashboard/summary")
def dashboard_summary():
    with pool.connection() as conn:
        rows = conn.execute(
            f"SELECT communication_status, admin_status, type_code, floor_code FROM ({SENSOR_SELECT}) AS x",
            {"offline": OFFLINE_AFTER_SECONDS},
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

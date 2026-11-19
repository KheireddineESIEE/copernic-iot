# Les règles de validation des données envoyées à l'API.
# Pydantic vérifie tout seul les types, les longueurs et les formats.
# Si une règle n'est pas respectée, FastAPI répond 422 avec le détail de l'erreur.
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

AdminStatus = Literal["active", "disabled", "maintenance"]

# Identifiant capteur : lettres majuscules, chiffres et tirets, ex. COP-TEMP-001
EXTERNAL_ID_PATTERN = r"^[A-Z0-9][A-Z0-9-]{2,49}$"


def date_pas_dans_le_futur(value):
    if value is not None and value > date.today():
        raise ValueError("la date d'installation ne peut pas être dans le futur")
    return value


class Threshold(BaseModel):
    # Un seuil pour une grandeur mesurée, ex. temperature entre 16 et 28
    metric: str = Field(min_length=1, max_length=50)
    min_value: float | None = None
    max_value: float | None = None

    @model_validator(mode="after")
    def check_bornes(self):
        if self.min_value is None and self.max_value is None:
            raise ValueError("un seuil doit avoir au moins un minimum ou un maximum")
        if self.min_value is not None and self.max_value is not None and self.min_value >= self.max_value:
            raise ValueError("le minimum doit être plus petit que le maximum")
        return self


def seuils_uniques(value):
    if value is not None:
        metrics = [t.metric for t in value]
        if len(metrics) != len(set(metrics)):
            raise ValueError("une même grandeur ne peut avoir qu'un seul seuil")
    return value


class SensorCreate(BaseModel):
    external_id: str = Field(pattern=EXTERNAL_ID_PATTERN)
    name: str = Field(min_length=3, max_length=150)
    type_code: str = Field(min_length=2, max_length=20)
    room_id: int = Field(gt=0)
    company_id: int | None = Field(default=None, gt=0)
    model: str | None = Field(default=None, max_length=100)
    serial_number: str | None = Field(default=None, max_length=100)
    installed_at: date | None = None
    admin_status: AdminStatus = "active"
    thresholds: list[Threshold] = []

    _check_date = field_validator("installed_at")(date_pas_dans_le_futur)
    _check_seuils = field_validator("thresholds")(seuils_uniques)


class SensorUpdate(BaseModel):
    # Tous les champs sont facultatifs : on ne modifie que ceux qui sont envoyés.
    # L'identifiant externe ne se modifie pas, il sert de référence dans MQTT.
    name: str | None = Field(default=None, min_length=3, max_length=150)
    type_code: str | None = Field(default=None, min_length=2, max_length=20)
    room_id: int | None = Field(default=None, gt=0)
    company_id: int | None = Field(default=None, gt=0)
    model: str | None = Field(default=None, max_length=100)
    serial_number: str | None = Field(default=None, max_length=100)
    installed_at: date | None = None
    admin_status: AdminStatus | None = None
    thresholds: list[Threshold] | None = None  # si envoyé, remplace tous les seuils

    _check_date = field_validator("installed_at")(date_pas_dans_le_futur)
    _check_seuils = field_validator("thresholds")(seuils_uniques)

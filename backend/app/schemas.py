from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

AdminStatus = Literal["active", "disabled", "maintenance"]

EXTERNAL_ID_PATTERN = r"^[A-Z0-9][A-Z0-9-]{2,49}$"

def date_pas_dans_le_futur(value):
    if value is not None and value > date.today():
        raise ValueError("la date d'installation ne peut pas être dans le futur")
    return value

class Threshold(BaseModel):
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
    name: str | None = Field(default=None, min_length=3, max_length=150)
    type_code: str | None = Field(default=None, min_length=2, max_length=20)
    room_id: int | None = Field(default=None, gt=0)
    company_id: int | None = Field(default=None, gt=0)
    model: str | None = Field(default=None, max_length=100)
    serial_number: str | None = Field(default=None, max_length=100)
    installed_at: date | None = None
    admin_status: AdminStatus | None = None
    thresholds: list[Threshold] | None = None

    _check_date = field_validator("installed_at")(date_pas_dans_le_futur)
    _check_seuils = field_validator("thresholds")(seuils_uniques)


class Login(BaseModel):
    email: str = Field(min_length=3, max_length=150)
    password: str = Field(min_length=1, max_length=200)


class BuildingCreate(BaseModel):
    code: str = Field(pattern=r"^[A-Z0-9]{2,10}$")
    name: str = Field(min_length=1, max_length=100)
    address: str | None = Field(default=None, max_length=300)


class FloorCreate(BaseModel):
    building_id: int = Field(gt=0)
    code: str = Field(pattern=r"^[0-9A-Z]{1,10}$")
    label: str = Field(min_length=1, max_length=50)
    level_number: int = Field(ge=-10, le=100)


class RoomCreate(BaseModel):
    floor_id: int = Field(gt=0)
    room_code: str = Field(pattern=r"^[0-9A-Z][0-9A-Z-]{0,19}$")
    name: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=500)

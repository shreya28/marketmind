import re
from datetime import datetime

from pydantic import BaseModel, Field, HttpUrl, field_validator

from app.schemas.common import ORM, SourceOut
from app.services.taxonomy import CATEGORIES

PHONE_RE = re.compile(r"^\+?[0-9 ()\-]{6,20}$")
PIN_RE = re.compile(r"^[1-9][0-9]{5}$")


def _check_category(v: str | None) -> str | None:
    if v is not None and v not in CATEGORIES:
        raise ValueError("Unknown category")
    return v


def _check_pin(v: str | None) -> str | None:
    if v and not PIN_RE.match(v.strip()):
        raise ValueError("Postal code must be a 6-digit Indian PIN code")
    return v.strip() if v else v


def _check_phone(v: str | None) -> str | None:
    if v and not PHONE_RE.match(v.strip()):
        raise ValueError("Phone number format is not valid")
    return v.strip() if v else v


class BusinessBase(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    category: str
    description: str | None = Field(default=None, max_length=4000)
    address: str | None = Field(default=None, max_length=300)
    locality: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, max_length=120)
    postal_code: str | None = None
    phone: str | None = None
    website: HttpUrl | None = None
    opening_hours: str | None = Field(default=None, max_length=300)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    region_id: int | None = None
    source_id: int | None = None

    _v_category = field_validator("category")(_check_category)
    _v_pin = field_validator("postal_code")(_check_pin)
    _v_phone = field_validator("phone")(_check_phone)


class BusinessCreate(BusinessBase):
    allow_duplicate: bool = False


class BusinessUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    category: str | None = None
    description: str | None = Field(default=None, max_length=4000)
    address: str | None = Field(default=None, max_length=300)
    locality: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    phone: str | None = None
    website: HttpUrl | None = None
    opening_hours: str | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    source_id: int | None = None

    _v_category = field_validator("category")(_check_category)
    _v_pin = field_validator("postal_code")(_check_pin)
    _v_phone = field_validator("phone")(_check_phone)


class VerificationUpdate(BaseModel):
    verification_status: str = Field(pattern="^(verified|unverified|needs_review|rejected)$")
    note: str | None = Field(default=None, max_length=500)


class BusinessOut(ORM):
    id: int
    name: str
    industry: str
    category: str
    category_label: str = ""
    description: str | None
    address: str | None
    locality: str | None
    city: str | None
    state: str | None
    postal_code: str | None
    phone: str | None
    website: str | None
    opening_hours: str | None
    latitude: float
    longitude: float
    region_id: int | None
    external_ref: str | None
    verification_status: str
    last_verified_at: datetime | None
    status: str
    is_demo: bool
    source: SourceOut | None
    missing_fields: list[str] = []
    created_at: datetime
    updated_at: datetime


class DuplicateCandidate(BaseModel):
    id: int
    name: str
    category: str
    distance_m: float
    similarity: float

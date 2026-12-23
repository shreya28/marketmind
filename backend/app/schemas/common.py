from datetime import date, datetime
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict

T = TypeVar("T")


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class SourceOut(ORM):
    id: int
    organisation: str
    title: str
    url: str | None
    source_type: str
    license: str | None
    publication_date: date | None
    access_date: date | None
    geographic_coverage: str | None
    relevant_figures: str | None
    verification_status: str
    notes: str | None
    created_at: datetime


class RegionOut(ORM):
    id: int
    slug: str
    name: str
    district: str | None
    state: str
    country: str
    center_lat: float
    center_lon: float
    bbox_south: float
    bbox_west: float
    bbox_north: float
    bbox_east: float
    kind: str
    parent_id: int | None
    businesses: int = 0

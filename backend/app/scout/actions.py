"""Scout's fixed allow-list of UI actions. Every action is harmless or undoable: it moves, points or toggles.

Each argument is an enum or an id that must exist. Unknown actions, unknown arguments and extra fields are rejected.
The browser validates again before acting (frontend/src/components/scout/actions.ts mirrors this file).
Scout never creates, edits, deletes, approves, imports, exports or triggers anything.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import ROLE_RANK
from app.models.geo import Business, Place
from app.models.intelligence import FeasibilityAssessment, ResearchProject
from app.models.user import User
from app.scout.knowledge import MODULE_KEYS, PANEL_KEYS, module_by_key
from app.services.taxonomy import CATEGORIES, INDUSTRIES

ModuleKey = Literal[tuple(MODULE_KEYS)]  # type: ignore[valid-type]
PanelKey = Literal[tuple(PANEL_KEYS)]  # type: ignore[valid-type]
IndustryKey = Literal[tuple(INDUSTRIES)]  # type: ignore[valid-type]
CategoryKey = Literal[tuple(sorted(CATEGORIES))]  # type: ignore[valid-type]
LayerKey = Literal["contours", "points", "heat", "hex", "gaps", "clusters"]
Verification = Literal["verified", "unverified", "needs_review"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Navigate(_Strict):
    name: Literal["navigate_to_module"]
    module: ModuleKey


class ScrollToPanel(_Strict):
    name: Literal["scroll_to_panel"]
    panel: PanelKey


class Highlight(_Strict):
    name: Literal["highlight_element"]
    panel: PanelKey


class OpenRecord(_Strict):
    name: Literal["open_record"]
    kind: Literal["business", "competitor", "project", "feasibility"]
    id: int = Field(ge=1)


class Filters(_Strict):
    industry: IndustryKey | None = None
    category: CategoryKey | None = None
    verification: Verification | None = None


class ApplyFilters(_Strict):
    name: Literal["apply_filters"]
    module: Literal["overview", "directory", "geo"]
    filters: Filters


class SetMapView(_Strict):
    name: Literal["set_map_view"]
    place_id: int | None = Field(default=None, ge=1)
    zoom: int | None = Field(default=None, ge=9, le=16)
    view: Literal["2d", "3d"] | None = None
    layer: LayerKey | None = None


class StartTour(_Strict):
    name: Literal["start_tour"]


class NextStep(_Strict):
    name: Literal["next_step"]


class HelpForPage(_Strict):
    name: Literal["open_help_for_current_page"]


class ToggleQuiet(_Strict):
    name: Literal["toggle_quiet_mode"]
    on: bool


Action = Annotated[
    Navigate
    | ScrollToPanel
    | Highlight
    | OpenRecord
    | ApplyFilters
    | SetMapView
    | StartTour
    | NextStep
    | HelpForPage
    | ToggleQuiet,
    Field(discriminator="name"),
]
_adapter: TypeAdapter[Action] = TypeAdapter(Action)
ACTION_NAMES = (
    "navigate_to_module",
    "scroll_to_panel",
    "highlight_element",
    "open_record",
    "apply_filters",
    "set_map_view",
    "start_tour",
    "next_step",
    "open_help_for_current_page",
    "toggle_quiet_mode",
)


class ActionRejected(ValueError):
    pass


def _can(user: User, role: str) -> bool:
    return ROLE_RANK.get(user.role, 0) >= ROLE_RANK[role]


def validate_action(raw: dict, db: Session, user: User) -> dict:
    """Return the normalised action, or raise ActionRejected with a reason safe to show."""
    if not isinstance(raw, dict) or raw.get("name") not in ACTION_NAMES:
        raise ActionRejected("Unknown action.")
    try:
        action = _adapter.validate_python(raw)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(x) for x in first["loc"][1:]) or "action"
        raise ActionRejected(f"Invalid {where}.") from exc

    # Role: never steer anyone to a module (or a panel on it) their role cannot open.
    module_key = getattr(action, "module", None) or (getattr(action, "panel", "") or "").split(".")[0] or None
    if module_key and module_key in MODULE_KEYS and not _can(user, module_by_key(module_key)["role"]):
        raise ActionRejected("That page needs a role you don't have.")

    # Ids must exist.
    if isinstance(action, OpenRecord):
        model = {
            "business": Business,
            "competitor": Business,
            "project": ResearchProject,
            "feasibility": FeasibilityAssessment,
        }[action.kind]
        if db.get(model, action.id) is None:
            raise ActionRejected(f"There is no {action.kind} with id {action.id}.")
    check_place = isinstance(action, SetMapView) and action.place_id is not None
    if check_place and db.scalar(select(Place.id).where(Place.id == action.place_id)) is None:
        raise ActionRejected(f"There is no place with id {action.place_id}.")
    return action.model_dump(exclude_none=True)

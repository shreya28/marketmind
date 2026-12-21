"""Industry / category taxonomy and the mapping from OpenStreetMap tags into it."""

import re

# category key -> (industry, human label)
CATEGORIES: dict[str, tuple[str, str]] = {
    "supermarket": ("Retail", "Supermarket"),
    "convenience_store": ("Retail", "Convenience store"),
    "grocery": ("Retail", "Grocery"),
    "clothing": ("Retail", "Clothing & textiles"),
    "electronics": ("Retail", "Electronics & mobiles"),
    "hardware": ("Retail", "Hardware"),
    "jewellery": ("Retail", "Jewellery"),
    "bakery": ("Retail", "Bakery & sweets"),
    "general_retail": ("Retail", "Other retail"),
    "restaurant": ("Food & Hospitality", "Restaurant"),
    "cafe": ("Food & Hospitality", "Cafe & tea shop"),
    "fast_food": ("Food & Hospitality", "Fast food"),
    "hotel": ("Food & Hospitality", "Hotel & lodging"),
    "hospital": ("Healthcare", "Hospital"),
    "clinic": ("Healthcare", "Clinic & doctor"),
    "pharmacy": ("Healthcare", "Pharmacy"),
    "dentist": ("Healthcare", "Dentist"),
    "bank": ("Financial Services", "Bank"),
    "atm": ("Financial Services", "ATM"),
    "school": ("Education", "School"),
    "college": ("Education", "College & university"),
    "coaching": ("Education", "Coaching & training"),
    "fuel": ("Automotive", "Fuel station"),
    "vehicle_service": ("Automotive", "Vehicle sales & service"),
    "salon": ("Personal Services", "Salon & beauty"),
    "professional_office": ("Professional Services", "Office"),
    "place_of_worship": ("Community", "Place of worship"),
    "public_service": ("Public Services", "Government & public service"),
    "transport": ("Transport", "Bus stand & transport"),
    "other": ("Other", "Other"),
}

INDUSTRIES = sorted({v[0] for v in CATEGORIES.values()})

_SHOP_MAP = {
    "supermarket": "supermarket",
    "convenience": "convenience_store",
    "greengrocer": "grocery",
    "grocery": "grocery",
    "clothes": "clothing",
    "fabric": "clothing",
    "tailor": "clothing",
    "boutique": "clothing",
    "electronics": "electronics",
    "mobile_phone": "electronics",
    "computer": "electronics",
    "hardware": "hardware",
    "doityourself": "hardware",
    "jewelry": "jewellery",
    "bakery": "bakery",
    "confectionery": "bakery",
    "pastry": "bakery",
    "car": "vehicle_service",
    "motorcycle": "vehicle_service",
    "car_repair": "vehicle_service",
    "tyres": "vehicle_service",
    "hairdresser": "salon",
    "beauty": "salon",
}
_AMENITY_MAP = {
    "restaurant": "restaurant",
    "cafe": "cafe",
    "fast_food": "fast_food",
    "hospital": "hospital",
    "clinic": "clinic",
    "doctors": "clinic",
    "pharmacy": "pharmacy",
    "dentist": "dentist",
    "bank": "bank",
    "atm": "atm",
    "school": "school",
    "college": "college",
    "university": "college",
    "fuel": "fuel",
    "place_of_worship": "place_of_worship",
    "police": "public_service",
    "post_office": "public_service",
    "townhall": "public_service",
    "courthouse": "public_service",
    "bus_station": "transport",
    "marketplace": "general_retail",
    "training": "coaching",
    "car_repair": "vehicle_service",
}


def classify_osm(tags: dict[str, str]) -> str | None:
    """Return a category key for an OSM element, or None if it is not a business/POI we track."""
    if shop := tags.get("shop"):
        return _SHOP_MAP.get(shop, "general_retail")
    if amenity := tags.get("amenity"):
        return _AMENITY_MAP.get(amenity)
    if tags.get("tourism") in {"hotel", "guest_house", "motel", "hostel"}:
        return "hotel"
    if tags.get("office"):
        return "public_service" if tags["office"] == "government" else "professional_office"
    if tags.get("healthcare"):
        return "clinic"
    return None


def industry_of(category: str) -> str:
    return CATEGORIES.get(category, CATEGORIES["other"])[0]


def category_label(category: str) -> str:
    return CATEGORIES.get(category, CATEGORIES["other"])[1]


_ws = re.compile(r"[^a-z0-9]+")


def dedupe_key(name: str, category: str) -> str:
    """Normalised name + category; spatial proximity is checked separately."""
    norm = _ws.sub(" ", name.lower()).strip()
    for suffix in (" pvt ltd", " private limited", " ltd", " and sons", " & sons"):
        norm = norm.removesuffix(suffix.strip())
    return f"{category}:{norm}"[:200]

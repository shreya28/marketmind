"""What Scout may send to a cloud model.

Allowed to leave the machine: module docs, the user's question (only if it carries no personal data), Scout's
own earlier cloud replies, and facts marked cloud_safe (aggregate counts, OpenStreetMap-derived fields).
Never: uploaded document text (Scout has no access to it at all), user-entered notes or titles, contact details,
or anything else not marked cloud_safe. Local models (Ollama, on this machine) may see every fact Scout gathered.
"""

import re

# Personal data patterns: e-mail, Indian mobile/landline numbers, Aadhaar-like 12-digit ids, PAN.
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?(?:[6-9]\d{4}[\s-]?\d{5}|0\d{2,4}[\s-]?\d{6,8})(?!\d)")
_AADHAAR = re.compile(r"(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)")
_PAN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
PERSONAL_PATTERNS = (_EMAIL, _PHONE, _AADHAAR, _PAN)

_DOCS = re.compile(
    r"\b(my|our|the|this|that|uploaded|attached)\s+(documents?|docs?|files?|pdfs?|uploads?|spreadsheets?)\b"
    r"|\b(in|from)\s+(the\s+)?(pdf|document|upload)s?\b",
    re.I,
)
# Business fields that may be personal (a sole trader's mobile, a home address) or are free text someone typed.
CONTACT_FIELDS = ("phone", "website", "address", "postal_code", "description", "opening_hours", "raw_tags")


def has_personal_data(text: str) -> bool:
    return any(p.search(text) for p in PERSONAL_PATTERNS)


def asks_about_documents(text: str) -> bool:
    return bool(_DOCS.search(text))


def cloud_safe_facts(facts: list[dict]) -> list[dict]:
    return [f for f in facts if f.get("cloud_safe") is True]


def cloud_safe_history(history: list[dict]) -> list[dict]:
    """User turns only if free of personal data; Scout turns only if a cloud model wrote them (so no locally
    gathered private facts echo back out through an earlier local reply)."""
    out = []
    for h in history:
        user_ok = h["role"] == "user" and not has_personal_data(h["text"])
        cloud_reply = h["role"] == "assistant" and h.get("label") == "cloud"
        if user_ok or cloud_reply:
            out.append(h)
    return out


def assert_cloud_payload_clean(messages: list[dict], private_values: list[str]) -> None:
    """Last line of defence before a cloud request: no personal-data pattern and no private fact value."""
    blob = "\n".join(m["content"] for m in messages)
    if has_personal_data(blob):
        raise PermissionError("personal data pattern in cloud payload")
    for v in private_values:
        if v and len(v) >= 4 and v in blob:
            raise PermissionError("private fact in cloud payload")

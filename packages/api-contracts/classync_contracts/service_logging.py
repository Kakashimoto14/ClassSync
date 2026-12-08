"""One-line JSON logs that keep structured reason codes and redact secrets and personal data.

Python's default formatter silently drops `extra={...}`, so failures reached the host logs with no
reason. Only the fields listed here are written, and every value is redacted.
"""

import json
import logging
import re

# Anything else passed through `extra` is dropped rather than trusted.
FIELDS = (
    "reason_code",
    "reason_type",
    "failure_type",
    "failure_message",
    "request_id",
    "error_code",
    "status_code",
    "action",
    # Internal service call diagnostics: which hop failed, how, and after how long.
    "service",
    "method",
    "route",
    "elapsed_ms",
)
LIMIT = 300
REDACTED = "[redacted]"
_PATTERNS = tuple(
    re.compile(pattern, re.IGNORECASE)
    for pattern in (
        r"(?<=://)[^/\s:@]+:[^/\s@]+(?=@)",  # credentials in a connection URL
        r"(?<=Bearer )[^\s\"',]+",
        r"(?<=[?&\s])(?:key|api_key|apikey|oobcode|token|id_token|secret|password)=[^&\s\"']+",
        r"^(?:key|api_key|apikey|oobcode|token|id_token|secret|password)=[^&\s\"']+",
        r"eyJ[\w-]+\.[\w-]+\.[\w-]+",  # signed tokens
        r"AIza[\w-]{10,}",  # Google API keys
        r"\bre_[A-Za-z0-9_]{10,}",  # Resend keys
        r"xkeysib-[\w-]{10,}",  # Brevo keys
        r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+",  # email addresses
        r"\b\d{2}-\d{5}\b",  # student numbers
    )
)


def redact(value) -> str:
    text = str(value)
    for pattern in _PATTERNS:
        text = pattern.sub(REDACTED, text)
    return text[:LIMIT]


class StructuredFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "level": record.levelname,
            "logger": record.name,
            "event": redact(record.getMessage()),
        }
        for name in FIELDS:
            value = getattr(record, name, None)
            if value is not None:
                entry[name] = redact(value)
        if record.exc_info and record.exc_info[0]:
            # The type only: messages and tracebacks can carry request data.
            entry["exception"] = record.exc_info[0].__name__
        return json.dumps(entry, ensure_ascii=False)


def configure_logging() -> None:
    """Install the formatter once per process. Safe to call from every service module."""
    root = logging.getLogger()
    if not any(isinstance(handler.formatter, StructuredFormatter) for handler in root.handlers):
        handler = logging.StreamHandler()
        handler.setFormatter(StructuredFormatter())
        root.addHandler(handler)
    for name in ("services", "classync_contracts", "classync_persistence"):
        logging.getLogger(name).setLevel(logging.INFO)
    # httpx logs whole request URLs at INFO, which can carry provider keys.
    for name in ("httpx", "httpcore"):
        logging.getLogger(name).setLevel(logging.WARNING)

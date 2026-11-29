"""Technical evidence stays in step with the code and carries no secrets."""

import json
import re
from pathlib import Path

import pytest
from pydantic_settings import BaseSettings

from scripts import export_openapi
from scripts.api_annotations import SANDBOX, SERVICES

ROOT = Path(__file__).resolve().parents[2]
MANUSCRIPT = ROOT / "docs/manuscript"
EXAMPLES = sorted(ROOT.glob(".env*.example")) + [ROOT / "apps/web/.env.example"]


@pytest.fixture(scope="module")
def rendered():
    return export_openapi.render()


def surface(spec):
    """The public contract that must not drift; wording varies between FastAPI releases."""
    return {
        key: (
            sorted((p["in"], p["name"]) for p in operation.get("parameters", [])),
            "requestBody" in operation,
            sorted(code for code in operation["responses"] if code.startswith("2")),
        )
        for key, _method, _path, operation in export_openapi.operations(spec)
    }


def test_committed_openapi_and_endpoint_reference_match_the_applications(rendered):
    # `python scripts/export_openapi.py --check` compares exact bytes on one dependency set.
    stale = "run python scripts/export_openapi.py"
    reference = (MANUSCRIPT / "API_ENDPOINTS.md").read_text(encoding="utf-8")
    for name, content in rendered.items():
        if not name.endswith(".json"):
            continue
        live = json.loads(content)
        committed = json.loads((MANUSCRIPT / name).read_text(encoding="utf-8"))
        assert surface(committed) == surface(live), f"{name} is stale: {stale}"
        for _key, method, path, _operation in export_openapi.operations(live):
            assert f"| {method} | `{path}` |" in reference, f"{method} {path}: {stale}"


def test_every_operation_is_listed_once_with_a_role(rendered):
    document = rendered["API_ENDPOINTS.md"]
    for service, annotations in SERVICES.items():
        spec = export_openapi.specification(service)
        keys = [key for key, *_ in export_openapi.operations(spec)]
        assert sorted(keys) == sorted(annotations), service
        for auth, purpose, *_ in annotations.values():
            assert auth and purpose
    assert document.count("| DELETE | `/api/v1/community/announcements/{notice_id}`") == 1


def test_sandbox_routes_are_never_described_as_open_in_production():
    for annotations in SERVICES.values():
        for key, (auth, *_) in annotations.items():
            if "/sandbox/" in key:
                assert auth == SANDBOX, key


def test_gateway_export_is_the_public_api(rendered):
    spec = json.loads(rendered["openapi.json"])
    assert spec["info"]["title"] == "ClassSync API Gateway"
    assert "FirebaseBearer" in spec["components"]["securitySchemes"]
    assert not any(path.startswith("/internal/") for path in spec["paths"])


def declared_settings():
    names, stack = set(), list(BaseSettings.__subclasses__())
    while stack:
        model = stack.pop()
        stack += model.__subclasses__()
        if model.__module__.startswith(("services.", "classync_")):
            names |= {field.upper() for field in model.model_fields}
    return names


def example_keys():
    text = "\n".join(path.read_text(encoding="utf-8") for path in EXAMPLES)
    return set(re.findall(r"^#?\s*([A-Z][A-Z0-9_]{2,})=", text, flags=re.MULTILINE))


def test_environment_examples_name_every_setting(rendered):
    web = set()
    for path in (ROOT / "apps/web/src").rglob("*.ts*"):
        if ".test." not in path.name:
            web |= set(
                re.findall(r"import\.meta\.env\.(VITE_[A-Z0-9_]+)", path.read_text("utf-8"))
            )
    hosted = set(re.findall(r"key: ([A-Z0-9_]+)", (ROOT / "render.yaml").read_text("utf-8")))
    missing = (declared_settings() | web | hosted) - example_keys()
    # Set by the build or test tooling, never by an operator.
    missing -= {"VITE_CLASSSYNC_SYNTHETIC_PREVIEW"}
    assert not missing, sorted(missing)


def test_traceability_matrix_names_only_tests_that_exist():
    matrix = (MANUSCRIPT / "REQUIREMENTS_TRACEABILITY_MATRIX.md").read_text(encoding="utf-8")
    named = re.findall(r"`([\w./-]+\.(?:py|tsx?)) :: ([^`]+)`", matrix)
    assert len(named) >= 35
    for file, test in named:
        source = (ROOT / file).read_text(encoding="utf-8")
        name = re.escape(test)
        pattern = rf"def {name}\(" if file.endswith(".py") else rf"['\"`]{name}['\"`]"
        assert re.search(pattern, source), f"{file} has no test named {test}"


def test_manuscript_links_resolve():
    for document in MANUSCRIPT.glob("*.md"):
        # Regular expressions inside code spans and blocks look like links; skip code.
        prose = re.sub(r"```.*?```|`[^`\n]*`", "", document.read_text("utf-8"), flags=re.DOTALL)
        for target in re.findall(r"\]\((?!https?:|#)([^)#]+)", prose):
            assert (document.parent / target).exists(), f"{document.name}: {target}"


SECRET_VALUE = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----"
    r"|AIza[0-9A-Za-z_\-]{30,}"
    r"|\bre_[0-9A-Za-z]{16,}"
    r"|xkeysib-[0-9a-f]{16,}"
    r"|eyJ[0-9A-Za-z_\-]{20,}\.eyJ[0-9A-Za-z_\-]{20,}\."
    r"|postgres(?:ql)?(?:\+psycopg)?://[^\s:<>@/]+:(?!<)[^\s<>@]{6,}@"
)


def test_examples_and_manuscript_hold_no_secret_values():
    files = EXAMPLES + [p for p in MANUSCRIPT.rglob("*") if p.is_file()]
    for path in files:
        found = SECRET_VALUE.search(path.read_text(encoding="utf-8"))
        assert found is None, f"{path.name}: looks like a credential at {found.start()}"


def test_secret_keys_in_examples_are_empty_or_placeholders():
    for path in EXAMPLES:
        for line in path.read_text(encoding="utf-8").splitlines():
            match = re.match(
                r"^#?\s*([A-Z0-9_]*(?:SECRET|PRIVATE_KEY|API_KEY|TOKEN)[A-Z0-9_]*)=(.*)$", line
            )
            if match:
                value = match.group(2).strip()
                assert value == "" or value.startswith(("<", "your-")), f"{path.name}: {match[1]}"

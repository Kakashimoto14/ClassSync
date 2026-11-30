import re
from html import escape

import pytest

from services.notification.app.email_templates import (
    render_email_action_email,
    render_password_reset_email,
    render_verification_email,
)

ACTION = "https://class-sync-bhiv.vercel.app/auth/action?mode={}&oobCode=opaque-code"


@pytest.mark.parametrize(
    ("mode", "label"),
    [("verifyEmail", "Verify email address"), ("resetPassword", "Reset password")],
)
def test_account_action_mail_carries_the_real_link_in_plain_text(mode, label):
    url = ACTION.format(mode)
    html, text = render_email_action_email(mode, url)

    # Text and HTML must point at the same place; a mismatch reads as spam.
    assert f"\n{url}\n" in text
    assert f'href="{escape(url, quote=True)}"' in html and f">{label}</a>" in html
    combined = (html + text).lower()
    assert "click here" not in combined and "html version" not in combined


@pytest.mark.parametrize(
    "rendered",
    [
        render_verification_email("123456", "https://class-sync-bhiv.vercel.app"),
        render_password_reset_email(ACTION.format("resetPassword")),
        render_email_action_email("verifyEmail", ACTION.format("verifyEmail")),
    ],
)
def test_no_template_uses_generic_link_wording(rendered):
    html, text = rendered
    combined = (html + text).lower()

    assert "click here" not in combined and "html version" not in combined
    assert "https://class-sync-bhiv.vercel.app" in text


def test_verification_email_uses_branded_html():
    html, text = render_verification_email(
        "123456", "https://class-sync-bhiv.vercel.app"
    )

    assert "ClassSync" in html and "Colegio de Montalban" in html
    assert "123456" in html and "expires in <strong>5 minutes</strong>" in html
    assert ">Open ClassSync sign-in</a>" in html
    assert "https://class-sync-bhiv.vercel.app/auth/login" in html
    assert "123456" in text
    assert "\nhttps://class-sync-bhiv.vercel.app/auth/login\n" in text
    assert "classsync_identity" not in html.lower() + text.lower()


def test_verification_email_escapes_untrusted_values():
    html, text = render_verification_email("<1234", "https://example.invalid/?x=\"<script>")

    assert "&lt;1234" in html
    assert "<script>" not in html + text


def test_password_reset_email_uses_branded_action_link():
    reset_url = "https://class-sync-bhiv.vercel.app/auth/reset-password?oobCode=opaque-code"
    html, text = render_password_reset_email(reset_url)

    assert "ClassSync" in html and "Colegio de Montalban" in html
    reset_link = "https://class-sync-bhiv.vercel.app/auth/reset-password?oobCode=opaque-code"
    assert f'href="{reset_link}"' in html
    assert ">Reset password</a>" in html
    assert "classsync-f444c" not in html.lower() + text.lower()
    assert f"\n{reset_link}\n" in text


@pytest.mark.parametrize(
    ("rendered", "url", "label"),
    [
        (
            render_email_action_email("verifyEmail", ACTION.format("verifyEmail")),
            ACTION.format("verifyEmail"),
            "Open your ClassSync Account Verification Portal",
        ),
        (
            render_email_action_email("resetPassword", ACTION.format("resetPassword")),
            ACTION.format("resetPassword"),
            "Open your ClassSync Password Reset Portal",
        ),
        (
            render_password_reset_email(ACTION.format("resetPassword")),
            ACTION.format("resetPassword"),
            "Open your ClassSync Password Reset Portal",
        ),
    ],
)
def test_html_names_the_portal_and_only_plain_text_prints_the_address(rendered, url, label):
    html, text = rendered
    visible = re.sub(r"<[^>]*>", " ", html)

    assert "https://" not in visible and "oobCode" not in visible
    assert f'href="{escape(url, quote=True)}"' in html
    assert f">{label}</a>" in html
    assert f"{label}:\n{url}\n" in text


def test_verification_and_reset_actions_share_one_structure():
    verify = render_email_action_email("verifyEmail", ACTION.format("verifyEmail"))[0]
    reset = render_email_action_email("resetPassword", ACTION.format("resetPassword"))[0]
    tags = re.compile(r"<[^>]*>")

    shape = [tag.split()[0] for tag in tags.findall(verify)]
    assert shape == [tag.split()[0] for tag in tags.findall(reset)]
    assert abs(len(tags.sub("", verify)) - len(tags.sub("", reset))) < 60

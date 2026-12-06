"""HTML and plain-text renderers for transactional account verification mail."""

# Email HTML uses long, intentionally inline attributes for broad client compatibility.
# ruff: noqa: E501

from html import escape
from urllib.parse import quote


def _portal_label(verify: bool) -> str:
    """Names the destination in place of a printed address; the text part keeps the address."""
    kind = "Account Verification" if verify else "Password Reset"
    return f"Open your ClassSync {kind} Portal"


def render_email_action_email(mode: str, action_url: str) -> tuple[str, str]:
    if mode not in {"verifyEmail", "resetPassword"}:
        raise ValueError("Unsupported account email action")
    verify = mode == "verifyEmail"
    title = "Verify your email" if verify else "Reset your password"
    button = "Verify email address" if verify else "Reset password"
    # Both modes share one structure and near-identical length, so mail filters treat them alike.
    explanation = (
        "Use the button below to confirm the email address of your ClassSync account."
        if verify else "Use the button below to choose a new ClassSync password."
    )
    portal = _portal_label(verify)
    closing = "If you did not request this, you can ignore this email."
    help_line = "Need help? Contact the Office of the Registrar."
    safe_url = escape(action_url, quote=True)
    html = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:24px 12px;background:#F8FAFC;color:#1E293B;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden">
<tr><td style="height:5px;background:#7A1C32;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px;border-bottom:1px solid #F1F5F9"><strong style="font-size:20px;color:#0F172A">Class<span style="color:#7A1C32">Sync</span></strong>
<div style="margin-top:4px;color:#64748B;font-size:11px;letter-spacing:1px;text-transform:uppercase">Colegio de Montalban · Campus Scheduling</div></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 10px;font-size:22px;color:#0F172A">{title}</h1>
<p style="margin:0 0 22px;color:#475569;font-size:14px;line-height:1.6">{explanation}</p>
<p style="margin:0 0 18px;text-align:center"><a href="{safe_url}" style="display:inline-block;padding:12px 26px;border-radius:9px;background:#7A1C32;color:#FFFFFF;font-size:14px;font-weight:bold;text-decoration:none">{button}</a></p>
<p style="margin:0 0 10px;color:#475569;font-size:12px;line-height:1.6">Button not working? <a href="{safe_url}" style="color:#7A1C32">{portal}</a></p>
<p style="margin:0;color:#475569;font-size:12px;line-height:1.6">{closing}</p></td></tr>
<tr><td align="center" style="padding:17px 24px;background:#F8FAFC;border-top:1px solid #F1F5F9;color:#64748B;font-size:11px">ClassSync · Academic &amp; Scheduling Services<br/>{help_line}</td></tr>
</table></td></tr></table></body></html>"""
    text = (
        f"{title}\n\n{explanation}\n\n{portal}:\n{action_url}\n\n"
        f"{closing}\n{help_line}\n"
        "ClassSync · Colegio de Montalban"
    )
    return html, text


def render_verification_email(code: str, app_url: str) -> tuple[str, str]:
    safe_code = escape(code, quote=True)
    # Percent-encodes anything that is not URL syntax; a configured origin is unchanged.
    login_url = quote(app_url.rstrip("/") + "/auth/login", safe=":/?=&#%")
    safe_login_url = escape(login_url, quote=True)
    html = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:24px 12px;background:#F5F7FA;color:#1E293B;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F5F7FA"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden">
<tr><td style="height:5px;background:#872E49;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px;border-bottom:1px solid #F1F5F9">
<strong style="font-size:20px;color:#0F172A">Class<span style="color:#872E49">Sync</span></strong>
<div style="margin-top:4px;color:#64748B;font-size:11px;letter-spacing:1px;text-transform:uppercase">Colegio de Montalban · Campus Scheduling Portal</div></td></tr>
<tr><td style="padding:26px 28px"><h1 style="margin:0 0 10px;font-size:22px;color:#0F172A">Verify your sign-in</h1>
<p style="margin:0 0 18px;color:#475569;font-size:14px;line-height:1.6">Enter this one-time code in ClassSync to continue. It expires in five minutes and can only be used once.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:20px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px"><tr><td align="center" style="padding:18px 12px">
<div style="margin-bottom:8px;color:#64748B;font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">Your verification code</div>
<div style="font-family:'Courier New',monospace;color:#0F172A;font-size:30px;font-weight:bold;letter-spacing:8px;padding-left:8px">{safe_code}</div>
<div style="margin-top:8px;color:#64748B;font-size:12px">This code expires in <strong>5 minutes</strong> · Single use</div></td></tr></table>
<p style="margin:0 0 18px;text-align:center"><a href="{safe_login_url}" style="display:inline-block;padding:11px 24px;border-radius:9px;background:#872E49;color:#FFFFFF;font-size:14px;font-weight:bold;text-decoration:none">Open ClassSync sign-in</a></p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FFFBEB;border:1px solid #FDE68A;border-radius:9px"><tr><td style="padding:11px 13px;color:#92400E;font-size:12px;line-height:1.5"><strong>Did not request this?</strong> Ignore this email. Never share your code or password.</td></tr></table></td></tr>
<tr><td align="center" style="padding:17px 24px;background:#F8FAFC;border-top:1px solid #F1F5F9;color:#64748B;font-size:11px">ClassSync · Academic &amp; Scheduling Services<br/>Need help? Contact the Office of the Registrar.</td></tr>
</table></td></tr></table></body></html>"""
    text = (
        f"Your ClassSync verification code is {code}. It expires in 5 minutes and can only be "
        f"used once.\n\nClassSync sign-in:\n{login_url}\n\n"
        "If you did not request this, ignore this email. Never share your code or password."
    )
    return html, text


def render_password_reset_email(reset_url: str) -> tuple[str, str]:
    safe_reset_url = escape(reset_url, quote=True)
    html = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:24px 12px;background:#F5F7FA;color:#1E293B;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F5F7FA"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden">
<tr><td style="height:5px;background:#872E49;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px;border-bottom:1px solid #F1F5F9">
<strong style="font-size:20px;color:#0F172A">Class<span style="color:#872E49">Sync</span></strong>
<div style="margin-top:4px;color:#64748B;font-size:11px;letter-spacing:1px;text-transform:uppercase">Colegio de Montalban · Campus Scheduling Portal</div></td></tr>
<tr><td style="padding:26px 28px"><h1 style="margin:0 0 10px;font-size:22px;color:#0F172A">Reset your password</h1>
<p style="margin:0 0 20px;color:#475569;font-size:14px;line-height:1.6">Use the button below to choose a new ClassSync password. If you did not request this change, you can ignore this message.</p>
<p style="margin:0 0 18px;text-align:center"><a href="{safe_reset_url}" style="display:inline-block;padding:12px 26px;border-radius:9px;background:#872E49;color:#FFFFFF;font-size:14px;font-weight:bold;text-decoration:none">Reset password</a></p>
<p style="margin:0;color:#475569;font-size:12px;line-height:1.6">Button not working? <a href="{safe_reset_url}" style="color:#872E49">{_portal_label(False)}</a></p></td></tr>
<tr><td align="center" style="padding:17px 24px;background:#F8FAFC;border-top:1px solid #F1F5F9;color:#64748B;font-size:11px">ClassSync · Academic &amp; Scheduling Services<br/>Need help? Contact the Office of the Registrar.</td></tr>
</table></td></tr></table></body></html>"""
    text = (
        "A request was made to reset your ClassSync password.\n\n"
        f"{_portal_label(False)}:\n{reset_url}\n\n"
        "If you did not request this, you can ignore this email."
    )
    return html, text


def render_request_decision_email(
    *,
    decision: str,
    subject_code: str,
    section: str,
    class_date: str,
    time_range: str,
    from_room: str,
    to_room: str,
    note: str,
    app_url: str,
) -> tuple[str, str]:
    """Concise Teacher notice for an Administrator classroom-request decision."""
    if decision not in {"approved", "rejected"}:
        raise ValueError("Unsupported request decision")
    approved = decision == "approved"
    title = "Classroom change approved" if approved else "Classroom change declined"
    outcome = (
        f"Your class now meets in {to_room}. The published timetable has been updated."
        if approved
        else f"Your class stays in {from_room}. The timetable was not changed."
    )
    summary = f"{subject_code} · {section} · {class_date} · {time_range}"
    link = app_url.rstrip("/") + "/teacher/change-requests"
    safe = {key: escape(value, quote=True) for key, value in {
        "title": title, "outcome": outcome, "summary": summary, "from": from_room,
        "to": to_room, "note": note, "link": link,
    }.items()}
    html = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:24px 12px;background:#F8FAFC;color:#1E293B;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden">
<tr><td style="height:5px;background:#7A1C32;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px;border-bottom:1px solid #F1F5F9"><strong style="font-size:20px;color:#0F172A">Class<span style="color:#7A1C32">Sync</span></strong>
<div style="margin-top:4px;color:#64748B;font-size:11px;letter-spacing:1px;text-transform:uppercase">Colegio de Montalban · Campus Scheduling</div></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 10px;font-size:22px;color:#0F172A">{safe["title"]}</h1>
<p style="margin:0 0 14px;color:#475569;font-size:14px;line-height:1.6">{safe["summary"]}</p>
<p style="margin:0 0 14px;color:#0F172A;font-size:14px;line-height:1.6">{safe["from"]} → {safe["to"]}<br/>{safe["outcome"]}</p>
<p style="margin:0 0 22px;color:#475569;font-size:13px;line-height:1.6"><strong>Administrator note:</strong> {safe["note"]}</p>
<p style="margin:0;text-align:center"><a href="{safe["link"]}" style="display:inline-block;padding:12px 26px;border-radius:9px;background:#7A1C32;color:#FFFFFF;font-size:14px;font-weight:bold;text-decoration:none">View request</a></p></td></tr>
<tr><td align="center" style="padding:17px 24px;background:#F8FAFC;border-top:1px solid #F1F5F9;color:#64748B;font-size:11px">ClassSync · Academic &amp; Scheduling Services</td></tr>
</table></td></tr></table></body></html>"""
    text = (
        f"{title}. {summary}. {from_room} -> {to_room}. {outcome} "
        f"Administrator note: {note} View the request: {link}"
    )
    return html, text


def render_faculty_invitation_email(invite_url: str, expires_in_hours: int) -> tuple[str, str]:
    safe_url = escape(invite_url, quote=True)
    days = expires_in_hours // 24
    expiry = (
        f"{days} day{'' if days == 1 else 's'}" if expires_in_hours % 24 == 0
        else f"{expires_in_hours} hours"
    )
    explanation = (
        "Your university invited you to the ClassSync Teacher Portal. Sign in with this email "
        "address (Continue with Google works), then the invitation activates your Teacher "
        f"access. The link works once and expires in {expiry}."
    )
    closing = "If you were not expecting this, you can ignore this email."
    html = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:24px 12px;background:#F8FAFC;color:#1E293B;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden">
<tr><td style="height:5px;background:#7A1C32;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px;border-bottom:1px solid #F1F5F9"><strong style="font-size:20px;color:#0F172A">Class<span style="color:#7A1C32">Sync</span></strong>
<div style="margin-top:4px;color:#64748B;font-size:11px;letter-spacing:1px;text-transform:uppercase">Colegio de Montalban · Campus Scheduling</div></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 10px;font-size:22px;color:#0F172A">Your Teacher Portal invitation</h1>
<p style="margin:0 0 22px;color:#475569;font-size:14px;line-height:1.6">{escape(explanation)}</p>
<p style="margin:0 0 18px;text-align:center"><a href="{safe_url}" style="display:inline-block;padding:12px 26px;border-radius:9px;background:#7A1C32;color:#FFFFFF;font-size:14px;font-weight:bold;text-decoration:none">Accept invitation</a></p>
<p style="margin:0 0 10px;color:#475569;font-size:12px;line-height:1.6">Button not working? <a href="{safe_url}" style="color:#7A1C32">Open your ClassSync Teacher Portal invitation</a></p>
<p style="margin:0;color:#475569;font-size:12px;line-height:1.6">{closing}</p></td></tr>
<tr><td align="center" style="padding:17px 24px;background:#F8FAFC;border-top:1px solid #F1F5F9;color:#64748B;font-size:11px">ClassSync · Academic &amp; Scheduling Services<br/>Need help? Contact the Office of the Registrar.</td></tr>
</table></td></tr></table></body></html>"""
    text = (
        f"Your Teacher Portal invitation\n\n{explanation}\n\n"
        f"Open your ClassSync Teacher Portal invitation:\n{invite_url}\n\n"
        f"{closing}\nClassSync · Colegio de Montalban"
    )
    return html, text

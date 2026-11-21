import base64

import pytest


def test_totp_and_aes_gcm_round_trip(monkeypatch):
    from backend import app as application
    from backend.app import encrypt_mfa_secret, decrypt_mfa_secret, totp_code, verify_totp

    key = base64.urlsafe_b64encode(b"k" * 32).decode()
    monkeypatch.setenv("UNICARE_MFA_ENCRYPTION_KEY", key)
    secret = base64.b32encode(b"secret-for-totp").decode().rstrip("=")
    assert decrypt_mfa_secret(encrypt_mfa_secret(secret)) == secret
    monkeypatch.setattr(application.time, "time", lambda: 1_700_000_000)
    assert verify_totp(secret, totp_code(secret, 1_700_000_000))
    assert not verify_totp(secret, "000000")


def test_security_key_fails_closed(monkeypatch):
    from backend.app import encrypt_mfa_secret

    monkeypatch.delenv("UNICARE_MFA_ENCRYPTION_KEY", raising=False)
    with pytest.raises(Exception):
        encrypt_mfa_secret("secret")


def test_incident_state_transitions():
    from backend.app import valid_incident_transition

    assert valid_incident_transition("New", "Acknowledged")
    assert valid_incident_transition("Under investigation", "Resolved")
    assert not valid_incident_transition("New", "Resolved")
    assert not valid_incident_transition("Resolved", "New")


def test_quiz_scoring_and_validation():
    from backend.app import score_answers

    assert score_answers([1, 0, 2], [1, 1, 2]) == 67
    with pytest.raises(Exception):
        score_answers([1], [1, 2])
    with pytest.raises(Exception):
        score_answers([3], [1])


def test_retake_attempt_entitlement():
    from backend.app import pre_attempt_allowed

    assert pre_attempt_allowed(0, 0)
    assert pre_attempt_allowed(1, 0)
    assert not pre_attempt_allowed(2, 0)
    assert pre_attempt_allowed(2, 1)
    assert pre_attempt_allowed(3, 1)
    assert not pre_attempt_allowed(4, 1)


def test_module_input_validation():
    from backend.app import validate_module_body

    valid = {"title": "A valid module", "summary": "A sufficiently long module summary", "risk": "Low", "minutes": 10,
             "objectives": ["Learn"], "lessons": ["Do this"], "questions": [{"q": "Q", "options": ["a", "b", "c"], "answer": 0}]}
    assert validate_module_body(valid)[0] == "A valid module"
    with pytest.raises(Exception):
        validate_module_body({**valid, "risk": "Critical"})


def test_module_review_state_machine():
    from backend.app import valid_module_review_transition

    assert valid_module_review_transition("archived", "approved")
    assert valid_module_review_transition("archived", "rejected")
    assert not valid_module_review_transition("published", "approved")
    assert not valid_module_review_transition("draft", "rejected")


def test_investigator_cannot_reassign_incident():
    from backend.app import valid_incident_reassignment

    assert valid_incident_reassignment("Incident Investigator", True, "inv-1", "inv-1")
    assert not valid_incident_reassignment("Incident Investigator", True, "inv-1", "inv-2")
    assert not valid_incident_reassignment("Incident Investigator", True, "inv-1", None)
    assert valid_incident_reassignment("Administrator", True, "inv-1", "inv-2")
    assert valid_incident_reassignment("Incident Investigator", False, "inv-1", None)


def test_post_assessment_requires_eight_completed_modules():
    from backend.app import post_assessment_allowed

    assert not post_assessment_allowed(7)
    assert post_assessment_allowed(8)

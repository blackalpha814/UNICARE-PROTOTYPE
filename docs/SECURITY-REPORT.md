# UniCare Security Report

**Review date:** 2026-11-27  
**Scope:** Read-only repository and configuration security review before publishing the project to GitHub.

## Executive Summary

The repository contains no confirmed critical vulnerabilities or detected committed secrets. Several publication hygiene and deployment issues require attention before exposing the project publicly or using it outside a local demonstration environment.

The test suite passed: **33 tests passed**.

## Findings

### 1. MFA encryption key is not passed into Docker containers

**Severity:** Medium  
**Confidence:** 10/10

**Affected files:**

- `compose.yaml`
- `compose.xampp.yaml`

`UNICARE_MFA_ENCRYPTION_KEY` is required for MFA enrollment and verification, but the Docker Compose files do not pass it into the application container.

**Address before:**

- Docker-based deployment or public presentation of MFA features.

**Remediation:**

- Add `UNICARE_MFA_ENCRYPTION_KEY` to both Compose application environments.
- Require the key to be set through `.env` or a secrets manager.
- Preserve a secure backup of the key. Losing it prevents existing MFA secrets from being decrypted.

### 2. Application can be exposed over unencrypted HTTP

**Severity:** Medium  
**Confidence:** 9/10

**Affected files:**

- `compose.yaml`
- `compose.xampp.yaml`

The application publishes port 8000 on all host interfaces. Direct HTTP access does not set the session cookie's `Secure` attribute.

**Address before:**

- Accessing the project over a non-loopback network or deploying it publicly.

**Remediation:**

- Bind development ports to `127.0.0.1` unless network access is intentional.
- Require HTTPS for hosted deployments.
- Configure a trusted reverse proxy and set `TRUST_PROXY=1` plus exact forwarded-IP allowlisting only when HTTPS terminates at that proxy.
- Verify that the `unicare_session` cookie is marked `Secure` and `HttpOnly`.

### 3. Real-looking Gmail address appears in tests

**Severity:** Medium  
**Confidence:** 9/10

**Affected file:**

- `tests/test_password_recovery_email.py`

A Gmail address is used as test SMTP configuration. Confirm it is fictional or replace it with reserved example domains such as `example.com`, `example.test`, or `example.invalid`.

**Remediation:**

- Replace the address with a synthetic test address.
- Remove or redact any real account references.
- Never commit SMTP credentials or application passwords.

### 4. Screenshots may expose personal or identifiable data

**Severity:** Medium  
**Confidence:** 8/10

**Affected directory:**

- `docs/Screen shots/`

Screenshots visibly show names and role-specific application records. If these represent real people or real organizational records, they should not be published.

**Remediation:**

- Confirm all displayed names and records are fictional.
- Redact names, emails, incident details, and account data if screenshots remain in the repository.
- Consider removing screenshots that are not necessary for documentation.

### 5. Test address could be mistaken for a usable account

**Severity:** Low  
**Confidence:** 9/10

**Affected file:**

- `tests/test_password_recovery_email.py`

The test module contains a specific email address that could be mistaken for an actual account or contact.

**Remediation:**

- Use clearly reserved test addresses consistently throughout the test suite.

### 6. Repository has no license or security policy

**Severity:** Low  
**Confidence:** 10/10

The repository has no `LICENSE` and no GitHub security policy or vulnerability-reporting process.

**Remediation:**

- Add a license appropriate for the author's publishing and reuse intentions.
- Add `SECURITY.md` with supported versions and a private vulnerability-reporting method if the project will accept reports.

### 7. Documentation contains machine-specific information

**Severity:** Low  
**Confidence:** 7/10

**Affected file:**

- `Config.md`

The document contains machine-specific XAMPP paths and local operational details.

**Remediation:**

- Replace local absolute paths with placeholders or generic instructions.
- Verify the remaining documentation does not disclose usernames, hostnames, backup locations, or local infrastructure details.

## Repository and Secret Checks

- The local `.env` file is ignored and was not detected as tracked.
- No private keys, database dumps, credential files, or common API-token formats were detected.
- The Docker database port is bound to loopback, while the application port requires deployment hardening.
- No CRITICAL findings were confirmed.

## Git Publishing Checklist

Before the first public commit or push:

- Review every staged and untracked file.
- Do not commit `.env`, database dumps, logs, private keys, MFA keys, SMTP credentials, or real personal data.
- Replace or confirm the real-looking email address in tests.
- Redact or remove identifiable screenshot content.
- Set strong unique database and administrator passwords.
- Add the MFA encryption key to the deployment environment.
- Configure HTTPS and secure cookies for hosted use.
- Add a license.
- Add a security-reporting policy if the repository will accept vulnerability reports.
- Run the test suite and review the final staged diff.

## Validation

- Read-only security review completed.
- Automated test suite completed with **33 passed**.
- No files outside this report were changed during its preparation.

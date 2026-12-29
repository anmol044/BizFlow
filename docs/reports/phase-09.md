# Phase 9 — Staff accounts and permissions

**Completed locally** · [All phase reports](README.md) · [Development log](../PROGRESS.md)

## What changed

Added username login, owner-created employee and manager accounts, disabling, re-enabling and password resets. Email invitations remain separate. Fixed the staff heading overlap.

## Verification at this milestone

Ten migrations were current. Two users, two memberships, two businesses and three sales retained their counts. Tests verified cross-business isolation, owner permissions and session revocation. Chrome measured an 18-pixel gap below the headings at 320, 390 and 1302 pixels.

| Test suite | Passed |
|---|---:|
| Frontend | 26 |
| Backend unit | 13 |
| PostgreSQL integration | 6 |
| **Recorded total** | **45** |

A dash means no count was recorded for this phase. Frontend and backend lint, type checking and builds passed.

## Limitations

Removed usernames remain reserved. Automatic password rotation at first login and a restore drill of this backup were not verified.

## How to review

Open Settings → Team members → Add staff without email. In a test shop, disable a signed-in staff member and confirm the old session stays invalid after re-enabling.

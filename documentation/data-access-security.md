# PlatePal Project 2 — Firestore Data Access Security


- **Issue:** DB-03 (#13) — Enforce authenticated and user-scoped Firestore access
- **Owner:** Matthew Chou — Cloud & Database
- **Status:** Production security integration completed. Firebase token verification, user-scoped Firestore access, two-account API isolation, Cloud Run IAM, and deny-all Firestore client rules have been verified.
- **Project:** `cs651-platepal-project2`

**Database:** `(default)`, Firestore Native, `us-west1`

## 1. Goal and architecture

PlatePal must prevent one signed-in user from reading, updating, or deleting another user's meal records. The intended data layout from DB-01 is:

```text
users/{firebaseAuthUid}
users/{firebaseAuthUid}/meals/{mealId}
```

The React frontend authenticates with Firebase Authentication, gets a Firebase **ID token**, and sends it to protected Express routes as `Authorization: Bearer <ID_TOKEN>`. BE-03 middleware (`server/middleware/verifyFirebaseToken.js`) verifies the token with Firebase Admin Auth and sets the trusted `req.user.uid`. The implemented Express meal routes (BE-05) call DB-02 storage functions with **that verified UID only**. A UID from JSON, query parameters, or URL paths is never authority to select a user's records.

```text
React + Firebase sign-in
      |
      | Authorization: Bearer Firebase ID token
      v
Express route -> BE-03 verifyFirebaseToken -> req.user.uid
      |
      v
BE-05 meal route -> DB-02 Firestore service
      |
      v
users/{req.user.uid}/meals/{mealId}
```

## 2. Current code and responsibilities

- **BE-03**: `server/middleware/verifyFirebaseToken.js` verifies token signatures/validity via `verifyIdToken`, rejects missing/invalid/expired tokens, and creates the trusted request context.
- **DB-02**: `server/services/firestoreMeals.js` provides `saveMeal(uid, data)`, `listMeals(uid)`, `updateMeal(uid, mealId, data)`, and `deleteMeal(uid, mealId)`. Each operation builds its document path under `users/{uid}/meals`. It validates analysis payloads, requires `reviewed === true` for save/update, handles missing meal IDs, and limits stored source metadata.
- **BE-05 (implemented):** The Express meal routes pass only the verified `req.user.uid` to DB-02 storage functions after Firebase token verification.
- **DB-03:** Production tests verified that cross-account read, update, and delete attempts cannot access another user's meal records.
- **CL-04 (completed):** Dedicated Cloud Run service identities, Firestore IAM permissions, Secret Manager access, and private ADK authentication were verified.

### Required BE-05 integration pattern

The implemented BE-05 routes follow this verified pattern:

```javascript
// After verifyFirebaseToken has run:
const uid = req.user.uid;   // verified by Firebase Admin
const meals = await listMeals(uid);

// NEVER use any of these as authorization to choose the Firestore path:
// req.body.uid, req.params.uid, req.query.uid
```

The same principle applies to `saveMeal`, `updateMeal`, and `deleteMeal`. When a meal ID does not exist beneath the **authenticated** user's path, return a safe not-found response instead of attempting another user's path. User preferences under `users/{uid}` must follow the same rule.

## 3. Firestore Security Rules and direct client access

**Architecture decision:** For the current PlatePal implementation, **all Firestore reads and writes go through authenticated Express endpoints**. The React frontend should not make direct Firestore document requests. Keep the Firestore production-mode, deny-all client rules in place:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

This ruleset blocks access through the Firebase web/mobile client SDKs. **Firebase Admin SDK/server libraries bypass Firestore Security Rules** and rely instead on Google Cloud IAM. It is therefore essential to verify Firebase ID tokens in Express and use `req.user.uid` for every user-scoped database operation.

If the team later decides to access Firestore directly from React, this architecture decision and rules must be reviewed and changed with additional rules testing. Do **not** loosen rules to `allow read, write: if true` just to make development easier.

## 4. IAM, credentials, and production deployment

- Local testing uses Google Cloud Application Default Credentials for the project `cs651-platepal-project2`; never commit the local ADC JSON, `.env`, Firebase service-account JSON, access tokens, or OAuth secrets.
- Cloud Run should use an explicitly assigned runtime service account, not a downloaded key file. Grant only the database access it needs; `roles/datastore.user` is a common read/write role for the Firestore-backed backend, subject to actual service requirements.
- Give the ADK service only the permissions it needs. The ADK service does not automatically need permission to read all meal records.
- Review Cloud Run invoker permissions separately from Firestore IAM. Firestore IAM authorizes the **backend identity**, but does not enforce which app user may access which meal; that isolation remains the responsibility of authenticated Express routes.
- Use secure configuration/Secret Manager for nonpublic values and redact secrets, token values, and raw media from logs.
- Production IAM verification was completed under CL-04 (#17). The backend service account has `roles/datastore.user`, and the frontend service account has no directly assigned project-level roles. Private ADK access and Gemini Secret Manager permissions were also verified. A broader inherited-permissions audit remains outside the completed checks.



## 5. Production Security Testing and Evidence

Production security tests were conducted using two separate Firebase Authentication accounts, User A and User B.

| Test | Result | Status |
| --- | --- | --- |
| GET /api/meals without Firebase token | HTTP 401 | PASS |
| Account B lists meals | Account A's meals are not visible | PASS |
| Account B supplies Account A's UID | Account A's records remain inaccessible | PASS |
| Account B attempts to delete Account A's meal | HTTP 404 | PASS |
| Account B attempts to modify Account A's meal | HTTP 404 | PASS |
| Account A's meal remains unchanged | Confirmed after unauthorized attempts | PASS |
| Saved meals persist after new session | Confirmed | PASS |
| Published Firestore client rules | Deny all direct client reads and writes | PASS |
| Backend Firestore IAM | roles/datastore.user confirmed | PASS |
| Frontend direct project-level IAM roles | No direct project-level roles returned | PASS |

The Express backend verifies Firebase ID tokens before protected meal operations.

All meal operations use req.user.uid obtained from verified authentication, not a UID supplied by the client.

Firestore paths follow:

users/{verifiedUid}/meals/{mealId}

The published Firestore Security Rules deny direct client access:

allow read, write: if false;

Firebase Admin SDK operations bypass Firestore Security Rules and are protected through backend authentication and Google Cloud IAM.

Production test screenshots and results are recorded under CL-05 (#18).

Remaining optional security checks include explicit direct-client SDK denial tests, expired/forged token tests, and a comprehensive review of production logs.


## 6. Security checklist and acceptance status

- [x] DB-01 user-scoped schema documented.
- [x] BE-03 token verification middleware implemented (mock-tested).
- [x] DB-02 Firestore operations scoped to the UID argument (unit and local Admin SDK tests passed).
- [x] DB-02 `.env` file excluded from Git using `.gitignore`.
- [x] Confirm published deny-all Firestore client rules in Firebase Console.
- [x] Confirm BE-05 routes derive every UID exclusively from verified `req.user.uid`.
- [x] Perform two-real-user cross-account HTTP tests for list/read/edit/delete and UID manipulation.
- [x] Record redacted test evidence and remediate failures.
- [x] Configure and verify Cloud Run service-account least-privilege IAM (CL-04).
- [ ] Verify credentials and secrets are absent from the committed repository and production logs.

**Do not close DB-03 until its cross-user authorization acceptance criteria and production access decisions are verified.**

## 7. Related work

- DB-01 (#11) — `documentation/firestore-schema.md`
- DB-02 (#12) — `server/services/firestoreMeals.js`
- DB-03 (#13) — this document
- BE-03 (#32) — `server/middleware/verifyFirebaseToken.js`
- BE-05 (#34) — Express meal routes (implemented)
- FE-09 (#28) — Frontend Firebase sign-in (implemented)
- CL-04 (#17) — Cloud IAM and secrets (completed; issue closed)


## Official references

- Firebase, *Get started with Cloud Firestore Security Rules*: https://firebase.google.com/docs/firestore/security/get-started
- Firebase, *Fix insecure rules*: https://firebase.google.com/docs/firestore/security/insecure-rules
- Firebase, *IAM for Cloud Firestore*: https://firebase.google.com/docs/firestore/security/iam
- Google Cloud, *Firestore roles and permissions*: https://docs.cloud.google.com/iam/docs/roles-permissions/firestore

# PlatePal Project 2 — Cloud Security and Production Settings

**Issue:** CL-04 (#17) — Configure Cloud IAM, secrets, and production settings
**Project:** `cs651-platepal-project2`
**Region:** `us-west1` (Oregon)

**Status:** Production Cloud Run deployment completed.
Frontend, Express backend, private Python ADK, Firebase
Authentication, Firestore, Google Photos Picker, and
Gemini integration have been tested successfully.
Reproducible setup guidance documented. Final IAM, OAuth, billing, and security verification pending.

## 1. Deployed services and security boundaries

| Service | Cloud Run name | Service identity | Access pattern |
| --- | --- | --- | --- |
| React/Vite frontend | `platepal-frontend` | `platepal-frontend@cs651-platepal-project2.iam.gserviceaccount.com` | Public static website; no direct Firestore Admin access |
| Node/Express backend | `platepal-backend` | `platepal-backend@cs651-platepal-project2.iam.gserviceaccount.com` | Public HTTPS entry point, with Firebase ID-token verification on protected API routes |
| Firestore | `(default)` database | Backend identity has `roles/datastore.user` | Server SDK accesses `users/{uid}/meals/{mealId}`; users must be scoped to the verified UID |
| Python ADK | `platepal-adk` | `platepal-adk@cs651-platepal-project2.iam.gserviceaccount.com` | Private Cloud Run service; invoked by the Express backend using a Google Cloud ID token |


Frontend: `https://platepal-frontend-cgbwb6jlea-uw.a.run.app`
Backend health endpoint: `https://platepal-backend-1093919822699.us-west1.run.app/api/health`


## 2. Verified IAM configuration

The production deployment uses three dedicated Cloud Run service accounts:

- Frontend:
  `platepal-frontend@cs651-platepal-project2.iam.gserviceaccount.com`
- Backend:
  `platepal-backend@cs651-platepal-project2.iam.gserviceaccount.com`
- Python ADK:
  `platepal-adk@cs651-platepal-project2.iam.gserviceaccount.com`

**IAM configuration:**

- The backend service account has `roles/datastore.user` for Firestore operations.
- The backend service account has `roles/run.invoker` on the private ADK Cloud Run service.
- The ADK service account has `roles/secretmanager.secretAccessor` for the Gemini API key stored in Secret Manager.
- The frontend service account does not require direct Firestore or Gemini Secret Manager access.
- All services use Google Cloud service identities and Application Default Credentials rather than downloaded service-account JSON keys.

**Verify deployed service identities:**

```sh
gcloud run services describe platepal-frontend --region us-west1 --format="value(spec.template.spec.serviceAccountName)"

gcloud run services describe platepal-backend --region us-west1 --format="value(spec.template.spec.serviceAccountName)"

gcloud run services describe platepal-adk --region us-west1 --format="value(spec.template.spec.serviceAccountName)"
```

**Verify backend Firestore permissions:**

```sh
gcloud projects get-iam-policy cs651-platepal-project2 --flatten="bindings[].members" --filter="bindings.members:platepal-backend@cs651-platepal-project2.iam.gserviceaccount.com" --format="value(bindings.role)"
```

**Verify private ADK Cloud Run permissions:**

```sh
gcloud run services get-iam-policy platepal-adk --region us-west1 --project cs651-platepal-project2
```

Confirm that the backend service account has Cloud Run Invoker permission and that the ADK service is not publicly invokable.

**Verify Secret Manager permissions:**

```sh
gcloud secrets get-iam-policy platepal-gemini-api-key --project cs651-platepal-project2
```

Confirm that the ADK service account has Secret Manager Secret Accessor permission for the Gemini secret. Check project-level inherited permissions as well.

**Remaining security verification:**

- Review project-level and resource-level IAM bindings.
- Verify that no unnecessary identities have Secret Manager access.
- Review service-account impersonation and deployment permissions.
- Confirm that the frontend identity has no unnecessary access to protected resources.
- Apply least-privilege permissions and review access regularly.

The production authentication, Firestore, and backend-to-ADK integration tests passed. The current IAM bindings should be independently checked before the final security sign-off.


## 3. User authentication and Firestore isolation

1. React signs in through Firebase Authentication and obtains a Firebase ID token.
2. React sends `Authorization: Bearer <Firebase ID token>` to Express protected routes.
3. `server/middleware/verifyFirebaseToken.js` verifies the token and supplies `req.user.uid`.
4. Express meal routes must call `saveMeal`, `listMeals`, `updateMeal`, and `deleteMeal` using **only** `req.user.uid`, never `req.body.uid`, `req.params.uid`, or `req.query.uid`.
5. Firestore storage paths must remain `users/{verifiedUid}/meals/{mealId}`.
6. Direct browser access to Firestore remains denied with the current production rules (`allow read, write: if false`). **Firebase Admin SDK bypasses Firestore Security Rules**, so Express authorization is essential.

**Production verification completed:**

- Firebase registration, sign-in, and sign-out were tested successfully.
- Meal history persists after refreshing and signing in again.
- Account B could not retrieve Account A's meal history.
- GET /api/meals without a Firebase token returned HTTP 401.
- Supplying Account A's UID in Account B's request did not expose Account A's records.
- Account B's DELETE request for Account A's meal returned HTTP 404.
- Account B's PATCH request for Account A's meal returned HTTP 404.
- Account A's meal remained unchanged after both unauthorized attempts.

The Express backend uses the verified Firebase UID to scope Firestore meal operations.

Direct Firestore client-rule verification remains a separate security check.


## 4. Production CORS configuration

The deployed backend has been configured with:

```text
ALLOWED_ORIGINS=https://platepal-frontend-cgbwb6jlea-uw.a.run.app
```

A request to `/api/health` containing this `Origin` header returned HTTP 200 and `access-control-allow-origin` matching the frontend origin.

Verify:

```sh
curl -i -H "Origin: https://platepal-frontend-cgbwb6jlea-uw.a.run.app" https://platepal-backend-1093919822699.us-west1.run.app/api/health
```

CORS is not authentication. Test unauthenticated protected routes independently. The current CORS allowlist does not include the local Vite development origin; add it carefully when local development must call the deployed backend. Never use an unrestricted wildcard origin for protected operations.


## 5. Secret Manager and Gemini credentials

The production Python ADK service uses Google Secret Manager to obtain its Gemini API key.

**Production configuration:**

- Secret name: `platepal-gemini-api-key`
- Secret version: `1`
- Environment variable: `GOOGLE_API_KEY`
- Secret consumer: `platepal-adk`
- ADK runtime identity:
  `platepal-adk@cs651-platepal-project2.iam.gserviceaccount.com`

The ADK service account has the Secret Manager Secret Accessor role for the required secret.

The Python ADK service is deployed privately on Cloud Run.

The Express backend uses its own service account:

`platepal-backend@cs651-platepal-project2.iam.gserviceaccount.com`

The backend has Cloud Run Invoker permission for the private ADK service.

The backend obtains a Google Cloud identity token and sends it using the `X-Serverless-Authorization` header.

Firebase user authentication is handled separately through the `Authorization` header.

**Security requirements:**

- Never commit Gemini API keys or OAuth client secrets.
- Never expose secret values through frontend Vite variables.
- Never include credentials in Docker images or GitHub documentation.
- Use dedicated runtime service accounts.
- Limit IAM permissions to required resources.

The production backend-to-ADK authentication and Gemini analysis flow were tested successfully.


## 6. Google Photos OAuth and Firebase domains

Google Photos Picker is integrated into the production PlatePal frontend.

**OAuth configuration:**

- Google Cloud project: `cs651-platepal-project2`
- OAuth client: PlatePal Photos
- Client type: Web application
- Authorized JavaScript origin:
  `https://platepal-frontend-cgbwb6jlea-uw.a.run.app`

The application requests the Google Photos Picker read-only scope.

Users authorize access to photos they explicitly select through Google Photos Picker.

The frontend uses a public OAuth client ID. OAuth access tokens are not stored as permanent application credentials.

**Production tests completed:**

- Google Photos Picker opened successfully.
- User selected an existing photo from Google Photos.
- Photo imported into PlatePal successfully.
- Gemini analyzed the imported photo.
- The complete process worked with a second Google account in Chrome Incognito.

**Remaining consideration:**

Testing with a second authorized Google account does not establish unrestricted public availability.

If the OAuth application remains in Testing mode, access may be limited to approved test users.

Access by accounts outside the OAuth test-user list and any required Google verification should be reviewed before public release.

## 7. Billing and logging

Billing is enabled for the Google Cloud project `cs651-platepal-project2`.

Three Cloud Run services are deployed:

- `platepal-frontend` — Public React/Vite website
- `platepal-backend` — Express API with Firebase authentication
- `platepal-adk` — Private Python ADK service

The services use minimum-instance and maximum-instance settings intended to limit unnecessary costs. These settings do not guarantee a specific monthly bill.

**Billing and budget configuration:**

- The project owner reported configuring a $5 monthly budget.
- Actual-spend alerts were configured at 50%, 90%, and 100%.
- The saved budget scope, alert recipients, and current spending should be verified in Google Cloud Billing.

Budget alerts do not automatically stop spending. Cloud Run usage, Gemini API requests, Firestore operations, and other billable services may incur charges.

**Logging and security:**

- Do not log Firebase Authorization headers, Google Photos OAuth tokens, Gemini API keys, or service-account credentials.
- Do not log complete meal images, audio recordings, or sensitive user-provided information.
- Review Cloud Run logs for HTTP status codes, request IDs, response times, and safely redacted error details.
- Restrict access to production logs using appropriate IAM permissions.
- Review logs periodically for unexpected errors, unauthorized access attempts, and unusual resource usage.

**Final verification:**

Before the final demonstration, confirm the billing budget, notification recipients, current spending, Cloud Run instance limits, and logging configuration in Google Cloud Console.


## 8. Secure build and source handling

- `.gitignore` excludes local `.env` files; `.env.example` contains placeholders only.
- Root and frontend `.gcloudignore` files exclude local `.env` files, node_modules, and unnecessary files from source deployment.
- Root `.dockerignore` excludes local credentials and build artifacts from backend Docker build context.
- Do not commit private credentials or secrets. Public configuration values, including OAuth client IDs and API endpoint URLs, may be included in Vite VITE_ variables. Never include Gemini API keys, OAuth client secrets, or access tokens in the frontend bundle.
- Before new commits, review staged filenames (`git diff --cached --name-only`) and check for accidental keys or secret values. Conduct a project-wide secret review before final submission.


## 9. Acceptance evidence and remaining work

| Check | Status |
| --- | --- |
| Frontend, backend, and ADK service identities | Configured |
| Backend Firestore permissions | Configured |
| Production CORS origin | Tested successfully |
| Gemini key stored in Secret Manager | Completed |
| ADK Secret Manager permissions | Configured |
| Backend-to-ADK private authentication | Tested successfully |
| Firebase authentication | Tested successfully |
| Firestore persistence | Tested successfully |
| Cross-account API authorization | Read, PATCH, and DELETE tests passed |
| Google Photos Picker | Tested with a second authorized account |
| Photo and voice Gemini analysis | Tested successfully |
| Production end-to-end integration | Completed under CL-05 |
| Full repository and IAM security audit | Further verification recommended |
| Google Photos unrestricted public access | Not yet verified |
| Billing configuration and alert recipients | Final verification recommended |
| Reproducible deployment guidance | Documented in Section 10; full setup reproduction not yet independently verified |


## 10. Reproducible Deployment and Security Verification

### Prerequisites

- Google Cloud project with billing enabled
- Google Cloud CLI installed and authenticated
- Firebase Authentication and Firestore configured
- Cloud Run, Secret Manager, and required Google APIs enabled
- Google Photos Picker API and OAuth Web client configured
- Access to the PlatePal GitHub repository

Project: `cs651-platepal-project2`
Region: `us-west1`

### Runtime service accounts

The deployment uses separate service accounts:

- `platepal-frontend`
- `platepal-backend`
- `platepal-adk`

Use dedicated service identities instead of downloading
service-account JSON keys.

Verify deployed service identities:

```sh
gcloud run services describe platepal-frontend --region us-west1 --format="value(spec.template.spec.serviceAccountName)"

gcloud run services describe platepal-backend --region us-west1 --format="value(spec.template.spec.serviceAccountName)"

gcloud run services describe platepal-adk --region us-west1 --format="value(spec.template.spec.serviceAccountName)"
```

### Required IAM permissions

- Backend identity: Firestore access using `roles/datastore.user`.
- Backend identity: `roles/run.invoker` on the private ADK service.
- ADK identity: `roles/secretmanager.secretAccessor` on the Gemini secret.
- Frontend identity: no Firestore Admin or Gemini secret access.

Verify service permissions with Google Cloud IAM before deployment.

### Secret Manager

Secret name: `platepal-gemini-api-key`

Create a secret in a new environment using Google Secret Manager.

Add the actual Gemini API key securely through the Google
Cloud Console or a protected local file.

Grant access only to the ADK runtime service account.

The ADK service receives the secret as the `GOOGLE_API_KEY`
environment variable.

Never commit actual secret values to GitHub.

### Cloud Run configuration

Frontend:
- Service: `platepal-frontend`
- Public HTTPS access
- Built using React/Vite
- Public API and OAuth settings supplied during the Vite build

Backend:
- Service: `platepal-backend`
- Protected routes verify Firebase ID tokens
- Uses its dedicated service account
- Connects to Firestore and the private ADK service

ADK:
- Service: `platepal-adk`
- Private Cloud Run access
- Uses its dedicated service account
- Receives the Gemini key from Secret Manager

### Environment configuration

Frontend build variables:
- `VITE_GOOGLE_PHOTOS_CLIENT_ID=<PUBLIC_OAUTH_CLIENT_ID>`
- `VITE_API_BASE_URL=<BACKEND_HTTPS_ORIGIN>`
- `VITE_MEAL_ANALYSIS_URL=<BACKEND_HTTPS_ORIGIN>/api/analyze`

Backend variables:
- `FIREBASE_PROJECT_ID=<PROJECT_ID>`
- `ALLOWED_ORIGINS=<FRONTEND_HTTPS_ORIGIN>`
- `ADK_SERVICE_URL=<PRIVATE_ADK_SERVICE_URL>`

Use the repository's example environment files for
additional non-secret settings.

### Google Photos OAuth

Configure the production frontend origin as an authorized
JavaScript origin for the OAuth Web client.

Enable the Google Photos Picker API.

If the application is in OAuth Testing mode, configure
the intended test accounts.

Verify Google Photos access using a separate account.

### Production verification

1. Open the deployed frontend.
2. Register a new Firebase user.
3. Sign in and open the meal analysis application.
4. Select an image through Google Photos Picker.
5. Record an optional audio description.
6. Run Gemini meal analysis.
7. Correct the analysis if needed.
8. Save a meal to Firestore.
9. Refresh and confirm history persists.
10. Verify Account B cannot access Account A's meals.
11. Verify unauthorized API requests return HTTP 401.
12. Confirm private ADK access and Gemini integration work.

### Final security review

- Check Cloud Run runtime service accounts.
- Review IAM roles for unnecessary permissions.
- Confirm Secret Manager access restrictions.
- Confirm the ADK service is not publicly invokable.
- Review OAuth test-user and verification settings.
- Check GitHub for accidentally committed credentials.
- Verify budget alerts and billing scope.
- Review production logs for sensitive information.

Do not include real API keys, OAuth access tokens,
Firebase ID tokens, or service-account private keys
in the repository or test evidence.

CL-04 production configuration and reproducible setup guidance are documented. Final IAM, Secret Manager, OAuth, billing, and security verification remains pending.


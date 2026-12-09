const { version } = require("../package.json");

const requestId = "c6d9310f-1823-4279-9fc4-19dfd154dd14";
const jwtExample = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjoiNTA3ZjFmNzdiY2Y4NmNkNzk5NDM5MDExIn0.signature";
const refreshExample = "Qk3vN8xT1mWk2uYp0rJc5hLz7sEoD4aGfXiB9nUqRyVtHwKjPe6lMdCbSgZaF1Oy";
const userExample = {
  user_id: "507f1f77bcf86cd799439011", full_name: "Mostafa Sayed", email: "mostafa@example.com",
  phone_number: "01012345678", is_email_verified: true, created_at: "2026-11-23T12:00:00.000Z",
};
const sessionExample = {
  token: jwtExample, token_type: "Bearer", expires_in: 3600, refresh_token: refreshExample, refresh_expires_in: 2592000,
};
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const headers = { "X-Request-Id": { description: "Use this ID to find the request in server logs.", schema: { type: "string", format: "uuid" } } };
const json = (schema, example) => ({ "application/json": { schema, ...(example === undefined ? {} : { example }) } });
const success = (description, schema, example) => ({ description, headers, content: json(schema, example) });
const error = (description, message, code = "REQUEST_FAILED", extra = {}) =>
  success(description, ref("Error"), { message, code, ...extra, requestId });
const body = (properties, required = Object.keys(properties)) => ({ type: "object", ...(required.length ? { required } : {}), properties });
const messageSchema = body({ message: { type: "string" } });
const message = (text) => success(text, messageSchema, { message: text });
const requestBody = (schema, example) => ({ required: true, content: json(schema, example) });

const email = { type: "string", format: "email", maxLength: 254, example: "mostafa@example.com", description: "Trimmed and converted to lowercase." };
const newPassword = { type: "string", format: "password", minLength: 8, maxLength: 72, example: "ExamplePass123",
  description: "8-72 bytes with at least one letter and one number. Whitespace is not trimmed." };
const currentPassword = { type: "string", format: "password", minLength: 1, maxLength: 72, example: "ExamplePass123" };
const otp = { type: "string", pattern: "^[0-9]{6}$", minLength: 6, maxLength: 6, example: "483920",
  description: "6-digit code sent by email. Valid for 10 minutes, single use, locked after 5 wrong attempts." };
const refreshToken = { type: "string", minLength: 40, maxLength: 128, example: refreshExample, description: "Single-use refresh token returned by login, verify-otp or refresh." };
const fullName = { type: "string", minLength: 1, maxLength: 200, example: "Mostafa Sayed" };
const phone = { type: "string", nullable: true, maxLength: 32, example: "01012345678", description: "Send null or an empty string to remove the phone number." };
const bearer = [{ bearerAuth: [] }];

const validation = error("Invalid or missing fields; errors lists each field", "Validation failed", "VALIDATION_ERROR",
  { errors: [{ field: "email", message: "must be a valid email address" }] });
const internal = error("Unexpected server error; locate its cause using requestId", "Internal server error", "INTERNAL_ERROR");
const unavailable = error("Database or another required service is unavailable", "A required service is temporarily unavailable", "SERVICE_UNAVAILABLE");
const emailFailed = error("The email provider could not deliver the code; try again shortly", "Email delivery is temporarily unavailable. Please try again later.", "EMAIL_DELIVERY_FAILED");
const rateLimited = error("Too many requests from this address or for this email; wait 15 minutes", "Too many requests. Please try again later.", "RATE_LIMITED");
const authRequired = error("Missing, invalid, expired or revoked Bearer token", "Invalid or expired token", "INVALID_TOKEN");
const invalidOtp = error("The code is wrong, expired, already used or locked after too many attempts", "Invalid or expired code", "INVALID_OTP");

function operation(operationId, summary, tags, responses, extra = {}) {
  return { operationId, summary, tags, responses: { "500": internal, "503": unavailable, ...responses }, ...extra };
}
function write(operationId, summary, tags, schema, example, responses, extra = {}) {
  return operation(operationId, summary, tags, {
    "400": validation, "429": rateLimited,
    "413": error("JSON body exceeds 32KB", "Request body exceeds the size limit", "BODY_TOO_LARGE"),
    "415": error("Unsupported content encoding or charset", "Unsupported request encoding", "UNSUPPORTED_ENCODING"),
    ...responses,
  }, { requestBody: requestBody(schema, example), ...extra });
}

function createOpenApi(config) {
  const readiness = operation("getReadiness", "Check database readiness", ["Status"], {
    "200": success("MongoDB is connected and user indexes are ready", ref("Readiness"), { status: "ok", database: "connected" }),
    "503": error("MongoDB is unreachable or user indexes cannot be initialized", "MongoDB is unavailable or its indexes are not ready", "DATABASE_NOT_READY"),
  }, { description: "Use this endpoint as the deployment health check and uptime monitor. It also keeps a free MongoDB Atlas cluster active." });
  const paths = {
    "/": { get: operation("getServerStatus", "Show server status", ["Status"], {
      "200": success("HTTP server is running", ref("ServerStatus"), { status: "running", service: "Vehicle Finder API", version, health: "/health", docs: "/api-docs/", openapi: "/openapi.json" }),
    }) },
    "/health/live": { get: operation("getLiveness", "Check HTTP process liveness", ["Status"], {
      "200": success("HTTP process is running", body({ status: { type: "string", enum: ["ok"] } }), { status: "ok" }),
    }) },
    "/health": { get: readiness },

    "/api/auth/register": { post: write("register", "Register and receive a 6-digit email code", ["Authentication"],
      body({ full_name: fullName, email, password: newPassword, phone_number: phone }, ["full_name", "email", "password"]),
      { full_name: "Mostafa Sayed", email: "mostafa@example.com", phone_number: "01012345678", password: "ExamplePass123" }, {
        "201": success("A code was sent if the email can be registered", body({ message: { type: "string" }, email: { type: "string" }, expires_in: { type: "integer", description: "Seconds until the code expires." } }),
          { message: "If this email can be registered, a 6-digit verification code has been sent to it.", email: "mostafa@example.com", expires_in: 600 }),
        "503": emailFailed,
      }, { description: "Always answers the same way, so it cannot be used to discover which emails are registered. Next step: POST /api/auth/verify-otp. Registering an email that was never verified replaces the earlier details and sends a new code." }) },
    "/api/auth/verify-otp": { post: write("verifyOtp", "Verify the email with the 6-digit code", ["Authentication"],
      body({ email, otp }), { email: "mostafa@example.com", otp: "483920" }, {
        "200": success("Email verified; the user is signed in", ref("AuthResponse"), { message: "Email verified successfully", ...sessionExample, user: userExample }),
        "400": invalidOtp,
      }, { description: "Verifies the account and returns the access and refresh tokens, so no separate login is needed." }) },
    "/api/auth/resend-verification": { post: write("resendVerification", "Send a new verification code", ["Authentication"],
      body({ email }), { email: "mostafa@example.com" }, {
        "200": message("If the account needs verification, a new code has been sent."), "503": emailFailed,
      }, { description: "Replaces the previous code. At most one code per 60 seconds is sent for the same account. Unknown and already verified emails get the same response." }) },
    "/api/auth/login": { post: write("login", "Log in and obtain access and refresh tokens", ["Authentication"],
      body({ email, password: currentPassword }), { email: "mostafa@example.com", password: "ExamplePass123" }, {
        "200": success("Login successful", ref("AuthResponse"), { message: "Login successful", ...sessionExample, user: userExample }),
        "401": error("Incorrect email or password", "Invalid email or password", "INVALID_CREDENTIALS"),
        "403": error("Email has not been verified; call resend-verification then verify-otp", "Please verify your email before logging in", "EMAIL_NOT_VERIFIED"),
      }, { description: "Copy the returned `token` into **Authorize** (without the Bearer prefix). The access token lasts one hour; use /api/auth/refresh to renew it." }) },
    "/api/auth/refresh": { post: write("refresh", "Exchange a refresh token for a new token pair", ["Authentication"],
      body({ refresh_token: refreshToken }), { refresh_token: refreshExample }, {
        "200": success("New tokens issued; the old refresh token is now invalid", ref("AuthResponse"), { message: "Token refreshed", ...sessionExample, user: userExample }),
        "401": error("Unknown, expired or already used refresh token", "Invalid or expired refresh token", "INVALID_REFRESH_TOKEN"),
      }, { description: "Refresh tokens are single use and last 30 days. Always store the newest one." }) },
    "/api/auth/logout": { post: write("logout", "Sign out this device", ["Authentication"],
      body({ refresh_token: refreshToken }), { refresh_token: refreshExample }, { "200": message("Logged out") },
      { description: "Revokes the refresh token. The access token expires on its own within an hour." }) },
    "/api/auth/logout-all": { post: operation("logoutAll", "Sign out from all devices", ["Authentication"], {
      "200": message("Logged out from all devices"), "401": authRequired,
    }, { security: bearer, description: "Immediately invalidates every access and refresh token of this account." }) },
    "/api/auth/forgot-password": { post: write("forgotPassword", "Send a password reset code", ["Authentication"],
      body({ email }), { email: "mostafa@example.com" }, {
        "200": message("If the account exists, a 6-digit reset code has been sent."), "503": emailFailed,
      }, { description: "Known and unknown emails share the same response. Next step: POST /api/auth/reset-password." }) },
    "/api/auth/reset-password": { post: write("resetPassword", "Reset the password with the emailed code", ["Authentication"],
      body({ email, otp, newPassword }), { email: "mostafa@example.com", otp: "483920", newPassword: "NewExamplePass123" }, {
        "200": message("Password reset successfully. Please log in again."), "400": invalidOtp,
      }, { description: "Signs the account out everywhere; log in again with the new password." }) },
    "/api/auth/profile": { get: operation("getTokenProfile", "Inspect authenticated token claims", ["Users"], {
      "200": success("Access granted", body({ message: { type: "string" }, user: ref("TokenClaims") }),
        { message: "Access granted", user: { user_id: "507f1f77bcf86cd799439011", email: "mostafa@example.com", tv: 0, iat: 1795435200, exp: 1795438800 } }),
      "401": authRequired,
    }, { security: bearer, description: "Returns the JWT claims. Use GET /api/users/profile for the stored profile." }) },

    "/api/users/profile": {
      get: operation("getUserProfile", "Get your profile", ["Users"], {
        "200": success("Profile retrieved successfully", ref("UserResponse"), { message: "Profile retrieved successfully", user: userExample }),
        "401": authRequired, "404": error("The authenticated user no longer exists", "User not found", "USER_NOT_FOUND"),
      }, { security: bearer }),
      put: write("updateUserProfile", "Update your name or phone number", ["Users"],
        { ...body({ full_name: fullName, phone_number: phone }, []), minProperties: 1 },
        { full_name: "Mostafa Sayed", phone_number: "01012345678" }, {
          "200": success("Profile updated successfully", ref("UserResponse"), { message: "Profile updated successfully", user: userExample }),
          "401": authRequired, "404": error("The authenticated user no longer exists", "User not found", "USER_NOT_FOUND"),
        }, { security: bearer, description: "Send at least one of full_name or phone_number. Use `\"phone_number\": null` to remove the number." }),
    },
    "/api/users/change-password": { put: write("changePassword", "Change your password", ["Users"],
      body({ currentPassword, newPassword }), { currentPassword: "ExamplePass123", newPassword: "NewExamplePass123" }, {
        "200": success("Password changed; all other devices are signed out", ref("SessionResponse"), { message: "Password changed successfully", ...sessionExample }),
        "400": error("Incorrect current password, or the new password equals the old one", "Current password is incorrect", "INCORRECT_PASSWORD"),
        "401": authRequired,
        "404": error("The authenticated user no longer exists", "User not found", "USER_NOT_FOUND"),
        "409": error("Password was changed by another request; retry", "Password changed during this request. Please try again.", "PASSWORD_CHANGED"),
      }, { security: bearer, description: "Every other session is revoked. The response contains a fresh token pair for this device, so store it." }) },
    "/openapi.json": { get: { operationId: "getOpenApi", summary: "Download this OpenAPI document", tags: ["Documentation"],
      responses: { "200": success("OpenAPI 3 document", { type: "object", additionalProperties: true }, { openapi: "3.0.3", info: { title: "Vehicle Finder API", version }, paths: {} }) } } },
  };
  return {
    openapi: "3.0.3",
    info: { title: "Vehicle Finder API", version, description: [
      "Interactive documentation. Expand a route, press **Try it out**, edit the example and **Execute**. Use the 🌙/☀️ button (top right) to switch dark and light mode.",
      "**Quick start:** `POST /api/auth/register` → read the 6-digit code from your email → `POST /api/auth/verify-otp` (returns tokens) → paste `token` into **Authorize** → call protected routes.",
      "**Tokens:** the access token lasts 1 hour. Renew it with `POST /api/auth/refresh`; refresh tokens are single use and last 30 days. Changing or resetting the password signs out every device.",
      "**Errors** always look like `{ \"message\", \"code\", \"requestId\" }`. Validation errors also include `errors: [{ field, message }]`. Quote the `requestId` when reporting a problem. Rate limited requests return 429.",
      "Examples use fictitious data. Requests with a body use `application/json` (32KB maximum).",
    ].join("\n\n") },
    servers: [{ url: "/", description: "Current server" },
      ...(config.baseUrl ? [{ url: config.baseUrl, description: "Configured public backend URL" }] : [])],
    tags: [
      { name: "Status", description: "HTTP process status and database readiness" },
      { name: "Authentication", description: "Registration, email verification (OTP), login, tokens and password recovery" },
      { name: "Users", description: "Authenticated profile and password management" },
      { name: "Documentation", description: "OpenAPI source" },
    ],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Paste the `token` returned by login or verify-otp, without the Bearer prefix." } },
      schemas: {
        Error: body({ message: { type: "string" }, code: { type: "string" },
          errors: { type: "array", description: "Only for VALIDATION_ERROR.", items: body({ field: { type: "string" }, message: { type: "string" } }) },
          requestId: { type: "string", format: "uuid" } }, ["message", "code", "requestId"]),
        User: body({
          user_id: { type: "string", pattern: "^[a-fA-F0-9]{24}$", example: "507f1f77bcf86cd799439011" },
          full_name: fullName, email, phone_number: phone, is_email_verified: { type: "boolean" }, created_at: { type: "string", format: "date-time" },
        }, ["user_id", "full_name", "email", "is_email_verified"]),
        Session: body({
          token: { type: "string", description: "Access JWT (send as Authorization: Bearer <token>)." },
          token_type: { type: "string", enum: ["Bearer"] }, expires_in: { type: "integer", description: "Access token lifetime in seconds." },
          refresh_token: { type: "string" }, refresh_expires_in: { type: "integer", description: "Refresh token lifetime in seconds." },
        }),
        SessionResponse: { allOf: [body({ message: { type: "string" } }), ref("Session")] },
        AuthResponse: { allOf: [body({ message: { type: "string" } }), ref("Session"), body({ user: ref("User") })] },
        UserResponse: body({ message: { type: "string" }, user: ref("User") }),
        TokenClaims: body({ user_id: { type: "string" }, email, tv: { type: "integer", description: "Session version; changes when all sessions are revoked." },
          iat: { type: "integer" }, exp: { type: "integer" } }, ["user_id"]),
        Readiness: body({ status: { type: "string", enum: ["ok"] }, database: { type: "string", enum: ["connected"] } }),
        ServerStatus: body({ status: { type: "string", enum: ["running"] }, service: { type: "string" }, version: { type: "string" },
          health: { type: "string" }, docs: { type: "string" }, openapi: { type: "string" } }, ["status", "service", "version", "health"]),
      },
    },
  };
}

module.exports = { createOpenApi };

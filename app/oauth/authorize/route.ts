
import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import { getUser } from "@/utils/auth";

const ALLOWED_REDIRECT_HOSTS = [
  "oauth-redirect.googleusercontent.com",
  "oauth-redirect-sandbox.googleusercontent.com",
  "oauth-redirect-test.googleusercontent.com",
];

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  const clientId = params.get("client_id");
  const redirectUri = params.get("redirect_uri");
  const responseType = params.get("response_type");
  const state = params.get("state");
  const challenge = params.get("code_challenge");
  const challengeMethod = params.get("code_challenge_method");

  const appUrl = process.env.APP_URL?.replace(/\/$/, "");
  const clientSecret = process.env.GEMINI_OAUTH_CLIENT_ID;
  const transactionSecret = process.env.MCP_ACCESS_TOKEN_SECRET;

  if (!appUrl || !clientSecret || !transactionSecret) {
    return NextResponse.json(
      { error: "OAuth configuration missing" },
      { status: 500 }
    );
  }

  if (clientId !== clientSecret) {
    return NextResponse.json(
      { error: "invalid_client" },
      { status: 400 }
    );
  }

  if (responseType !== "code") {
    return NextResponse.json(
      { error: "unsupported_response_type" },
      { status: 400 }
    );
  }

  if (!redirectUri || !state || state.length > 512) {
    return NextResponse.json(
      { error: "invalid_request" },
      { status: 400 }
    );
  }

  let redirectUrl: URL;

  try {
    redirectUrl = new URL(redirectUri);
  } catch {
    return NextResponse.json(
      { error: "invalid_request" },
      { status: 400 }
    );
  }

  if (
    redirectUrl.protocol !== "https:" ||
    !ALLOWED_REDIRECT_HOSTS.includes(redirectUrl.hostname) ||
    !/^\/(r|a)\/[^/]+$/.test(redirectUrl.pathname) ||
    redirectUrl.username ||
    redirectUrl.password ||
    redirectUrl.hash
  ) {
    return NextResponse.json(
      { error: "invalid_redirect_uri" },
      { status: 400 }
    );
  }

  if (
    !challenge ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(challenge) ||
    challengeMethod !== "S256"
  ) {
    return NextResponse.json(
      { error: "invalid_request", message: "PKCE S256 is required" },
      { status: 400 }
    );
  }

  const scopes = (params.get("scope") || "tasks:read tasks:write")
    .split(/\s+/)
    .filter(Boolean);

  const allowedScopes = ["tasks:read", "tasks:write"];

  if (
    scopes.length === 0 ||
    scopes.some((scope) => !allowedScopes.includes(scope))
  ) {
    return NextResponse.json(
      { error: "invalid_scope" },
      { status: 400 }
    );
  }

  const resource = params.get("resource") || `${appUrl}/api/mcp`;

  if (resource !== `${appUrl}/api/mcp`) {
    return NextResponse.json(
      { error: "invalid_target" },
      { status: 400 }
    );
  }

  const userId = getUser(request);

  if (!userId) {
    const loginUrl = new URL("/login", request.nextUrl.origin);
    loginUrl.searchParams.set("returnTo", request.url);

    return NextResponse.redirect(loginUrl);
  }

  // Sign the validated request so the consent POST
  // cannot replace its OAuth parameters.
  const transaction = jwt.sign(
    {
      type: "oauth_consent",
      userId,
      clientId,
      redirectUri,
      state,
      challenge,
      challengeMethod,
      scopes,
      resource,
    },
    transactionSecret,
    { expiresIn: "10m" }
  );

  const consentUrl = new URL("/oauth/consent", request.nextUrl.origin);

  for (const [key, value] of params.entries()) {
    consentUrl.searchParams.append(key, value);
  }

  const response = NextResponse.redirect(consentUrl);

  response.cookies.set("oauth_consent_txn", transaction, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/oauth/consent",
    maxAge: 600,
  });

  return response;
}

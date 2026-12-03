
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import jwt from "jsonwebtoken";

import { connectDB } from "@/utils/db";
import OAuthAuthorizationCode from "@/model/OAuthAuthorizationCode";

const CLIENT_ID = process.env.GEMINI_OAUTH_CLIENT_ID;
const CLIENT_SECRET = process.env.GEMINI_OAUTH_CLIENT_SECRET;
const TOKEN_SECRET = process.env.MCP_ACCESS_TOKEN_SECRET;
const APP_URL = process.env.APP_URL?.replace(/\/$/, "");

function safeEqual(a: string, b: string) {
  const first = Buffer.from(a);
  const second = Buffer.from(b);

  return (
    first.length === second.length &&
    crypto.timingSafeEqual(first, second)
  );
}

export async function POST(request: NextRequest) {
  try {
    if (!CLIENT_ID || !CLIENT_SECRET || !TOKEN_SECRET || !APP_URL) {
      return NextResponse.json(
        { error: "server_error", error_description: "OAuth configuration missing" },
        { status: 500 }
      );
    }

    const form = await request.formData();

    const grantType = form.get("grant_type");
    const clientId = form.get("client_id");
    const clientSecret = form.get("client_secret");
    const code = form.get("code");
    const redirectUri = form.get("redirect_uri");
    const verifier = form.get("code_verifier");
    const resource = form.get("resource");

    // Authenticate the registered Gemini client.
    if (
      grantType !== "authorization_code" ||
      typeof clientId !== "string" ||
      typeof clientSecret !== "string" ||
      clientId !== CLIENT_ID ||
      !safeEqual(clientSecret, CLIENT_SECRET)
    ) {
      return NextResponse.json(
        { error: "invalid_client" },
        { status: 401 }
      );
    }

    if (
      typeof code !== "string" ||
      typeof redirectUri !== "string" ||
      typeof verifier !== "string" ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
    ) {
      return NextResponse.json(
        { error: "invalid_request" },
        { status: 400 }
      );
    }

    const codeHash = crypto
      .createHash("sha256")
      .update(code)
      .digest("hex");

    const expectedChallenge = crypto
      .createHash("sha256")
      .update(verifier)
      .digest("base64url");

    await connectDB();

    // First verify the authorization code and its PKCE challenge.
    const storedCode = await OAuthAuthorizationCode.findOne({
      codeHash,
      clientId: CLIENT_ID,
      redirectUri,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!storedCode) {
      return NextResponse.json(
        { error: "invalid_grant" },
        { status: 400 }
      );
    }

    if (
      !safeEqual(storedCode.codeChallenge, expectedChallenge) ||
      storedCode.codeChallengeMethod !== "S256"
    ) {
      return NextResponse.json(
        { error: "invalid_grant" },
        { status: 400 }
      );
    }

    if (
      storedCode.resource !== `${APP_URL}/api/mcp` ||
      (typeof resource === "string" && resource !== storedCode.resource)
    ) {
      return NextResponse.json(
        { error: "invalid_target" },
        { status: 400 }
      );
    }

    // Atomically consume the code. Only one request can succeed.
    const consumedCode =
      await OAuthAuthorizationCode.findOneAndUpdate(
        {
          _id: storedCode._id,
          usedAt: null,
          expiresAt: { $gt: new Date() },
        },
        {
          $set: { usedAt: new Date() },
        },
        { new: true }
      );

    if (!consumedCode) {
      return NextResponse.json(
        { error: "invalid_grant" },
        { status: 400 }
      );
    }

    const scope = consumedCode.scopes.join(" ");

    // Issue a short-lived access token.
    const accessToken = jwt.sign(
      {
        userId: consumedCode.userId,
        clientId: consumedCode.clientId,
        scope,
        resource: consumedCode.resource,
      },
      TOKEN_SECRET,
      {
        algorithm: "HS256",
        subject: consumedCode.userId,
        issuer: APP_URL,
        audience: consumedCode.resource,
        expiresIn: "15m",
      }
    );

    return NextResponse.json(
      {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: 900,
        scope,
      },
      {
        headers: {
          "Cache-Control": "no-store",
          Pragma: "no-cache",
        },
      }
    );
  } catch (error) {
    console.error("OAuth token error:", error);

    return NextResponse.json(
      { error: "server_error" },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import jwt from "jsonwebtoken";

import { getUser } from "@/utils/auth";
import { connectDB } from "@/utils/db";
import OAuthAuthorizationCode from "@/model/OAuthAuthorizationCode";

const CLIENT_ID = process.env.GEMINI_OAUTH_CLIENT_ID;
const TRANSACTION_SECRET = process.env.MCP_ACCESS_TOKEN_SECRET;

export async function POST(request: NextRequest) {
  try {
    if (!CLIENT_ID || !TRANSACTION_SECRET) {
      return NextResponse.json(
        { error: "OAuth configuration missing" },
        { status: 500 },
      );
    }

    // Verify the signed authorization transaction.
    const transactionToken = request.cookies.get("oauth_consent_txn")?.value;

    if (!transactionToken) {
      return NextResponse.json(
        { error: "Authorization session expired. Please reconnect." },
        { status: 400 },
      );
    }

    let transaction: jwt.JwtPayload;

    try {
      const decoded = jwt.verify(transactionToken, TRANSACTION_SECRET);

      if (typeof decoded === "string") {
        throw new Error("Invalid transaction");
      }

      transaction = decoded;
    } catch {
      return NextResponse.json(
        { error: "Invalid or expired authorization session" },
        { status: 400 },
      );
    }

    // Ensure the same user who started authorization is approving it.
    const userId = getUser(request);

    if (
      transaction.type !== "oauth_consent" ||
      typeof transaction.userId !== "string" ||
      !userId ||
      transaction.userId !== userId
    ) {
      return NextResponse.json(
        { error: "Authorization user mismatch. Please reconnect." },
        { status: 403 },
      );
    }

    if (
      transaction.clientId !== CLIENT_ID ||
      typeof transaction.redirectUri !== "string" ||
      typeof transaction.state !== "string" ||
      typeof transaction.challenge !== "string" ||
      transaction.challengeMethod !== "S256" ||
      !Array.isArray(transaction.scopes) ||
      typeof transaction.resource !== "string"
    ) {
      return NextResponse.json(
        { error: "Invalid authorization transaction" },
        { status: 400 },
      );
    }

    const formData = await request.formData();
    const decision = formData.get("decision");

    const callbackUrl = new URL(transaction.redirectUri);

    callbackUrl.searchParams.set("state", transaction.state);

    if (decision === "deny") {
      callbackUrl.searchParams.set("error", "access_denied");

      const response = NextResponse.redirect(callbackUrl, 303);

      response.cookies.set("oauth_consent_txn", "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/api/oauth/consent",
        maxAge: 0,
      });

      return response;
    }

    if (decision !== "approve") {
      return NextResponse.json(
        { error: "Invalid consent decision" },
        { status: 400 },
      );
    }

    // Generate a random, short-lived authorization code.
    const authorizationCode = crypto.randomBytes(32).toString("base64url");

    // Store only its SHA-256 hash.
    const codeHash = crypto
      .createHash("sha256")
      .update(authorizationCode)
      .digest("hex");

    await connectDB();

    await OAuthAuthorizationCode.create({
      codeHash,
      userId,
      clientId: transaction.clientId,
      redirectUri: transaction.redirectUri,
      codeChallenge: transaction.challenge,
      codeChallengeMethod: "S256",
      scopes: transaction.scopes,
      resource: transaction.resource,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      usedAt: null,
    });

    callbackUrl.searchParams.set("code", authorizationCode);

    const response = NextResponse.redirect(callbackUrl, 303);

    response.cookies.set("oauth_consent_txn", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/oauth/consent",
      maxAge: 0,
    });

    return response;
  } catch (error) {
    console.error("OAuth consent error:", error);

    return NextResponse.json(
      { error: "Failed to process authorization consent" },
      { status: 500 },
    );
  }
}

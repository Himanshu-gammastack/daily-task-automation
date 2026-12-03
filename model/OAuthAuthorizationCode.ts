
import mongoose, { Schema, Model } from "mongoose";

export interface IOAuthAuthorizationCode {
  codeHash: string;
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  scopes: string[];
  resource: string;
  expiresAt: Date;
  usedAt: Date | null;
}

const OAuthAuthorizationCodeSchema =
  new Schema<IOAuthAuthorizationCode>(
    {
      codeHash: {
        type: String,
        required: true,
        unique: true,
      },
      userId: {
        type: String,
        required: true,
        index: true,
      },
      clientId: {
        type: String,
        required: true,
      },
      redirectUri: {
        type: String,
        required: true,
      },
      codeChallenge: {
        type: String,
        required: true,
      },
      codeChallengeMethod: {
        type: String,
        enum: ["S256"],
        required: true,
      },
      scopes: {
        type: [String],
        required: true,
      },
      resource: {
        type: String,
        required: true,
      },
      expiresAt: {
        type: Date,
        required: true,
      },
      usedAt: {
        type: Date,
        default: null,
      },
    },
    {
      timestamps: true,
    }
  );

// MongoDB automatically removes expired authorization codes.
// The token endpoint must still check expiresAt explicitly.
OAuthAuthorizationCodeSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

const OAuthAuthorizationCode: Model<IOAuthAuthorizationCode> =
  mongoose.models.OAuthAuthorizationCode ||
  mongoose.model<IOAuthAuthorizationCode>(
    "OAuthAuthorizationCode",
    OAuthAuthorizationCodeSchema
  );

export default OAuthAuthorizationCode;

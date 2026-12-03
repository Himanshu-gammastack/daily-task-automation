
import jwt from "jsonwebtoken";
import {
  createMcpHandler,
  McpServer,
} from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import { generateToken } from "@/utils/auth";

const APP_URL = process.env.APP_URL?.replace(/\/$/, "");
const TOKEN_SECRET = process.env.MCP_ACCESS_TOKEN_SECRET;
const CLIENT_ID = process.env.GEMINI_OAUTH_CLIENT_ID;

const RESOURCE = APP_URL
  ? `${APP_URL}/api/mcp`
  : "";

interface AccessTokenPayload extends jwt.JwtPayload {
  userId: string;
  clientId: string;
  scope: string;
}

function verifyAccessToken(token: string) {
  if (!APP_URL || !TOKEN_SECRET || !CLIENT_ID) {
    return null;
  }

  try {
    const decoded = jwt.verify(token, TOKEN_SECRET, {
      algorithms: ["HS256"],
      issuer: APP_URL,
      audience: RESOURCE,
    }) as AccessTokenPayload;

    if (
      typeof decoded.userId !== "string" ||
      decoded.userId !== decoded.sub ||
      decoded.clientId !== CLIENT_ID ||
      typeof decoded.scope !== "string" ||
      typeof decoded.exp !== "number"
    ) {
      return null;
    }

    const scopes = decoded.scope.split(" ");
    const allowedScopes = ["tasks:read", "tasks:write"];

    if (
      scopes.length === 0 ||
      scopes.some((scope) => !allowedScopes.includes(scope))
    ) {
      return null;
    }

    return {
      userId: decoded.userId,
      clientId: decoded.clientId,
      scopes,
      expiresAt: decoded.exp,
      token,
      resource: new URL(RESOURCE),
    };
  } catch {
    return null;
  }
}

async function callTaskAPI(
  endpoint: string,
  method: "GET" | "POST",
  userId: string,
  body?: object
) {
  if (!APP_URL) {
    throw new Error("APP_URL is not configured");
  }

  // Reuse your existing application authentication.
  const internalToken = generateToken(userId);

  const response = await fetch(`${APP_URL}${endpoint}`, {
    method,
    headers: {
      Cookie: `token=${internalToken}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
  });

  const data = await response.json();

  return {
    success: response.ok,
    status: response.status,
    data,
  };
}

function toolResponse(result: unknown, isError = false) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(result, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

// Build a fresh MCP server for each authenticated request.
const handler = createMcpHandler(({ authInfo }) => {
  if (!authInfo) {
    throw new Error("Authenticated user information missing");
  }

  const decoded = jwt.verify(
    authInfo.token,
    TOKEN_SECRET!,
    {
      algorithms: ["HS256"],
      issuer: APP_URL,
      audience: RESOURCE,
    }
  ) as AccessTokenPayload;

  const userId = decoded.userId;
  const scopes = authInfo.scopes;

  const server = new McpServer({
    name: "daily-task-tracker",
    version: "1.0.0",
  });

  // Read tasks
  if (scopes.includes("tasks:read")) {
    server.registerTool(
      "get_tasks",
      {
        description:
          "Retrieve the authenticated user's active tasks and today's task history from Daily Task Tracker.",
        inputSchema: z.object({}),
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
        },
      },
      async () => {
        try {
          const result = await callTaskAPI(
            "/api/tasks",
            "GET",
            userId
          );

          return toolResponse(result, !result.success);
        } catch (error) {
          return toolResponse(
            { error: String(error) },
            true
          );
        }
      }
    );
  }

  // Add a task
  if (scopes.includes("tasks:write")) {
    server.registerTool(
      "add_task",
      {
        description:
          "Add a new task to the authenticated user's Daily Task Tracker. Use the exact task title provided by the user.",
        inputSchema: z.object({
          taskTitle: z.string().trim().min(1).max(500),
        }),
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async ({ taskTitle }) => {
        try {
          const result = await callTaskAPI(
            "/api/tasks",
            "POST",
            userId,
            { taskTitle }
          );

          return toolResponse(result, !result.success);
        } catch (error) {
          return toolResponse(
            { error: String(error) },
            true
          );
        }
      }
    );

    // End the day
    server.registerTool(
      "end_day",
      {
        description:
          "End the authenticated user's working day. IMPORTANT: This operation sends a daily report email and updates Zoho Sheet. Before calling this tool, explicitly ask the user for confirmation and wait for their affirmative response. Never assume consent.",
        inputSchema: z.object({
          confirm: z.boolean().describe(
            "Set to true only after the user explicitly confirms ending the day."
          ),
        }),
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
        },
      },
      async ({ confirm }) => {
        if (!confirm) {
          return toolResponse(
            {
              message:
                "Confirmation required. Ask the user whether they want to end the day.",
            },
            true
          );
        }

        try {
          const date = new Date().toISOString().split("T")[0];

          const result = await callTaskAPI(
            "/api/endDay",
            "POST",
            userId,
            { date }
          );

          return toolResponse(result, !result.success);
        } catch (error) {
          return toolResponse(
            { error: String(error) },
            true
          );
        }
      }
    );
  }

  return server;
});

async function handleRequest(request: Request) {
  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return Response.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers: {
          "WWW-Authenticate":
            'Bearer resource_metadata="https://daily-task-automation.netlify.app/.well-known/oauth-protected-resource"',
        },
      }
    );
  }

  const token = authorization.slice(7);
  const authInfo = verifyAccessToken(token);

  if (!authInfo) {
    return Response.json(
      { error: "Invalid or expired access token" },
      { status: 401 }
    );
  }

  return handler.fetch(request, {
    authInfo,
  });
}

export async function POST(request: Request) {
  return handleRequest(request);
}

export async function GET(request: Request) {
  return handleRequest(request);
}

export async function DELETE(request: Request) {
  return handleRequest(request);
}

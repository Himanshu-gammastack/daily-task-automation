
export async function GET() {
  const issuer = process.env.APP_URL;

  if (!issuer) {
    return Response.json(
      { error: "APP_URL is not configured" },
      { status: 500 }
    );
  }

  return Response.json({
    resource: `${issuer}/api/mcp`,
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: ["tasks:read", "tasks:write"]
  });
}

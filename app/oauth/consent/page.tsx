import { connection } from "next/server";
import { Suspense } from "react";

type ConsentPageProps = {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
};

export default function ConsentPage({ searchParams }: ConsentPageProps) {
  return (
    <Suspense fallback={<div>Loading consent page...</div>}>
      <ConsentContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ConsentContent({ searchParams }: ConsentPageProps) {
  await connection();

  const params = await searchParams;

  const getParam = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : "";
  };

  const clientId = getParam("client_id");
  const redirectUri = getParam("redirect_uri");
  const state = getParam("state");
  const challenge = getParam("code_challenge");
  const challengeMethod = getParam("code_challenge_method");
  const resource = getParam("resource");
  const scope = getParam("scope");

  const scopes = scope
    ? scope.split(/\s+/).filter(Boolean)
    : ["tasks:read", "tasks:write"];

  const scopeDescriptions: Record<string, string> = {
    "tasks:read": "View your active and completed daily tasks.",
    "tasks:write": "Add tasks and perform end-of-day operations.",
  };

  const validScopes = ["tasks:read", "tasks:write"];

  const validRequest =
    Boolean(clientId) &&
    Boolean(redirectUri) &&
    Boolean(state) &&
    /^[A-Za-z0-9_-]{43,128}$/.test(challenge) &&
    challengeMethod === "S256" &&
    scopes.length > 0 &&
    scopes.every((item) => validScopes.includes(item));

  if (!validRequest) {
    return (
      <main className="min-h-screen flex items-center justify-center p-5 bg-neutral-950 text-white">
        <div className="max-w-md w-full border border-neutral-800 rounded-xl p-6">
          <h1 className="text-xl font-semibold mb-2">
            Invalid authorization request
          </h1>
          <p className="text-sm text-neutral-400">
            The OAuth request is incomplete or contains unsupported permissions.
            Please restart the connection from Gemini.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-5 bg-neutral-950 text-white">
      <div className="w-full max-w-md border border-neutral-800 rounded-xl p-7">
        <div className="mb-7">
          <p className="text-sm text-neutral-400 mb-2">
            External application authorization
          </p>

          <h1 className="text-2xl font-semibold">
            Connect Gemini
          </h1>

          <p className="text-sm text-neutral-400 mt-2">
            Gemini wants permission to access your Daily Task Tracker account.
          </p>
        </div>

        <div className="rounded-lg bg-neutral-900 border border-neutral-800 p-4 mb-6">
          <h2 className="font-medium mb-4">
            Requested permissions
          </h2>

          <div className="space-y-4">
            {scopes.map((item) => (
              <div key={item}>
                <p className="text-sm font-medium">{item}</p>
                <p className="text-xs text-neutral-400 mt-1">
                  {scopeDescriptions[item]}
                </p>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-neutral-500 mb-6">
          Only approve this request if you initiated the connection from
          Gemini. You can revoke access later by disconnecting the app.
        </p>

        <form action="/api/oauth/consent" method="POST">
          <input type="hidden" name="client_id" value={clientId} />
          <input type="hidden" name="redirect_uri" value={redirectUri} />
          <input type="hidden" name="state" value={state} />
          <input type="hidden" name="code_challenge" value={challenge} />
          <input
            type="hidden"
            name="code_challenge_method"
            value={challengeMethod}
          />
          <input type="hidden" name="resource" value={resource} />

          {scopes.map((item) => (
            <input
              key={item}
              type="hidden"
              name="scope"
              value={item}
            />
          ))}

          <div className="flex gap-3">
            <button
              type="submit"
              name="decision"
              value="deny"
              className="flex-1 rounded-lg border border-neutral-700 py-3 text-sm"
            >
              Deny
            </button>

            <button
              type="submit"
              name="decision"
              value="approve"
              className="flex-1 rounded-lg bg-white text-black py-3 text-sm font-medium"
            >
              Approve
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

import { publicOrigin } from "../../../../server/api/origin";
import { requireUser } from "../../../../server/auth";
import { getSql } from "../../../../server/db";
import { HttpError, route } from "../../../../server/errors";
import { approveAuthorization, checkAuthorizeRequest, denyAuthorization } from "../../../../server/oauth/flow";
import { CONSENT_PATH } from "../../../../server/oauth/metadata";
import { BRAND } from "../../../../lib/brand";

/** Form fields that belong to the authorization request itself (not the founder's choices). */
const REQUEST_FIELDS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "state",
  "code_challenge",
  "code_challenge_method",
  "resource",
  "scope",
];

function seeOther(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

function found(location: string) {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}

/**
 * The OAuth authorization endpoint. Errors a client should hear about go back
 * to its redirect URI as a real 302 (with state and iss). A valid request, or
 * one whose client or redirect URI can't be trusted, continues on the consent
 * page, which signs the founder in first and shows the form or the error.
 */
export const GET = route(async (request: Request) => {
  const origin = publicOrigin(request);
  const query = new URL(request.url).searchParams;
  const check = await checkAuthorizeRequest(getSql(), query, { origin });
  if (check.status === "redirect") return found(check.location);
  return found(`${CONSENT_PATH}?${query}`);
});

/** The consent form must come from our own page: a matching Origin, or a same-origin fetch. */
function fromOurPage(request: Request, origin: string) {
  const sent = request.headers.get("origin");
  if (sent && sent !== "null" && (sent === origin || sent === new URL(request.url).origin)) return true;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

/** The consent screen's Allow / Cancel. Answers with a 303 to the client's redirect URI. */
export const POST = route(async (request: Request) => {
  const origin = publicOrigin(request);
  if (!fromOurPage(request, origin)) {
    throw new HttpError(403, `This form can only be sent from ${BRAND.name}'s own consent page.`, "forbidden");
  }
  const form = await request.formData();
  const params = new URLSearchParams();
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") params.append(key, value);
  }
  const requestQuery = new URLSearchParams();
  for (const key of REQUEST_FIELDS) for (const v of params.getAll(key)) requestQuery.append(key, v);
  const authorizePage = `${CONSENT_PATH}?${requestQuery}`;

  let user;
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
      return seeOther(`/os/login?next=${encodeURIComponent(authorizePage)}`);
    }
    throw error;
  }

  const sql = getSql();
  const check = await checkAuthorizeRequest(sql, params, { origin });
  // The page renders the error for an untrusted client or redirect URI.
  if (check.status === "invalid") return seeOther(authorizePage);
  if (check.status === "redirect") return seeOther(check.location);

  if (params.get("decision") !== "allow") return seeOther(denyAuthorization(check.request, origin));

  const { location } = await approveAuthorization(sql, {
    request: check.request,
    userId: user.id,
    companyId: params.get("company_id") ?? "",
    access: params.get("access") ?? "",
    timeZone: params.get("time_zone"),
    origin,
  });
  return seeOther(location);
});

export function repeatPilot(companyId: string) {
  return !!companyId && companyId === process.env.TILOPAY_TEST_COMPANY_ID &&
    process.env.TILOPAY_EXPECTED_ENV === "TEST" &&
    process.env.TILOPAY_PLAN_ID_EMPRENDE_MONTHLY === "9868";
}

export function registrationLink(register: string | null, renew: string | null) {
  if (!register || renew) return null;
  try {
    const url = new URL(register);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !(url.hostname === "tp.cr" || url.hostname.endsWith(".tilopay.com"))) return null;
    return url.href;
  } catch { return null; }
}
